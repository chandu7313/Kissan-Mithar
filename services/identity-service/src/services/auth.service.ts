import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { getFirebaseAuth } from '../config/firebase.js';
import { PhoneOtpService } from './phoneOtp.service.js';
import { SessionContext, SessionService } from './session.service.js';
import { onboardingStatus } from './onboarding.service.js';
import { AuthUserPayload, UserRole } from '../types/index.js';
import { AppError } from '../middleware/errorHandler.js';

// In-memory OTP store — ONLY used in development mode
const memoryOtpStore = new Map<string, { otp: string; purpose: string; expiresAt: number; isUsed: boolean; attempts: number }>();
let devAccountsCache: { data: any[]; expiresAt: number } | null = null;

const isProduction = env.NODE_ENV === 'production';
const isLambda = Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);

// Max OTP verification attempts before lockout
const MAX_OTP_ATTEMPTS = 5;

export interface VerifyAuthDto {
  idToken?: string;
  phoneNumber?: string;
  name?: string;
  email?: string;
  role?: UserRole;
  staffRole?: string;
  languageCode?: string;
  ipAddress?: string;
  userAgent?: string;
  preloadedRecord?: { role: 'EXPERT' | 'ADMIN'; record: any };
  /** Farmer phone login: also start an app session (refresh token + short access token). */
  session?: SessionContext;
  /** Logged in with a test number: a new account is created as demo data. */
  testAccount?: boolean;
  loginMethod?: string;
}

export interface RecordLogoutDto {
  userId: string;
  role?: UserRole;
  userName?: string;
  userEmail?: string;
  ipAddress?: string;
  userAgent?: string;
  /** The app's refresh token: logging out ends that session on the server too. */
  refreshToken?: string;
  /** Session id from the access token (`sid`), when no refresh token is sent. */
  sessionId?: string;
}

