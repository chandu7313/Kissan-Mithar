import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AuthenticatedRequest, AuthUserPayload } from '../types/index.js';
import { AppError } from './errorHandler.js';

export interface AiRequest extends AuthenticatedRequest {
  requestId?: string;
  callerService?: string;
}

const verifyHmacSignature = (req: Request): string | null => {
  const serviceName = req.headers['x-service-name'];
  const timestamp = req.headers['x-service-timestamp'];
  const signature = req.headers['x-service-signature'];

  if (
    typeof serviceName !== 'string' ||
    typeof timestamp !== 'string' ||
    typeof signature !== 'string'
  ) {
    return null;
  }

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() - tsNum) > 5 * 60 * 1000) {
    return null;
  }

  const pathOnly = req.originalUrl.split('?')[0];
  const payload = `${serviceName}:${timestamp}:${req.method.toUpperCase()}:${pathOnly}`;
  const expected = crypto
    .createHmac('sha256', env.INTERNAL_SERVICE_SECRET)
    .update(payload)
    .digest('hex');

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  return serviceName;
};

const hydrateUserFromGateway = (req: Request): AuthUserPayload | null => {
  const userId = req.headers['x-user-id'];
  if (typeof userId !== 'string' || !userId) return null;

  return {
    userId,
    role: (typeof req.headers['x-user-role'] === 'string'
      ? req.headers['x-user-role']
      : 'FARMER') as any,
    staffRole:
      typeof req.headers['x-user-staff-role'] === 'string'
        ? req.headers['x-user-staff-role']
        : undefined,
    farmerId:
      typeof req.headers['x-farmer-id'] === 'string'
        ? req.headers['x-farmer-id']
        : undefined,
    expertId:
      typeof req.headers['x-expert-id'] === 'string'
        ? req.headers['x-expert-id']
        : undefined,
    email:
      typeof req.headers['x-user-email'] === 'string'
        ? req.headers['x-user-email']
        : undefined,
    // DB-resolved effective permissions, set by the gateway (HMAC-verified caller only)
    permissions:
      typeof req.headers['x-user-permissions'] === 'string'
        ? req.headers['x-user-permissions'].split(',').filter(Boolean)
        : undefined,
  };
};

/**
 * Staff (ADMIN / EXPERT) requests must arrive through the API gateway, which
 * resolves their role & permissions from the database and enforces the
 * central route policy. Direct staff calls to a service URL are rejected in
 * production (override with ENFORCE_GATEWAY_FOR_STAFF=false|true).
 */
const staffMustUseGateway = (): boolean =>
  (process.env.ENFORCE_GATEWAY_FOR_STAFF ?? (process.env.NODE_ENV === 'production' ? 'true' : 'false')) === 'true';

const checkDirectToken = (decoded: AuthUserPayload): AppError | null => {
  // Permissions are only ever trusted from the HMAC-signed gateway headers
  delete (decoded as any).permissions;
  if ((decoded.role === 'ADMIN' || decoded.role === 'EXPERT') && staffMustUseGateway()) {
    return new AppError('Staff requests must be routed through the API gateway.', 403);
  }
  return null;
};


export const requestIdMiddleware = (req: AiRequest, res: Response, next: NextFunction): void => {
  const incoming = req.headers['x-request-id'];
  const requestId =
    typeof incoming === 'string' && incoming.trim() ? incoming.trim() : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('x-request-id', requestId);
  next();
};

export const requireAuth = (req: AiRequest, _res: Response, next: NextFunction): void => {
  const caller = verifyHmacSignature(req);
  if (caller) {
    const gatewayUser = hydrateUserFromGateway(req);
    if (gatewayUser) {
      req.callerService = caller;
      req.user = gatewayUser;
      return next();
    }
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(
      new AppError('Authentication required. Please provide a valid Bearer token.', 401)
    );
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as AuthUserPayload;
    const rejection = checkDirectToken(decoded);
    if (rejection) return next(rejection);
    req.user = decoded;
    next();
  } catch (error: any) {
    return next(new AppError('Invalid or expired authentication token', 401, error.message));
  }
};

export const requireInternalService = (
  req: AiRequest,
  _res: Response,
  next: NextFunction
): void => {
  const caller = verifyHmacSignature(req);
  if (!caller) {
    return next(new AppError('Forbidden: Valid internal service signature required', 403));
  }
  req.callerService = caller;
  next();
};

export const optionalAuth = (req: AiRequest, _res: Response, next: NextFunction): void => {
  const caller = verifyHmacSignature(req);
  if (caller) {
    const gatewayUser = hydrateUserFromGateway(req);
    if (gatewayUser) {
      req.callerService = caller;
      req.user = gatewayUser;
      return next();
    }
  }

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1];
    try {
      const decoded = jwt.verify(token, env.JWT_SECRET) as AuthUserPayload;
      const rejection = checkDirectToken(decoded);
      if (rejection) return next(rejection);
      req.user = decoded;
    } catch {
      // Ignore error for optional auth
    }
  }
  next();
};

/**
 * The farmer id of the authenticated caller, or null for guests and staff.
 * Chat sessions and LLM budgets belong to farmers only; ADMIN / EXPERT accounts have no farmer profile.
 */
export const callerFarmerId = (req: Request): string | null => {
  const user = (req as AuthenticatedRequest).user;
  if (!user) return null;
  if (user.role && user.role !== 'FARMER') return null;
  return user.farmerId || user.userId || null;
};
