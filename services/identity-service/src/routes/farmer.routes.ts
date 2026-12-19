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

const deleteMeSchema = z.object({
  body: z.object({
    otp: z.string().trim().regex(/^\d{6}$/, 'Please enter the 6-digit verification code.'),
    reason: z.string().trim().max(200).optional(),
  }),
});

// Farmer self-profile
router.get('/me', requireAuth, FarmerController.getMe);
router.patch('/me', requireAuth, validateRequest(updateFarmerSchema), FarmerController.updateMe);
router.delete('/me', requireAuth, validateRequest(deleteMeSchema), FarmerController.deleteMe);

// First-run steps after login (the name, said by voice and confirmed, or typed).
const place = z.string().trim().max(120).nullable().optional();
const locationBody = z.object({
  source: z.enum(['GPS', 'MANUAL']),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  accuracyM: z.number().nonnegative().max(100000).nullable().optional(),
  capturedAt: z.string().max(40).nullable().optional(),
  districtId: z.string().max(80).nullable().optional(),
  mandalId: z.string().max(80).nullable().optional(),
  villageId: z.string().max(80).nullable().optional(),
  stateName: place,
  districtName: place,
  mandalName: place,
  villageName: place,
  pinCode: z.string().trim().max(6).nullable().optional(),
});

const saveOnboardingSchema = z.object({
  body: z
    .object({
      name: z
        .object({
          value: z.string().trim().min(2).max(60),
          latin: z.string().trim().max(60).nullable().optional(),
          source: z.enum(['VOICE', 'TYPED']),
        })
        .optional(),
      location: locationBody.optional(),
    })
    .refine((b) => Boolean(b.name) !== Boolean(b.location), { message: 'Send either name or location.' }),
});

const saveMyLocationSchema = z.object({ body: locationBody });

const staffLocationSchema = z.object({
  body: locationBody.omit({ source: true }).extend({ reason: z.string().trim().min(3).max(300) }),
});
router.get('/me/onboarding', requireAuth, FarmerController.getOnboarding);
router.put('/me/onboarding', requireAuth, validateRequest(saveOnboardingSchema), FarmerController.saveOnboarding);

// The farmer's own location (Profile → Change location)
router.get('/me/location', requireAuth, FarmerController.getMyLocation);
router.put('/me/location', requireAuth, validateRequest(saveMyLocationSchema), FarmerController.saveMyLocation);

// Admin/Expert: list all farmers with pagination, search, filters
router.get('/', requireAuth, requirePermission('farmers.view'), FarmerController.listAll);

// Staff-assisted farmer registration
router.post('/', requireAuth, requirePermission('farmers.create'), validateRequest(createFarmerSchema), FarmerController.createByStaff);

// Filter options for the staff directory (distinct districts, states and crops)
router.get('/facets', requireAuth, requirePermission('farmers.view'), FarmerController.facets);

// Admin/Expert: 360-degree farmer dossier
router.get('/:id', requireAuth, requirePermission('farmers.view'), FarmerController.getById);

// Staff: change a farmer's location (reason required; recorded with before and after values)
router.put('/:id/location', requireAuth, requirePermission('farmers.edit'), validateRequest(staffLocationSchema), FarmerController.saveLocationByStaff);
router.get('/:id/location-history', requireAuth, requirePermission('farmers.view'), FarmerController.locationHistory);

// Admin only: Edit permitted farmer attributes with audit logging
router.patch(
  '/:id',
  requireAuth,
  requirePermission('farmers.edit'),
  validateRequest(updateFarmerSchema),
  FarmerController.updateByAdmin
);

export default router;
