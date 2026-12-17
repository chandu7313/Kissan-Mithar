import { Router } from 'express';
import adminRoutes from './admin.routes.js';
import { env } from '../config/env.js';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { attachPrincipal } from '../middleware/authorize.js';
import { enforceRoutePolicy } from '../middleware/routePolicy.js';
import accessRoutes from './access.routes.js';
import rbacAdminRoutes from './rbacAdmin.routes.js';
import financeRoutes from './finance.routes.js';
import { createGatewayProxy } from '../gateway/gatewayProxy.js';

const mediaProxy = createGatewayProxy({
  serviceName: 'media-service',
  getTargetUrl: () => env.MEDIA_SERVICE_URL,
  timeoutMs: 15000,
});

const notificationProxy = createGatewayProxy({
  serviceName: 'notification-service',
  getTargetUrl: () => env.NOTIFICATION_SERVICE_URL,
  timeoutMs: 25000,
});

const fieldProxy = createGatewayProxy({
  serviceName: 'field-service',
  getTargetUrl: () => env.FIELD_SERVICE_URL,
  timeoutMs: 25000,
});

const marketplaceProxy = createGatewayProxy({
  serviceName: 'marketplace-service',
  getTargetUrl: () => env.MARKETPLACE_SERVICE_URL,
  timeoutMs: 25000,
});

const aiProxy = createGatewayProxy({
  serviceName: 'agricultural-ai-service',
  getTargetUrl: () => env.AI_SERVICE_URL,
  timeoutMs: 25000,
});

const identityProxy = createGatewayProxy({
  serviceName: 'identity-service',
  getTargetUrl: () => env.IDENTITY_SERVICE_URL,
  timeoutMs: 25000,
});

const analyticsProxy = createGatewayProxy({
  serviceName: 'analytics-service',
  getTargetUrl: () => env.ANALYTICS_SERVICE_URL,
  timeoutMs: 25000,
});

const router = Router();

// Resolve the caller's authorization identity (DB-backed) once per request.
router.use(attachPrincipal);

/**
 * Central route policy (rbac/routePolicy.ts) — applied to every proxied
 * mount below. Staff requests that match no policy rule are denied (403).
 */
const policy = enforceRoutePolicy;

// Gateway Health Probe
router.get('/health', async (_req, res) => {
  let dbStatus = 'disconnected';
  try {
    const { prisma } = await import('../config/db.js');
    await prisma.$queryRaw`SELECT 1`;
    dbStatus = 'connected';
  } catch {
    dbStatus = 'error';
  }

  const memUsage = process.memoryUsage();
  res.status(200).json({
    status: 'healthy',
    service: 'kissan-mithar-api-gateway',
    architecture: 'microservices',
    version: '2.0.0',
    environment: env.NODE_ENV,
    database: dbStatus,
    uptime: `${Math.floor(process.uptime())}s`,
    memory: {
      rss: `${Math.round(memUsage.rss / 1024 / 1024)}MB`,
      heapUsed: `${Math.round(memUsage.heapUsed / 1024 / 1024)}MB`,
    },
    timestamp: new Date().toISOString(),
  });
});

// Gateway Readiness Probe
router.get('/readiness', async (_req, res) => {
  try {
    const { prisma } = await import('../config/db.js');
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ ready: true, service: 'kissan-mithar-api-gateway' });
  } catch {
    res.status(503).json({ ready: false, reason: 'database_unavailable' });
  }
});

// 1. Identity & Farmer Service Routes (port 4015)
router.use('/auth', optionalAuth, policy, identityProxy);
router.use('/farmers', optionalAuth, policy, identityProxy);
router.use('/devices', requireAuth, policy, identityProxy);

// 2. Media Service Routes (port 4010)
router.use('/uploads', optionalAuth, policy, mediaProxy);

// 3. Notification Service Routes (port 4011)
router.use('/notifications', requireAuth, policy, notificationProxy);

// 4. Field Services & Booking Service Routes (port 4012)
router.use('/experts', requireAuth, policy, fieldProxy);
router.use('/consultations', requireAuth, policy, fieldProxy);
router.use('/labour-requests', optionalAuth, policy, fieldProxy);
router.use('/labour-help', optionalAuth, policy, fieldProxy);
router.use('/machinery', requireAuth, policy, fieldProxy);
router.use('/labour-groups', requireAuth, policy, fieldProxy);
router.use('/farm-records', requireAuth, policy, fieldProxy);
router.use('/collaborations', optionalAuth, policy, fieldProxy);
router.use('/partnerships', optionalAuth, policy, fieldProxy);
router.use('/admin/collaborations', requireAuth, policy, fieldProxy);
// District operations (geography, district admin, farms, soil, advisory, visits, support, bookings)
router.use('/geo', requireAuth, policy, fieldProxy);
router.use('/districts', requireAuth, policy, fieldProxy);
// Procurement desk is owned by marketplace-service (single-writer rule) — must precede /district-ops
router.use('/district-ops/procurement', requireAuth, policy, marketplaceProxy);
router.use('/district-ops', requireAuth, policy, fieldProxy);

// 5. Marketplace Service Routes (port 4013)
router.use('/mandi-prices', optionalAuth, policy, marketplaceProxy);
router.use('/agri-bazaar', optionalAuth, policy, marketplaceProxy);
router.use('/crop-buying-selling', optionalAuth, policy, marketplaceProxy);
router.use('/commerce', optionalAuth, policy, marketplaceProxy);

// 6. Agricultural AI Service Routes (port 4014)
router.use('/ai', optionalAuth, policy, aiProxy);
router.use('/advisories', optionalAuth, policy, aiProxy);
router.use('/orchard-requests', requireAuth, policy, aiProxy);
router.use('/weather', optionalAuth, policy, aiProxy);
router.use('/fertilizer-requests', optionalAuth, policy, aiProxy);
router.use('/fertilizer-guide', optionalAuth, policy, aiProxy);
router.use('/disease-requests', optionalAuth, policy, aiProxy);
router.use('/disease-help', optionalAuth, policy, aiProxy);

// 7. Analytics Service Routes (port 4016)
router.use('/analytics', requireAuth, policy, analyticsProxy);

// 8. RBAC: current principal's access profile, role administration, finance workflow
router.use('/access', accessRoutes);
router.use('/admin/rbac', rbacAdminRoutes);
router.use('/admin/finance', financeRoutes);

// 9. API Gateway Admin Orchestration Routes
router.use('/admin', adminRoutes);

export default router;
