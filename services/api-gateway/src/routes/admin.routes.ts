import { Router } from 'express';
import { z } from 'zod';
import { AdminController } from '../controllers/admin.controller.js';
import { authenticate, authorizeResource, requirePermission, requireStaff, requireAnyPermission } from '../middleware/authorize.js';
import { RbacAdminService } from '../services/rbacAdmin.service.js';
import { validateRequest } from '../middleware/validate.js';

const router = Router();

const createAdminSchema = z.object({
  body: z.object({
    name: z.string().min(2, 'Name must be at least 2 characters'),
    email: z.string().email('Valid email address required'),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    mobileNumber: z.string().optional(),
    photoUrl: z.string().url().optional(),
  }),
});

const updateAdminSchema = z.object({
  body: z.object({
    name: z.string().min(2).optional(),
    email: z.string().email().optional(),
    password: z.string().min(8).optional(),
    mobileNumber: z.string().optional(),
    photoUrl: z.string().url().optional(),
  }),
});

import { cacheMiddleware } from '../middleware/cache.js';

// All admin routes require an authenticated, ACTIVE staff account (resolved
// from the database) plus a granular permission per operation.
router.use(authenticate, requireStaff);

const protectTarget = (action: 'edit' | 'delete') =>
  authorizeResource(async (req, principal): Promise<true> => {
    await RbacAdminService.guardLegacyAdminMutation(principal, req.params.id, action);
    return true;
  });

// Administrative account management (legacy Admin Accounts screen).
// Creating or deleting an admin account implies assigning / removing a business
// role, which is Founder-only authority (users.assign_role).
router.get('/users', requirePermission('users.view'), AdminController.listUsers);
router.post('/users', requirePermission('users.create', 'users.assign_role'), validateRequest(createAdminSchema), AdminController.createUser);
router.patch('/users/:id', requirePermission('users.edit'), protectTarget('edit'), validateRequest(updateAdminSchema), AdminController.updateUser);
router.delete('/users/:id', requirePermission('users.assign_role'), protectTarget('delete'), AdminController.deleteUser);

// Infrastructure and telemetry health (15s cache protects against duplicate UI polling)
router.get('/system-health', requireAnyPermission('system.health.view'), cacheMiddleware(15), AdminController.getSystemHealth);

export default router;
