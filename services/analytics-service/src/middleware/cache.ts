import { Request, Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../types/index.js';
import { cacheGetJson, cacheSetJson } from '../config/redis.js';

/**
 * Short-lived GET response cache, shared by every Lambda copy through Redis
 * (falls back to this process's memory without Redis). Keys are per user and per
 * data view, so one caller never receives another's rows, and a DEMO response is
 * never served to the PRODUCTION view.
 */
export const cacheMiddleware = (durationSeconds: number) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET') {
      return next();
    }

    const authReq = req as AuthenticatedRequest;
    const userPrefix = authReq.user ? `${authReq.user.role}-${authReq.user.userId || authReq.user.expertId || authReq.user.farmerId}-` : 'anon-';
    // The same URL returns different rows per data view (PRODUCTION / DEMO / TEST), so the view is part of the key.
    const viewPrefix = `${String(req.headers['x-data-environment'] || 'PRODUCTION').toUpperCase()}-`;
    const key = `resp:analytics:` + viewPrefix + userPrefix + (req.originalUrl || req.url);

    const cached = await cacheGetJson<unknown>(key);
    if (cached !== null) {
      res.setHeader('x-cache', 'HIT');
      return res.json(cached);
    }

    const originalJson = res.json.bind(res);
    res.json = (body: any) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        void cacheSetJson(key, body, durationSeconds);
      }
      return originalJson(body);
    };

    next();
  };
};
