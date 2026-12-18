import express, { Express, Router, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { dataViewContext } from './config/dataView.js';
import { prisma } from './config/db.js';
import { FieldRequest, requestIdMiddleware, requireInternalService } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import expertRoutes from './routes/expert.routes.js';
import consultationRoutes from './routes/consultation.routes.js';
import labourRoutes from './routes/labour.routes.js';
import collaborationRoutes from './routes/collaboration.routes.js';
import { machineryRouter, labourGroupRouter } from './routes/fieldAssets.routes.js';
import adminCollaborationRoutes from './routes/adminCollaboration.routes.js';
import { geoRouter } from './modules/districtOps/geo.routes.js';
import { locateRouter } from './modules/location/locate.routes.js';
import { districtsRouter } from './modules/districtOps/districts.routes.js';
import { opsRouter } from './modules/districtOps/ops.routes.js';
import { farmRecordsRouter } from './modules/farmRecords/farmRecords.routes.js';

export const createApp = (): Express => {
  const app = express();

  if (env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  app.use(requestIdMiddleware);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

  const allowedOrigins =
    env.CORS_ORIGINS === '*' ? '*' : env.CORS_ORIGINS.split(',').map((o) => o.trim());
  app.use(
    cors({
      origin: allowedOrigins === '*' ? '*' : allowedOrigins,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'x-request-id',
        'x-service-name',
        'x-service-timestamp',
        'x-service-signature',
      ],
      credentials: true,
    })
  );

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));
  // Request-scoped PRODUCTION / DEMO view for every DB read (see config/dataView.ts)
  app.use(dataViewContext);

  const healthHandler = (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'healthy',
      service: 'kissan-mithar-field-service',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
    });
  };

  app.get('/health', healthHandler);
  app.get(`${env.API_PREFIX}/health`, healthHandler);
  app.get('/readiness', async (_req: Request, res: Response) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({ ready: true, service: 'kissan-mithar-field-service' });
    } catch {
      res.status(503).json({ ready: false, service: 'kissan-mithar-field-service', reason: 'database_unavailable' });
    }
  });

  const api = Router();
  api.use('/experts', expertRoutes);
  api.use('/consultations', consultationRoutes);
  api.use('/labour-requests', labourRoutes);
  api.use('/labour-help', labourRoutes);
  api.use('/collaborations', collaborationRoutes);
  api.use('/partnerships', collaborationRoutes);
  api.use('/admin/collaborations', adminCollaborationRoutes);
  api.use('/machinery', machineryRouter);
  api.use('/labour-groups', labourGroupRouter);
  api.use('/geo', locateRouter);
  api.use('/geo', geoRouter);
  api.use('/districts', districtsRouter);
  api.use('/district-ops', opsRouter);
  api.use('/farm-records', farmRecordsRouter);
  app.use(env.API_PREFIX, api);

  // Internal machinery availability inquiry endpoint for Agricultural AI Service
  // Internal machinery availability inquiry for the Agricultural AI Service (KM 360 assistant).
  // Answers from the real fleet registry; never invents availability.
  app.get('/internal/machinery/availability', requireInternalService, async (req: Request, res: Response, next) => {
    try {
      const machineryType = String(req.query.machineryType || 'Tractor');
      const village = req.query.village ? String(req.query.village) : undefined;
      const district = req.query.district ? String(req.query.district) : undefined;
      const candidates = await prisma.machineryAsset.findMany({
        where: {
          status: 'AVAILABLE',
          category: { equals: machineryType, mode: 'insensitive' },
          ...(district ? { district: { equals: district, mode: 'insensitive' } } : {}),
        },
        orderBy: [{ rating: 'desc' }, { rate: 'asc' }],
        take: 5,
      });
      const best = candidates[0];
      res.status(200).json({
        success: true,
        data: best
          ? {
              machineryType,
              hourlyRate: best.rate,
              rateUnit: best.rateUnit.toLowerCase(),
              operatorLocation: [best.village, best.district].filter(Boolean).join(', '),
              status: 'AVAILABLE',
              availableUnits: candidates.length,
              options: candidates.map((c) => ({ code: c.code, name: c.name, rate: c.rate, rateUnit: c.rateUnit, district: c.district })),
            }
          : {
              machineryType,
              status: 'UNAVAILABLE',
              availableUnits: 0,
              message: `No ${machineryType} is currently listed as available${village ? ` near ${village}` : ''}.`,
            },
      });
    } catch (err) {
      next(err);
    }
  });

  app.use('*', (req: FieldRequest, res: Response) => {
    res.status(404).json({
      success: false,
      error: {
        message: `Endpoint ${req.method} ${req.originalUrl} not found on field-service`,
        statusCode: 404,
        requestId: req.requestId,
        timestamp: new Date().toISOString(),
      },
    });
  });

  app.use(errorHandler);
  return app;
};
