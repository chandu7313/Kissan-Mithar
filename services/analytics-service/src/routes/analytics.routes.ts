import { Router } from 'express';
import { AnalyticsController } from '../controllers/analytics.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { cacheMiddleware } from '../middleware/cache.js';
import { effectivePermissions } from '../middleware/rbac.js';
import { staffDataView } from '../middleware/dataView.js';
import { districtOverview } from '../services/districtAnalytics.service.js';

const router = Router();

// Legacy orchard summary — Experts and Admins only
router.get('/summary', requireAuth, requirePermission('analytics.view', 'dashboard.view'), cacheMiddleware(60), AnalyticsController.summary);

// Enterprise multi-service Executive Summary
router.get('/executive-summary', requireAuth, requirePermission('analytics.view', 'dashboard.view'), cacheMiddleware(30), AnalyticsController.executiveSummary);

// Monthly trends + 30-day deltas for the executive dashboard
router.get('/trends', requireAuth, requirePermission('analytics.view', 'dashboard.view'), cacheMiddleware(60), AnalyticsController.trends);

// District operations overview — env / district / mandal / village / date filtered, no cache
// (results depend on the caller's district scope and selected data environment)
router.get('/district-overview', requireAuth, requirePermission('analytics.view', 'dashboard.view'), async (req: any, res, next) => {
  try {
    const view = staffDataView(req);
    const q = req.query as Record<string, string | undefined>;
    const pick = (k: string) => (q[k] && q[k] !== 'ALL' ? q[k] : undefined);
    const data = await districtOverview({
      dataEnvironment: view.dataEnvironment,
      districtScope: view.districtScope ?? [],
      permissions: effectivePermissions(req.user),
      districtId: pick('districtId'),
      mandalId: pick('mandalId'),
      villageId: pick('villageId'),
      from: pick('from'),
      to: pick('to'),
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export default router;
