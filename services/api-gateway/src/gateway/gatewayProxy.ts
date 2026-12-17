import { Request, Response } from 'express';
import { DATA_ENVIRONMENT_HEADER, parseDataEnvironment, serializeDistrictScope } from '../rbac/catalog.js';
import { logger } from '../config/logger.js';
import { env } from '../config/env.js';
import { AuthenticatedRequest } from '../types/index.js';
import { ServiceHttpClient, ServiceHttpError } from './serviceClient.js';
import { applyFieldPolicies } from '../rbac/fieldPolicy.js';
import { auditRouteSuccess } from '../middleware/routePolicy.js';

export interface GatewayProxyOptions {
  serviceName: string;
  getTargetUrl: () => string;
  timeoutMs?: number;
}

/**
 * Pure API Gateway Reverse Proxy Middleware
 *
 * Forwards requests directly to the owning microservice with HMAC service-to-service
 * headers, verified user context headers, x-request-id, and Idempotency-Key.
 * Returns structured 503/502 JSON when a microservice is unconfigured or unavailable.
 */
export const createGatewayProxy = (options: GatewayProxyOptions) => {
  const client = new ServiceHttpClient(options.serviceName, options.getTargetUrl, 'api-gateway');

  return async (req: Request, res: Response): Promise<void> => {
    if (!client.isConfigured()) {
      res.status(503).json({
        success: false,
        error: {
          message: `Service '${options.serviceName}' is not configured on API Gateway`,
          statusCode: 503,
          requestId: req.requestId,
          timestamp: new Date().toISOString(),
        },
      });
      return;
    }

    const authReq = req as AuthenticatedRequest;
    const forwardHeaders: Record<string, string> = {};

    if (typeof req.headers.authorization === 'string') {
      forwardHeaders.authorization = req.headers.authorization;
    }
    if (typeof req.headers['content-type'] === 'string') {
      forwardHeaders['content-type'] = req.headers['content-type'];
    }
    if (typeof req.headers.origin === 'string') {
      forwardHeaders.origin = req.headers.origin;
    }

    // User context headers are rebuilt from the verified token + DB-resolved
    // principal. Client-supplied x-user-* headers are never forwarded.
    if (authReq.user) {
      if (authReq.user.userId) forwardHeaders['x-user-id'] = authReq.user.userId;
      if (authReq.user.role) forwardHeaders['x-user-role'] = authReq.user.role;
      if (authReq.user.farmerId) forwardHeaders['x-farmer-id'] = authReq.user.farmerId;
      if (authReq.user.expertId) forwardHeaders['x-expert-id'] = authReq.user.expertId;
      if (authReq.user.email) forwardHeaders['x-user-email'] = authReq.user.email;
    }
    const principal = authReq.principal;
    if (principal?.kind === 'staff') {
      // Authoritative role & permissions from the database (not the token claim)
      if (principal.roleKey) forwardHeaders['x-user-staff-role'] = principal.roleKey;
      forwardHeaders['x-user-permissions'] = [...principal.permissions].join(',');
      forwardHeaders['x-user-districts'] = serializeDistrictScope(principal.districtScope);
    }
    // Which data environment a read should show (DEMO / TEST / PRODUCTION). Normalised
    // here so services only ever see one of the three values; never mixes environments.
    forwardHeaders[DATA_ENVIRONMENT_HEADER] = parseDataEnvironment(req.headers[DATA_ENVIRONMENT_HEADER]);
    // The caller's IP (resolved via trust proxy). Downstream per-IP limits (OTP, login)
    // otherwise only ever see the gateway's own address; services trust this header
    // only on HMAC-signed gateway requests.
    if (req.ip) forwardHeaders['x-client-ip'] = req.ip;

    const idempotencyKey =
      typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : undefined;

    try {
      const upstream = await client.request({
        method: req.method as any,
        path: req.originalUrl,
        body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase()) ? undefined : req.body,
        headers: forwardHeaders,
        requestId: req.requestId,
        idempotencyKey,
        timeoutMs: options.timeoutMs,
      });

      const contentType = upstream.headers.get('content-type');
      if (contentType) {
        res.setHeader('Content-Type', contentType);
      }
      res.setHeader('x-served-by', options.serviceName);
      // Caching headers of byte responses (voice clips): immutable, ETag-checked.
      for (const name of ['cache-control', 'etag', 'content-disposition']) {
        const value = upstream.headers.get(name);
        if (value && Buffer.isBuffer(upstream.data)) res.setHeader(name, value);
      }

      await auditRouteSuccess(authReq, upstream.status);

      // Field-level data protection for staff (farmers only ever receive their own data)
      const isAuthRoute = req.originalUrl.split('?')[0].startsWith(`${env.API_PREFIX}/auth`);
      let body = upstream.data;
      if (principal?.kind === 'staff' && !isAuthRoute && body && typeof body === 'object' && !Buffer.isBuffer(body)) {
        body = applyFieldPolicies(body, principal.permissions);
      }

      if (body === null || body === undefined) {
        res.status(upstream.status).end();
      } else if (Buffer.isBuffer(body)) {
        res.status(upstream.status).send(body);
      } else if (typeof body === 'string') {
        res.status(upstream.status).send(body);
      } else {
        res.status(upstream.status).json(body);
      }
    } catch (error: any) {
      const statusCode = error instanceof ServiceHttpError ? error.statusCode : 502;
      logger.error(
        {
          service: options.serviceName,
          path: req.originalUrl,
          requestId: req.requestId,
          statusCode,
          err: error?.message,
        },
        'Downstream microservice call failed'
      );
      res.status(statusCode).json({
        success: false,
        error: {
          message: error?.message || `Upstream service '${options.serviceName}' unavailable`,
          statusCode,
          requestId: req.requestId,
          timestamp: new Date().toISOString(),
        },
      });
    }
  };
};
