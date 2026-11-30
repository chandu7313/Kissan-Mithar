import { Router } from 'express';
import { listExperts, createExpert } from '../controllers/expert.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { cacheMiddleware } from '../middleware/cache.js';

const router = Router();

// Authenticated route
router.use(requireAuth);

router.get('/', requirePermission('experts.view', 'consultations.assign', 'service_requests.assign'), cacheMiddleware(60), listExperts);
router.post('/', requirePermission('experts.create'), createExpert);

export default router;
