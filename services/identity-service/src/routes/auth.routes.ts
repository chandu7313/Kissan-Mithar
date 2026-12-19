import { Router } from 'express';
import { z } from 'zod';
import { AuthController } from '../controllers/auth.controller.js';
import { validateRequest } from '../middleware/validate.js';
import { authLimiter, otpSendIpLimiter, otpSendLimiter, otpVerifyLimiter, refreshLimiter } from '../middleware/rateLimiter.js';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { ROLE_KEYS } from '../rbac/catalog.js';

const router = Router();

const verifyAuthSchema = z.object({
  body: z.object({
    idToken: z.string().optional(),
    phoneNumber: z.string().optional(),
    name: z.string().optional(),
    email: z.string().email().optional(),
    role: z.enum(['FARMER', 'EXPERT', 'ADMIN']).optional(),
  }),
});

const sendEmailOtpSchema = z.object({
  body: z.object({
    email: z.string().email(),
    purpose: z.enum(['LOGIN', 'RESET_PASSWORD']).optional(),
    role: z.enum(['FARMER', 'EXPERT', 'ADMIN']).optional(),
  }),
});

const verifyEmailOtpSchema = z.object({
  body: z.object({
    email: z.string().email(),
    otp: z.string().min(4).max(10),
    role: z.enum(['FARMER', 'EXPERT', 'ADMIN']).optional(),
  }),
});

const loginPasswordSchema = z.object({
  body: z.object({
    email: z.string().email(),
    password: z.string().min(1),
    role: z.enum(['FARMER', 'EXPERT', 'ADMIN']).optional(),
    // Role card selected on the login screen. Used ONLY to reject a mismatch —
    // it never grants a role; the account's stored role is authoritative.
    expectedRole: z.enum(ROLE_KEYS).optional(),
  }),
});

const resetPasswordSchema = z.object({
  body: z.object({
    email: z.string().email(),
    otp: z.string().min(4).max(10),
    newPassword: z.string().min(6),
  }),
});

const logoutSchema = z.object({
  body: z.object({
    userId: z.string().optional(),
    role: z.enum(['FARMER', 'EXPERT', 'ADMIN']).optional(),
    userName: z.string().optional(),
    userEmail: z.string().optional(),
    refreshToken: z.string().max(200).optional(),
  }),
});

const updateProfileSchema = z.object({
  body: z.object({
    photoUrl: z.string().url().optional(),
  }),
});

const sendPhoneOtpSchema = z.object({
  body: z.object({
    phoneNumber: z.string().min(10),
  }),
});

const confirmDeletionSchema = z.object({
  body: z.object({
    phoneNumber: z.string().min(10),
    otp: z.string().trim().regex(/^\d{6}$/, 'Please enter the 6-digit verification code.'),
    confirmPermanentDeletion: z.literal(true, {
      errorMap: () => ({ message: 'Explicit confirmation is required to permanently delete your account.' }),
    }),
    reason: z.string().trim().max(200).optional(),
  }),
});

const verifyPhoneOtpSchema = z.object({
  body: z.object({
    phoneNumber: z.string().min(10),
    otp: z.string().min(4).max(10),
    name: z.string().optional(),
    languageCode: z.enum(['en', 'te', 'hi', 'kn']).optional(),
    /** Current app builds: also return a refresh token that keeps the farmer logged in. */
    session: z.boolean().optional(),
    deviceLabel: z.string().max(120).optional(),
  }),
});

const refreshSchema = z.object({
  body: z.object({
    refreshToken: z.string().min(10).max(200),
    deviceLabel: z.string().max(120).optional(),
  }),
});

router.patch('/profile', requireAuth, validateRequest(updateProfileSchema), AuthController.updateProfile);
router.post('/verify', authLimiter, validateRequest(verifyAuthSchema), AuthController.verify);
router.post('/login', authLimiter, validateRequest(verifyAuthSchema), AuthController.verify);
router.post('/send-email-otp', otpSendIpLimiter, otpSendLimiter, validateRequest(sendEmailOtpSchema), AuthController.sendEmailOtp);
router.post('/verify-email-otp', otpVerifyLimiter, validateRequest(verifyEmailOtpSchema), AuthController.verifyEmailOtp);
router.post('/login-password', authLimiter, validateRequest(loginPasswordSchema), AuthController.loginWithPassword);
router.post('/reset-password', otpVerifyLimiter, validateRequest(resetPasswordSchema), AuthController.resetPassword);
router.post('/logout', optionalAuth, validateRequest(logoutSchema), AuthController.logout);

// Development-only staff account discovery (Strictly disabled in production)
router.get('/dev-accounts', AuthController.getDevAccounts);

// SECURED: audit logs now require admin authentication
router.get('/audit-logs', requireAuth, requirePermission('audit_logs.view'), AuthController.getAuditLogs);

// Phone OTP routes for Farmer mobile app
router.post('/send-phone-otp', otpSendIpLimiter, otpSendLimiter, validateRequest(sendPhoneOtpSchema), AuthController.sendPhoneOtp);
router.post('/verify-phone-otp', otpVerifyLimiter, validateRequest(verifyPhoneOtpSchema), AuthController.verifyPhoneOtp);
router.post('/refresh', refreshLimiter, validateRequest(refreshSchema), AuthController.refresh);

// Self-service account deletion verification routes (for web & in-app re-verification)
router.post('/account-deletion/send-otp', otpSendIpLimiter, otpSendLimiter, validateRequest(sendPhoneOtpSchema), AuthController.sendAccountDeletionOtp);
router.post('/account-deletion/confirm', otpVerifyLimiter, validateRequest(confirmDeletionSchema), AuthController.confirmAccountDeletion);

export default router;