export class AuthService {
  /**
   * Hashes a password using bcrypt (10 salt rounds)
   */
  static async hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, 10);
  }

  /**
   * Compares a plaintext password against a bcrypt hash.
   * Also supports legacy SHA-256 hashes for backward compatibility.
   */
  static async verifyPassword(password: string, hash: string): Promise<boolean> {
    // Try bcrypt first
    try {
      const bcryptMatch = await bcrypt.compare(password, hash);
      if (bcryptMatch) return true;
    } catch {
      // Not a bcrypt hash, try legacy
    }
    // Legacy SHA-256 fallback (for existing passwords before migration)
    const legacyHash = crypto.createHash('sha256').update(password + (env.JWT_SECRET || 'kissan_salt')).digest('hex');
    return legacyHash === hash;
  }

  /**
   * Generates a cryptographically secure 6-digit OTP
   */
  static generateOtp(): string {
    return crypto.randomInt(100000, 999999).toString();
  }

  /**
   * Issues a signed JWT for the authenticated user
   */
  static generateJwt(payload: AuthUserPayload, options: { sessionId?: string } = {}): string {
    // Staff sessions are short-lived. Farmers with an app session get a short access token
    // (the app renews it with its refresh token); older app builds keep the long-lived token.
    const isStaff = payload.role === 'ADMIN' || payload.role === 'EXPERT';
    const expiresIn = isStaff
      ? env.STAFF_JWT_EXPIRES_IN
      : options.sessionId
        ? env.FARMER_ACCESS_TOKEN_TTL
        : env.JWT_EXPIRES_IN;
    const claims = options.sessionId ? { ...payload, sid: options.sessionId } : payload;
    return jwt.sign(claims, env.JWT_SECRET, { expiresIn: expiresIn as any });
  }

  /** Seconds until a token we just signed expires. */
  static secondsLeft(token: string): number {
    const decoded = jwt.decode(token) as { exp?: number } | null;
    return decoded?.exp ? Math.max(0, decoded.exp - Math.floor(Date.now() / 1000)) : 0;
  }

  /** Token claims for a farmer record. */
  static farmerPayload(farmer: any): AuthUserPayload {
    return {
      userId: farmer.id,
      firebaseUid: farmer.firebaseUid,
      phoneNumber: farmer.phoneNumber,
      role: 'FARMER',
      farmerId: farmer.id,
      name: farmer.name,
      photoUrl: farmer.photoUrl ?? undefined,
    };
  }

  /**
   * Records a user authentication event in database
   */
  static async recordAuthAudit(params: {
    userId: string;
    userType: UserRole;
    userName?: string;
    userEmail?: string;
    action: 'LOGIN' | 'LOGOUT' | 'TOKEN_REFRESH' | 'PASSWORD_RESET';
    ipAddress?: string;
    userAgent?: string;
    metadata?: any;
  }) {
    try {
      if ((prisma as any).authAuditLog) {
        return await (prisma as any).authAuditLog.create({
          data: {
            userId: params.userId,
            userType: params.userType,
            userName: params.userName || null,
            userEmail: params.userEmail || null,
            action: params.action,
            ipAddress: params.ipAddress || null,
            userAgent: params.userAgent || null,
            metadata: params.metadata || {},
          },
        });
      }
    } catch (err) {
      logger.warn({ err }, 'Could not persist auth audit log');
    }
    return null;
  }

  /**
   * Generates and dispatches a 6-digit OTP to the user's email
   */
  static async sendEmailOtp(params: { email: string; purpose?: 'LOGIN' | 'RESET_PASSWORD'; role?: UserRole }) {
    const email = params.email.trim().toLowerCase();
    const purpose = params.purpose || 'LOGIN';
    const role = params.role || 'EXPERT';

    // No e-mail provider is connected yet, so in production a code could only ever be
    // delivered by returning it to the caller — which would let anyone sign in as any staff
    // member. Staff sign in with their password until e-mail delivery exists.
    if (isProduction) {
      throw new AppError('E-mail codes are not available yet. Please sign in with your password.', 503, {
        code: 'EMAIL_OTP_UNAVAILABLE',
      });
    }

    const otp = this.generateOtp();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes expiry

    // Save in Database
    try {
      if ((prisma as any).emailOtp) {
        await (prisma as any).emailOtp.create({
          data: {
            email,
            otp,
            purpose,
            expiresAt,
            isUsed: false,
          },
        });
      }
    } catch (err) {
      logger.warn({ err }, 'DB OTP save fallback');
    }

    // In-memory fallback — DEVELOPMENT ONLY
    if (!isProduction) {
      memoryOtpStore.set(`${email}_${purpose}`, {
        otp,
        purpose,
        expiresAt: expiresAt.getTime(),
        isUsed: false,
        attempts: 0,
      });
    }

    logger.info({ email, purpose, role }, 'Email OTP generated');

    // In development, log the OTP for convenience
    if (!isProduction) {
      console.log(`\n======================================================`);
      console.log(`📧 [KISAN MITHAR] OTP FOR: ${email}`);
      console.log(`🔑 PURPOSE: ${purpose} | CODE: [ ${otp} ]`);
      console.log(`======================================================\n`);
    }

    // Development only (production returned above): the code is shown for local testing.
    return {
      success: true,
      message: `A 6-digit verification code has been dispatched to ${email}`,
      email,
      purpose,
      expiresInMinutes: 10,
      devOtp: otp,
    };
  }

  /**
   * Verifies 6-digit Email OTP and issues authenticated session
   */
  static async verifyEmailOtpAndLogin(params: {
    email: string;
    otp: string;
    role?: UserRole;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const email = params.email.trim().toLowerCase();
    const otp = params.otp.trim();
    const role: UserRole = params.role || (email.includes('admin') ? 'ADMIN' : 'EXPERT');

    let isValid = false;

    // Check DB first
    try {
      if ((prisma as any).emailOtp) {
        const otpRecord = await (prisma as any).emailOtp.findFirst({
          where: {
            email,
            otp,
            purpose: 'LOGIN',
            isUsed: false,
            expiresAt: { gt: new Date() },
          },
          orderBy: { createdAt: 'desc' },
        });

        if (otpRecord) {
          isValid = true;
          await (prisma as any).emailOtp.update({
            where: { id: otpRecord.id },
            data: { isUsed: true },
          });
        }
      }
    } catch (err) {
      logger.warn({ err }, 'DB OTP verification fallback');
    }

    // Fallback to memory store — DEVELOPMENT ONLY
    if (!isValid && !isProduction) {
      const memRecord = memoryOtpStore.get(`${email}_LOGIN`);
      if (memRecord) {
        memRecord.attempts = (memRecord.attempts || 0) + 1;
        if (memRecord.attempts > MAX_OTP_ATTEMPTS) {
          throw new AppError('Too many OTP attempts. Please request a new code.', 429);
        }
        if (memRecord.otp === otp && !memRecord.isUsed && Date.now() < memRecord.expiresAt) {
          isValid = true;
          memRecord.isUsed = true;
        }
      }
    }

    if (!isValid) {
      throw new AppError('Invalid or expired OTP verification code. Please request a new code.', 400);
    }

    return await this.verifyAndAuthenticate({
      email,
      role,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });
  }

  /**
   * Logs in an Expert or Admin using Email + Password
   */
  static async loginWithPassword(params: {
    email: string;
    password: string;
    role?: UserRole;
    expectedRole?: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const email = params.email.trim().toLowerCase();
    const password = params.password.trim();
    const role: UserRole = params.role || (email.includes('admin') ? 'ADMIN' : 'EXPERT');

    let expertRecord: any = null;
    let adminRecord: any = null;
    let actualRole: UserRole = role;

    try {
      // Query expert and admin in parallel to avoid extra remote DB round-trips
      const [foundExpert, foundAdmin] = await Promise.all([
        prisma.expert.findUnique({ where: { email } }),
        prisma.admin.findUnique({ where: { email } }),
      ]);
      if (foundExpert) {
        expertRecord = foundExpert;
        actualRole = 'EXPERT';
      } else if (foundAdmin) {
        adminRecord = foundAdmin;
        actualRole = 'ADMIN';
      }
    } catch (err) {
      logger.warn({ err }, 'DB query during login');
    }

    const activeAccount = expertRecord || adminRecord;
    if (activeAccount && activeAccount.isActive === false) {
      throw new AppError('This staff account has been deactivated or suspended. Please contact administration.', 403);
    }

    const userHash = expertRecord?.passwordHash || adminRecord?.passwordHash;
    if (!userHash) {
      throw new AppError('Incorrect email or password. Please verify your credentials or sign in with OTP.', 401);
    }

    const isPasswordValid = await this.verifyPassword(password, userHash);

    if (!isPasswordValid) {
      throw new AppError('Incorrect email or password. Please verify your credentials or sign in with OTP.', 401);
    }

    const authoritativeStaffRole = activeAccount?.staffRole || (actualRole === 'ADMIN' ? 'SYSTEM_ADMIN' : 'AGRONOMY_EXPERT');

    // Role-card mismatch: the selected card must match the account's stored role.
    // Checked only AFTER the password is verified so it cannot be used to probe roles.
    if (params.expectedRole && params.expectedRole !== authoritativeStaffRole) {
      await this.recordAuthAudit({
        userId: activeAccount.id,
        userType: actualRole,
        userName: activeAccount.name,
        userEmail: email,
        action: 'LOGIN',
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        metadata: { outcome: 'DENIED_ROLE_MISMATCH', expectedRole: params.expectedRole, actualRole: authoritativeStaffRole },
      });
      throw new AppError(
        'This account is not assigned to the selected role. Sign in with the account for that role.',
        403
      );
    }

    return await this.verifyAndAuthenticate({
      email,
      name: expertRecord?.name || adminRecord?.name,
      phoneNumber: expertRecord?.phoneNumber || adminRecord?.mobileNumber,
      role: actualRole,
      staffRole: authoritativeStaffRole,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      preloadedRecord: expertRecord
        ? { role: 'EXPERT', record: expertRecord }
        : adminRecord
          ? { role: 'ADMIN', record: adminRecord }
          : undefined,
    });
  }

  /**
   * Resets user password after verifying 6-digit Email OTP
   */
  static async resetPasswordWithOtp(params: {
    email: string;
    otp: string;
    newPassword: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const email = params.email.trim().toLowerCase();
    const otp = params.otp.trim();
    const newPassword = params.newPassword.trim();

    if (newPassword.length < 6) {
      throw new AppError('New password must be at least 6 characters long.', 400);
    }

    let isValid = false;

    // Check DB for RESET_PASSWORD OTP
    try {
      if ((prisma as any).emailOtp) {
        const otpRecord = await (prisma as any).emailOtp.findFirst({
          where: {
            email,
            otp,
            purpose: 'RESET_PASSWORD',
            isUsed: false,
            expiresAt: { gt: new Date() },
          },
          orderBy: { createdAt: 'desc' },
        });

        if (otpRecord) {
          isValid = true;
          await (prisma as any).emailOtp.update({
            where: { id: otpRecord.id },
            data: { isUsed: true },
          });
        }
      }
    } catch (err) {
      logger.warn({ err }, 'DB reset OTP verification');
    }

    // Fallback to memory store — DEVELOPMENT ONLY
    if (!isValid && !isProduction) {
      const memRecord = memoryOtpStore.get(`${email}_RESET_PASSWORD`);
      if (memRecord && memRecord.otp === otp && !memRecord.isUsed && Date.now() < memRecord.expiresAt) {
        isValid = true;
        memRecord.isUsed = true;
      }
    }

    if (!isValid) {
      throw new AppError('Invalid or expired password reset OTP.', 400);
    }

    const passwordHash = await this.hashPassword(newPassword);

    // Update in Database
    let updatedUserType: UserRole = 'EXPERT';
    let userId = 'EXPERT-001';

    try {
      const expert = await prisma.expert.findUnique({ where: { email } });
      if (expert) {
        await prisma.expert.update({
          where: { email },
          data: { passwordHash },
        });
        userId = expert.id;
        updatedUserType = 'EXPERT';
      } else {
        const admin = await prisma.admin.findUnique({ where: { email } });
        if (admin) {
          await prisma.admin.update({
            where: { email },
            data: { passwordHash },
          });
          userId = admin.id;
          updatedUserType = 'ADMIN';
        }
      }
    } catch (err) {
      logger.warn({ err }, 'DB password update');
    }

    // Record PASSWORD_RESET in Audit Trail
    await this.recordAuthAudit({
      userId,
      userType: updatedUserType,
      userEmail: email,
      action: 'PASSWORD_RESET',
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      metadata: { timestamp: new Date().toISOString() },
    });

    return {
      success: true,
      message: 'Password has been successfully updated. You can now log in with your new password.',
    };
  }

  /**
   * Verifies Firebase ID Token or handles mock login, upserting user and recording LOGIN audit
   */
  static async verifyAndAuthenticate(dto: VerifyAuthDto) {
    let firebaseUid: string = '';
    let phoneNumber: string = dto.phoneNumber || '';
    let name: string = dto.name || 'User';
    let role: UserRole = dto.role || 'FARMER';
    const email: string = dto.email || '';

    const auth = dto.idToken ? getFirebaseAuth() : null;

    // In production a Firebase token must really be checked. If the Admin SDK did not start
    // (bad or missing key), refuse instead of trusting the token unchecked.
    if (dto.idToken && isProduction && (!auth || env.MOCK_FIREBASE_AUTH)) {
      logger.error('Firebase sign-in refused: Firebase Admin is not available in production');
      throw new AppError('This sign-in method is not available. Please sign in with your mobile number.', 503, {
        code: 'FIREBASE_UNAVAILABLE',
      });
    }

    if (auth && dto.idToken && !env.MOCK_FIREBASE_AUTH) {
      try {
        const decodedToken = await auth.verifyIdToken(dto.idToken);
        firebaseUid = decodedToken.uid;
        phoneNumber = decodedToken.phone_number || phoneNumber;
        name = decodedToken.name || name;
      } catch (err: any) {
        throw new AppError('Invalid Firebase ID Token', 401, err.message);
      }
    } else if (dto.idToken) {
      firebaseUid = `mock_firebase_${phoneNumber.replace(/[^0-9]/g, '')}`;
    }

    if (!firebaseUid) {
      firebaseUid = `custom_auth_${phoneNumber.replace(/[^0-9]/g, '')}`;
    }

    // Upsert or Retrieve User in Database
    let farmerRecord: any = null;
    let expertRecord: any = null;
    let adminRecord: any = null;

    try {
      if (role === 'FARMER') {
        if (!phoneNumber) throw new AppError('Phone number required for farmer login', 400);
        farmerRecord = await prisma.farmer.upsert({
          where: { phoneNumber },
          update: {
            name: name && name !== 'farmer' && name !== 'User' && name !== 'Farmer' ? name : undefined,
            firebaseUid: firebaseUid || undefined,
            languageCode: dto.languageCode || undefined,
          },
          create: {
            firebaseUid,
            phoneNumber,
            name: 'farmer',
            languageCode: dto.languageCode || 'en',
            // Accounts created by test numbers (Play Store review, demos) stay out of production figures.
            ...(dto.testAccount ? { dataEnvironment: 'DEMO', sourceType: 'TEST_NUMBER' } : {}),
          },
        });
      } else if (dto.preloadedRecord) {
        if (dto.preloadedRecord.role === 'EXPERT') {
          expertRecord = dto.preloadedRecord.record;
          role = 'EXPERT';
        } else {
          adminRecord = dto.preloadedRecord.record;
          role = 'ADMIN';
        }
      } else {
        // For EXPERT and ADMIN, strictly query the DB
        if (role === 'EXPERT') {
          if (email) expertRecord = await prisma.expert.findUnique({ where: { email } });
          else if (phoneNumber) expertRecord = await prisma.expert.findUnique({ where: { phoneNumber } });

          if (!expertRecord && email) {
            adminRecord = await prisma.admin.findUnique({ where: { email } });
            if (adminRecord) role = 'ADMIN';
          }
        } else if (role === 'ADMIN') {
          if (email) adminRecord = await prisma.admin.findUnique({ where: { email } });

          if (!adminRecord && email) {
            expertRecord = await prisma.expert.findUnique({ where: { email } });
            if (expertRecord) role = 'EXPERT';
          }
        }

        if (!expertRecord && !adminRecord) {
          throw new AppError('Account not found. Please contact administration.', 401);
        }
      }
    } catch (dbError: any) {
      if (dbError instanceof AppError) throw dbError;
      throw new AppError('Database error during authentication', 500, dbError.message);
    }

    if (role === 'ADMIN' || role === 'EXPERT') {
      const activeRecord = adminRecord || expertRecord;
      if (activeRecord && activeRecord.isActive === false) {
        throw new AppError('This staff account has been deactivated or suspended. Please contact administration.', 403);
      }
    }

    const userId = farmerRecord?.id || expertRecord?.id || adminRecord?.id;
    if (!userId) throw new AppError('Failed to resolve user record', 500);

    const authoritativeStaffRole = dto.staffRole || adminRecord?.staffRole || expertRecord?.staffRole || (role === 'ADMIN' ? 'SYSTEM_ADMIN' : role === 'EXPERT' ? 'AGRONOMY_EXPERT' : undefined);

    const payload: AuthUserPayload = {
      userId,
      firebaseUid,
      phoneNumber: expertRecord?.phoneNumber || farmerRecord?.phoneNumber || adminRecord?.mobileNumber || phoneNumber,
      role,
      staffRole: authoritativeStaffRole,
      farmerId: farmerRecord?.id || (role === 'FARMER' ? userId : undefined),
      expertId: expertRecord?.id || (role === 'EXPERT' ? userId : undefined),
      adminId: adminRecord?.id || (role === 'ADMIN' ? userId : undefined),
      name: farmerRecord?.name || expertRecord?.name || adminRecord?.name || name,
      photoUrl: farmerRecord?.photoUrl || expertRecord?.photoUrl || adminRecord?.photoUrl,
    };

    // Farmer phone logins from the current app also get a session that keeps them logged in.
    let refreshToken: string | undefined;
    let sessionId: string | undefined;
    if (dto.session && role === 'FARMER') {
      const started = await SessionService.start(userId, 'FARMER', dto.session);
      refreshToken = started.refreshToken;
      sessionId = started.session.familyId;
    }

    const token = this.generateJwt(payload, { sessionId });

    // Record LOGIN event in database audit table (await on Lambda so context isn't frozen; async locally)
    const auditPromise = this.recordAuthAudit({
      userId,
      userType: role,
      userName: payload.name,
      userEmail: expertRecord?.email || adminRecord?.email || email,
      action: 'LOGIN',
      ipAddress: dto.ipAddress,
      userAgent: dto.userAgent,
      metadata: {
        loginMethod: dto.loginMethod || (dto.idToken ? 'firebase_token' : 'email_auth'),
        role,
        staffRole: authoritativeStaffRole,
        ...(dto.testAccount ? { testNumber: true } : {}),
        ...(refreshToken ? { session: true } : {}),
      },
    }).catch((err) => logger.warn({ err }, 'Async LOGIN audit failed'));
    if (isLambda) {
      await auditPromise;
    }

    return {
      token,
      ...(refreshToken ? { refreshToken, expiresIn: this.secondsLeft(token) } : {}),
      // What a farmer still has to do before home (the app goes straight there).
      ...(farmerRecord ? { onboarding: onboardingStatus(farmerRecord) } : {}),
      user: {
        ...payload,
        email: expertRecord?.email || adminRecord?.email || email,
        staffRole: authoritativeStaffRole,
        profile: farmerRecord || expertRecord || adminRecord,
      },
    };
  }

  /**
   * Records user LOGOUT event in PostgreSQL
   */
  static async recordLogout(dto: RecordLogoutDto) {
    const role: UserRole = dto.role || 'EXPERT';
    // End the app session first, so the refresh token stops working even if the audit write fails.
    try {
      if (dto.refreshToken) await SessionService.revokeByToken(dto.refreshToken, 'LOGOUT');
      else if (dto.sessionId) await SessionService.revokeFamily(dto.sessionId, 'LOGOUT');
    } catch (err) {
      logger.warn({ err }, 'Could not end the app session on logout');
    }
    const auditPromise = this.recordAuthAudit({
      userId: dto.userId,
      userType: role,
      userName: dto.userName,
      userEmail: dto.userEmail,
      action: 'LOGOUT',
      ipAddress: dto.ipAddress,
      userAgent: dto.userAgent,
      metadata: {
        timestamp: new Date().toISOString(),
      },
    }).catch((err) => logger.warn({ err }, 'Async LOGOUT audit failed'));
    if (isLambda) {
      await auditPromise;
    }

    return {
      success: true,
      message: 'Logged out and activity recorded successfully',
    };
  }

  /**
   * Retrieves recent login/logout audit history
   */
  static async getAuthAuditLogs(userId?: string, limit: number = 20) {
    try {
      if ((prisma as any).authAuditLog) {
        const whereClause = userId ? { userId } : {};
        return await (prisma as any).authAuditLog.findMany({
          where: whereClause,
          orderBy: { timestamp: 'desc' },
          take: limit,
        });
      }
    } catch (err) {
      logger.warn({ err }, 'Error querying auth audit logs');
    }
    return [];
  }

  /**
   * Updates user profile (like photoUrl)
   */
  static async updateProfile(params: {
    userId: string;
    role: UserRole;
    photoUrl?: string;
  }) {
    const { userId, role, photoUrl } = params;

    let updatedProfile = null;
    try {
      if (role === 'FARMER') {
        updatedProfile = await prisma.farmer.update({
          where: { id: userId },
          data: { photoUrl: photoUrl !== undefined ? photoUrl : undefined },
        });
      } else if (role === 'EXPERT') {
        updatedProfile = await prisma.expert.update({
          where: { id: userId },
          data: { photoUrl: photoUrl !== undefined ? photoUrl : undefined },
        });
      } else if (role === 'ADMIN') {
        updatedProfile = await prisma.admin.update({
          where: { id: userId },
          data: { photoUrl: photoUrl !== undefined ? photoUrl : undefined },
        });
      }
    } catch (err) {
      logger.error({ err }, 'Failed to update profile');
      throw new AppError('Failed to update profile', 500);
    }

    return {
      success: true,
      user: updatedProfile,
    };
  }

  /**
   * Sends a 6-digit login code by SMS (Fast2SMS in production). The code itself is
   * never returned or logged in production — see PhoneOtpService.
   */
  static async sendPhoneOtp(params: { phoneNumber: string; ipAddress?: string }) {
    const issued = await PhoneOtpService.issue(params.phoneNumber, { ip: params.ipAddress });
    return {
      success: true,
      message: `OTP sent to +91 ${issued.phone}`,
      phoneNumber: `+91 ${issued.phone}`,
      expiresInSeconds: issued.expiresInSeconds,
      resendAfterSeconds: issued.resendAfterSeconds,
      // Kept for app builds that still read it.
      expiresInMinutes: Math.round(issued.expiresInSeconds / 60),
      ...(issued.devOtp ? { devOtp: issued.devOtp } : {}),
    };
  }

  /**
   * Verifies the SMS code and logs the farmer in (creating the account on first login).
   * With `session`, the farmer also gets a refresh token that keeps them logged in.
   */
  static async verifyPhoneOtp(params: {
    phoneNumber: string;
    otp: string;
    name?: string;
    languageCode?: string;
    ipAddress?: string;
    userAgent?: string;
    session?: SessionContext;
  }) {
    const { phone, testNumber } = await PhoneOtpService.verify(params.phoneNumber, params.otp);
    return await this.verifyAndAuthenticate({
      phoneNumber: `+91${phone}`,
      name: params.name || 'farmer',
      languageCode: params.languageCode,
      role: 'FARMER',
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      session: params.session,
      testAccount: testNumber,
      loginMethod: testNumber ? 'phone_otp_test_number' : 'phone_otp',
    });
  }

  /**
   * Renews a farmer's app session: a new refresh token and a fresh access token with the
   * farmer's current name and photo. Fails with 401 (coded) when the session has ended.
   */
  static async refreshSession(params: { refreshToken: string; ipAddress?: string; userAgent?: string; deviceLabel?: string }) {
    const { session, refreshToken } = await SessionService.rotate(params.refreshToken, {
      ip: params.ipAddress,
      userAgent: params.userAgent,
      deviceLabel: params.deviceLabel,
    });
    const farmer = session.role === 'FARMER' ? await prisma.farmer.findUnique({ where: { id: session.userId } }) : null;
    if (!farmer) {
      await SessionService.revokeFamily(session.familyId, 'ACCOUNT_GONE');
      throw new AppError('Please log in again.', 401, { code: 'SESSION_REVOKED' });
    }
    const payload = this.farmerPayload(farmer);
    const token = this.generateJwt(payload, { sessionId: session.familyId });
    return {
      token,
      refreshToken,
      expiresIn: this.secondsLeft(token),
      user: { ...payload, profile: farmer },
    };
  }

  /**
   * Discovers authorized development accounts for developer quick-login.
   * STRICT SAFEGUARD: Throws 403 Forbidden immediately in production environments.
   * NEVER returns passwords or password hashes.
   */
  static async getDevelopmentAccounts() {
    if (isProduction && !env.ALLOW_DEMO_LOGIN) {
      throw new AppError('Developer accounts discovery is strictly forbidden in production.', 403);
    }

    if (devAccountsCache && devAccountsCache.expiresAt > Date.now()) {
      return devAccountsCache.data;
    }

    const ROLES_SPEC = [
      {
        key: 'SUPER_ADMIN',
        roleName: 'Founder / Super Admin',
        description: 'Executive oversight, company KPI telemetry & full platform governance',
        targetType: 'ADMIN',
        defaultTab: 'dashboard',
        icon: 'Crown',
      },
      {
        key: 'SYSTEM_ADMIN',
        roleName: 'System Administrator',
        description: 'Telemetry monitoring, audit logs, system health & technical operations',
        targetType: 'ADMIN',
        defaultTab: 'system',
        icon: 'Server',
      },
      {
        key: 'OPERATIONS_MANAGER',
        roleName: 'Operations Manager',
        description: 'Service requests, dispatch queues, SLAs & operational desk',
        targetType: 'ADMIN',
        defaultTab: 'services',
        icon: 'Briefcase',
      },
      {
        key: 'AGRONOMY_EXPERT',
        roleName: 'Agriculture Expert',
        description: 'Orchard soil evaluations, crop prescriptions & tele-consultations',
        targetType: 'EXPERT',
        defaultTab: 'consultations',
        icon: 'Sprout',
      },
      {
        key: 'PROCUREMENT_MANAGER',
        roleName: 'Procurement Manager',
        description: 'Agri-bazaar listings, produce procurement & farmer market connections',
        targetType: 'ADMIN',
        defaultTab: 'agri-bazaar',
        icon: 'ShoppingCart',
      },
      {
        key: 'FARMER_SUPPORT',
        roleName: 'Farmer Support Executive',
        description: 'Farmer directory dossiers, KYC verification & helpline issue tickets',
        targetType: 'ADMIN',
        defaultTab: 'farmers',
        icon: 'Headphones',
      },
      {
        key: 'FIELD_COORDINATOR',
        roleName: 'Field Services Coordinator',
        description: 'Farm labour deployment, equipment reservations & machinery dispatch',
        targetType: 'ADMIN',
        defaultTab: 'labour',
        icon: 'Tractor',
      },
      {
        key: 'FINANCE_COMPLIANCE',
        roleName: 'Finance & Compliance Officer',
        description: 'Subsidy audit logs, transaction settlements & compliance exports',
        targetType: 'ADMIN',
        defaultTab: 'reports',
        icon: 'FileSpreadsheet',
      },
      {
        key: 'MARKETING_MANAGER',
        roleName: 'Marketing & Content Manager',
        description: 'Mobile push broadcasts, scheme announcements & localized campaigns',
        targetType: 'ADMIN',
        defaultTab: 'notifications',
        icon: 'Megaphone',
      },
      {
        key: 'BUSINESS_ANALYST',
        roleName: 'Business Analyst / Read-Only Auditor',
        description: 'Yield analytics, export trends, platform reporting & audit trail',
        targetType: 'ADMIN',
        defaultTab: 'reports',
        icon: 'LineChart',
      },
    ];

    const [activeAdmins, activeExperts] = await Promise.all([
      prisma.admin.findMany({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          email: true,
          staffRole: true,
          isActive: true,
          passwordHash: true,
        },
      }),
      prisma.expert.findMany({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          email: true,
          staffRole: true,
          isActive: true,
          passwordHash: true,
        },
      }),
    ]);

    const mapped = ROLES_SPEC.map((spec) => {
      let matchedRecord: any = null;

      if (spec.targetType === 'EXPERT') {
        matchedRecord = activeExperts.find((e) => e.staffRole === spec.key) || activeExperts[0];
      } else {
        matchedRecord = activeAdmins.find((a) => a.staffRole === spec.key);
        // Fallback for SUPER_ADMIN if legacy admin@gmail.com exists
        if (!matchedRecord && spec.key === 'SUPER_ADMIN') {
          matchedRecord = activeAdmins.find((a) => a.email === 'admin@gmail.com');
        }
      }

      if (matchedRecord && matchedRecord.isActive && matchedRecord.passwordHash) {
        return {
          roleKey: spec.key,
          roleName: spec.roleName,
          description: spec.description,
          icon: spec.icon,
          defaultTab: spec.defaultTab,
          isAvailable: true,
          email: matchedRecord.email,
          accountName: matchedRecord.name,
          defaultDevPasswordAvailable: true,
        };
      }

      return {
        roleKey: spec.key,
        roleName: spec.roleName,
        description: spec.description,
        icon: spec.icon,
        defaultTab: spec.defaultTab,
        isAvailable: false,
        email: null,
        accountName: null,
        defaultDevPasswordAvailable: false,
      };
    });

    devAccountsCache = { data: mapped, expiresAt: Date.now() + 30_000 };
    return mapped;
  }
}
