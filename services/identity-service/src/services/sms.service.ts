import axios from 'axios';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface SmsResult {
  success: boolean;
  message: string;
  requestId?: string;
}

/** Sends a one-time login code by SMS. Swap the provider with SMS_PROVIDER. */
export interface OtpSender {
  readonly name: string;
  sendOtp(phone10: string, code: string): Promise<SmsResult>;
}

/** Fast2SMS "otp" route: Fast2SMS's own approved OTP message, sent to Indian mobile numbers. */
export class Fast2SmsOtpSender implements OtpSender {
  readonly name = 'fast2sms';
  static readonly URL = 'https://www.fast2sms.com/dev/bulkV2';

  constructor(private readonly apiKey: string) {}

  async sendOtp(phone10: string, code: string): Promise<SmsResult> {
    if (!this.apiKey) {
      logger.error('SMS_API_KEY not configured — cannot send OTP');
      return { success: false, message: 'SMS service not configured' };
    }
    try {
      const response = await axios.post(
        Fast2SmsOtpSender.URL,
        { route: 'otp', variables_values: code, numbers: phone10, flash: 0 },
        { headers: { authorization: this.apiKey, 'Content-Type': 'application/json' }, timeout: 10000 }
      );
      if (response.data?.return === true || response.data?.status_code === 200) {
        logger.info({ phone: `***${phone10.slice(-4)}` }, 'OTP SMS sent');
        return { success: true, message: 'OTP sent', requestId: response.data?.request_id };
      }
      logger.error({ response: response.data, phone: `***${phone10.slice(-4)}` }, 'Fast2SMS returned failure');
      return { success: false, message: response.data?.message || 'SMS delivery failed' };
    } catch (error: any) {
      // Fast2SMS explains rejections (wallet, route not enabled, invalid number) in the body.
      const reason = error?.response?.data?.message || error.message;
      logger.error({ err: reason, status: error?.response?.status, phone: `***${phone10.slice(-4)}` }, 'Fast2SMS API call failed');
      return { success: false, message: `SMS API error: ${reason}` };
    }
  }
}

/** Local development only: prints the code in the server console. */
export class ConsoleOtpSender implements OtpSender {
  readonly name = 'console';

  async sendOtp(phone10: string, code: string): Promise<SmsResult> {
    console.log(`\n📱 [KISSAN MITHAR] OTP for +91 ${phone10}: ${code} (valid 5 minutes)\n`);
    return { success: true, message: 'OTP printed to the console' };
  }
}

/** Used in production when no real provider is configured: every send fails loudly. */
class UnavailableOtpSender implements OtpSender {
  readonly name = 'unavailable';

  constructor(private readonly provider: string) {}

  async sendOtp(): Promise<SmsResult> {
    logger.error({ provider: this.provider }, 'No SMS provider configured for production — OTP not sent');
    return { success: false, message: 'SMS provider not configured' };
  }
}

let testOverride: OtpSender | null = null;

/** Tests only: replace the SMS provider (pass null to restore). */
export function setOtpSenderForTests(sender: OtpSender | null): void {
  testOverride = sender;
}

/** The configured SMS provider. Production never falls back to the console. */
export function getOtpSender(): OtpSender {
  if (testOverride) return testOverride;
  const provider = (env.SMS_PROVIDER || '').trim().toUpperCase();
  if (provider === 'FAST2SMS') return new Fast2SmsOtpSender(env.SMS_API_KEY);
  if (env.NODE_ENV === 'production') return new UnavailableOtpSender(provider || 'none');
  return new ConsoleOtpSender();
}
