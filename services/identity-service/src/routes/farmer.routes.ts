import { Router } from 'express';
import { z } from 'zod';
import { FarmerController } from '../controllers/farmer.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { validateRequest } from '../middleware/validate.js';

const router = Router();

const updateFarmerSchema = z.object({
  body: z.object({
    name: z.string().min(1).optional(),
    photoUrl: z.string().url().nullable().optional(),
    village: z.string().optional(),
    district: z.string().optional(),
    state: z.string().optional(),
    landAcres: z.number().nonnegative().optional(),
    primaryCrop: z.string().optional(),
    languageCode: z.string().min(2).max(5).optional(),
  }),
});

const createFarmerSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
    phoneNumber: z.string().min(10, 'Phone number is required').max(16),
    village: z.string().max(120).optional(),
    district: z.string().max(120).optional(),
    state: z.string().max(120).optional(),
    landAcres: z.number().nonnegative().max(10000).optional(),
    primaryCrop: z.string().max(80).optional(),
    languageCode: z.enum(['en', 'te', 'hi', 'kn']).optional(),
  }),
});

// Farmer self-profile
router.get('/me', requireAuth, FarmerController.getMe);
router.patch('/me', requireAuth, validateRequest(updateFarmerSchema), FarmerController.updateMe);

// First-run steps after login (the name, said by voice and confirmed, or typed).
const saveOnboardingSchema = z.object({
  body: z.object({
    name: z.object({
      value: z.string().trim().min(2).max(60),
      latin: z.string().trim().max(60).nullable().optional(),
      source: z.enum(['VOICE', 'TYPED']),
    }),
  }),
});
router.get('/me/onboarding', requireAuth, FarmerController.getOnboarding);
router.put('/me/onboarding', requireAuth, validateRequest(saveOnboardingSchema), FarmerController.saveOnboarding);

// Admin/Expert: list all farmers with pagination, search, filters
router.get('/', requireAuth, requirePermission('farmers.view'), FarmerController.listAll);

// Staff-assisted farmer registration
router.post('/', requireAuth, requirePermission('farmers.create'), validateRequest(createFarmerSchema), FarmerController.createByStaff);

// Filter options for the staff directory (distinct districts, states and crops)
router.get('/facets', requireAuth, requirePermission('farmers.view'), FarmerController.facets);

// Admin/Expert: 360-degree farmer dossier
router.get('/:id', requireAuth, requirePermission('farmers.view'), FarmerController.getById);

// Admin only: Edit permitted farmer attributes with audit logging
router.patch(
  '/:id',
  requireAuth,
  requirePermission('farmers.edit'),
  validateRequest(updateFarmerSchema),
  FarmerController.updateByAdmin
);

export default router;
