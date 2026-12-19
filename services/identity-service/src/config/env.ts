import dotenv from 'dotenv';

dotenv.config();

const isProduction = process.env.NODE_ENV === 'production';

function requireEnv(name: string, devFallback?: string): string {
  const value = process.env[name];
  if (value) return value;
  if (!isProduction && devFallback !== undefined) return devFallback;
  throw new Error(`CRITICAL: Missing required environment variable ${name}`);
}

export const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: parseInt(process.env.PORT || '4015', 10),
  API_PREFIX: process.env.API_PREFIX || '/api',
  CORS_ORIGINS: process.env.CORS_ORIGINS || '*',
  DATABASE_URL: requireEnv(
    'DATABASE_URL',
    'postgresql://postgres:postgres@localhost:5432/kissan_mithar?schema=public'
  ),
  JWT_SECRET: requireEnv('JWT_SECRET', 'kissan_mithar_jwt_super_secret_key_2026_dev'),
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '30d',
  /** Staff (ADMIN / EXPERT) session lifetime. Role & active status are re-checked by the gateway on every request regardless. */
  STAFF_JWT_EXPIRES_IN: process.env.STAFF_JWT_EXPIRES_IN || '12h',
  INTERNAL_SERVICE_SECRET: requireEnv(
    'INTERNAL_SERVICE_SECRET',
    'kissan_mithar_internal_service_secret_dev_2026'
  ),
  FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID || 'kissan-mithar-app',
  FIREBASE_CLIENT_EMAIL: process.env.FIREBASE_CLIENT_EMAIL || '',
  FIREBASE_PRIVATE_KEY: process.env.FIREBASE_PRIVATE_KEY
    ? process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n')
    : '',
  MOCK_FIREBASE_AUTH: isProduction
    ? false
    : process.env.MOCK_FIREBASE_AUTH === 'true' || !process.env.FIREBASE_PRIVATE_KEY,
  SMS_PROVIDER: process.env.SMS_PROVIDER || 'mock',
  SMS_API_KEY: process.env.SMS_API_KEY || '',
  /** Fast2SMS OTP Message API template ID ("otp_id"). When set, codes go through POST /dev/otp/send. */
  FAST2SMS_OTP_TEMPLATE_ID: (process.env.FAST2SMS_OTP_TEMPLATE_ID || '').trim(),
  /** Fast2SMS DLT route (used when no OTP template ID is set): approved sender ID and message ID. */
  FAST2SMS_DLT_SENDER_ID: (process.env.FAST2SMS_DLT_SENDER_ID || '').trim(),
  FAST2SMS_DLT_MESSAGE_ID: (process.env.FAST2SMS_DLT_MESSAGE_ID || '').trim(),
  /** DLT template values separated by "|"; {code} and {minutes} are filled in. */
  FAST2SMS_DLT_VARIABLES: (process.env.FAST2SMS_DLT_VARIABLES || '{code}').trim(),
  ALLOW_DEMO_LOGIN: process.env.ALLOW_DEMO_LOGIN === 'true',
  /** Key for hashing SMS codes. Optional: without it a key derived from JWT_SECRET is used. */
  OTP_HASH_PEPPER: process.env.OTP_HASH_PEPPER || '',
  /**
   * Phone numbers that log in with a fixed code and get no SMS (Play Store review, demos).
   * Secret. Format: "<10-digit phone>:<6-digit code>,..." (no spaces) or a JSON object of the same.
   */
  AUTH_TEST_NUMBERS: process.env.AUTH_TEST_NUMBERS || '',
  AUTH_FIXED_OTP: process.env.AUTH_FIXED_OTP || '',
  /** Farmer access token lifetime when the app also holds a refresh token. */
  FARMER_ACCESS_TOKEN_TTL: process.env.FARMER_ACCESS_TOKEN_TTL || '1d',
  /** A farmer stays logged in until this many days pass without opening the app (or they log out). */
  FARMER_SESSION_IDLE_DAYS: Math.max(1, parseInt(process.env.FARMER_SESSION_IDLE_DAYS || '365', 10) || 365),
  AGRICULTURAL_AI_SERVICE_URL: (process.env.AGRICULTURAL_AI_SERVICE_URL || '').replace(/\/+$/, ''),
  MEDIA_SERVICE_URL: (process.env.MEDIA_SERVICE_URL || '').replace(/\/+$/, ''),
};
