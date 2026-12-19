import { Request, Response, NextFunction } from 'express';
import { AuthService } from '../services/auth.service.js';
import { PhoneOtpService } from '../services/phoneOtp.service.js';
import { AccountDeletionService } from '../services/accountDeletion.service.js';
import { AppError } from '../middleware/errorHandler.js';
import { env } from '../config/env.js';
import { clientIp } from '../middleware/rateLimiter.js';

export class AuthController {
  static async verify(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { idToken, phoneNumber, name, email, role } = req.body;

      // SECURITY: this endpoint only authenticates FARMERS via a Firebase ID token.
      // Staff (EXPERT / ADMIN) must prove possession of a credential through
      // /auth/login-password or /auth/verify-email-otp — a role or email in the
      // request body is never sufficient to obtain a staff session.
      if (role && role !== 'FARMER') {
        throw new AppError('Staff accounts must sign in with email + password or email OTP.', 403);
      }
      if (!idToken && env.NODE_ENV === 'production') {
        throw new AppError('A verified Firebase ID token is required.', 401);
      }
      const ipAddress = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1';
      const userAgent = req.headers['user-agent'] || 'Unknown Client';

      const result = await AuthService.verifyAndAuthenticate({
        idToken,
        phoneNumber,
        name,
        email,
        role,
        ipAddress,
        userAgent,
      });

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async sendEmailOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { email, purpose, role } = req.body;
      const result = await AuthService.sendEmailOtp({ email, purpose, role });
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async verifyEmailOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { email, otp, role } = req.body;
      const ipAddress = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1';
      const userAgent = req.headers['user-agent'] || 'Unknown Client';

      const result = await AuthService.verifyEmailOtpAndLogin({
        email,
        otp,
        role,
        ipAddress,
        userAgent,
      });

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async loginWithPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { email, password, role, expectedRole } = req.body;
      const ipAddress = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1';
      const userAgent = req.headers['user-agent'] || 'Unknown Client';

      const result = await AuthService.loginWithPassword({
        email,
        password,
        role,
        expectedRole,
        ipAddress,
        userAgent,
      });

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async resetPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { email, otp, newPassword } = req.body;
      const ipAddress = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1';
      const userAgent = req.headers['user-agent'] || 'Unknown Client';

      const result = await AuthService.resetPasswordWithOtp({
        email,
        otp,
        newPassword,
        ipAddress,
        userAgent,
      });

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async logout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId, role, userName, userEmail, refreshToken } = req.body;
      const authUser = (req as any).user;
      const ipAddress = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1';
      const userAgent = req.headers['user-agent'] || 'Unknown Client';

      const result = await AuthService.recordLogout({
        // The verified token identity wins over body values (which are client-controlled)
        userId: authUser?.userId || userId || 'UNKNOWN_USER',
        role: authUser?.role || role || 'EXPERT',
        userName: authUser?.name || userName || 'Agronomist',
        userEmail: authUser?.email || userEmail,
        ipAddress,
        userAgent,
        refreshToken,
        sessionId: authUser?.sid,
      });

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getAuditLogs(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = (req.query.userId as string) || undefined;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 20;

      const logs = await AuthService.getAuthAuditLogs(userId, limit);

      res.status(200).json({
        success: true,
        data: logs,
      });
    } catch (error) {
      next(error);
    }
  }
  static async updateProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authUser = (req as any).user;
      if (!authUser) {
        res.status(401).json({ success: false, message: 'Unauthorized' });
        return;
      }
      const { photoUrl } = req.body;
      const result = await AuthService.updateProfile({
        userId: authUser.userId,
        role: authUser.role,
        photoUrl,
      });

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async sendPhoneOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { phoneNumber } = req.body;
      const result = await AuthService.sendPhoneOtp({ phoneNumber, ipAddress: clientIp(req) });
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async verifyPhoneOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { phoneNumber, otp, name, languageCode, session, deviceLabel } = req.body;
      const ipAddress = clientIp(req);
      const userAgent = req.headers['user-agent'] || 'Unknown Client';

      const result = await AuthService.verifyPhoneOtp({
        phoneNumber,
        otp,
        name,
        languageCode,
        ipAddress,
        userAgent,
        // Current app builds ask for a session that keeps the farmer logged in.
        session: session === true ? { deviceLabel, userAgent, ip: ipAddress } : undefined,
      });

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async refresh(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { refreshToken, deviceLabel } = req.body;
      const result = await AuthService.refreshSession({
        refreshToken,
        deviceLabel,
        ipAddress: clientIp(req),
        userAgent: req.headers['user-agent'] || 'Unknown Client',
      });
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async getDevAccounts(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const accounts = await AuthService.getDevelopmentAccounts();
      res.status(200).json({
        success: true,
        data: accounts,
      });
    } catch (error) {
      next(error);
    }
  }

  static async sendAccountDeletionOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { phoneNumber } = req.body;
      const result = await PhoneOtpService.issue(phoneNumber, { ip: clientIp(req) });
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async confirmAccountDeletion(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { phoneNumber, otp, reason } = req.body;
      const result = await AccountDeletionService.deleteByPhoneWithOtp(phoneNumber, otp, {
        reason,
        ipAddress: clientIp(req),
        userAgent: req.headers['user-agent'] || 'Unknown Client',
      });
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }
}
