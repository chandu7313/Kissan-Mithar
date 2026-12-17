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
  sendOtp(phone10: string, code: string, opts?: { validMinutes?: number }): Promise<SmsResult>;
}

/**
 * Which Fast2SMS API carries the code. Each needs something set up in the Fast2SMS account first,
 * so it is chosen by the settings present:
 * - otp_api: the OTP Message API (POST /dev/otp/send) with an OTP template from the panel
 *   (FAST2SMS_OTP_TEMPLATE_ID). Needs website verification in Fast2SMS.
 * - dlt: the DLT SMS route with an approved sender ID and message (FAST2SMS_DLT_SENDER_ID and
 *   FAST2SMS_DLT_MESSAGE_ID; FAST2SMS_DLT_VARIABLES fills the template's values).
 * - otp_route: the older bulkV2 "otp" route, for accounts that still have it.
 */
export type Fast2SmsRoute = 'otp_api' | 'dlt' | 'otp_route';

export interface Fast2SmsConfig {
  apiKey: string;
  otpTemplateId?: string;
  dltSenderId?: string;
  dltMessageId?: string;
  /** DLT template values separated by "|"; {code} and {minutes} are filled in. Default "{code}". */
  dltVariables?: string;
}

type Http = Pick<typeof axios, 'get' | 'post'>;

export function fast2SmsRoute(config: Fast2SmsConfig): Fast2SmsRoute {
  if (config.otpTemplateId) return 'otp_api';
  if (config.dltSenderId && config.dltMessageId) return 'dlt';
  return 'otp_route';
}

/** Fast2SMS, Indian mobile numbers only. Logs never hold the code or the full number. */
export class Fast2SmsOtpSender implements OtpSender {
  readonly name = 'fast2sms';
  static readonly OTP_API_URL = 'https://www.fast2sms.com/dev/otp/send';
  static readonly BULK_URL = 'https://www.fast2sms.com/dev/bulkV2';
  static readonly TIMEOUT_MS = 10000;

  readonly route: Fast2SmsRoute;

  constructor(private readonly config: Fast2SmsConfig, private readonly http: Http = axios) {
    this.route = fast2SmsRoute(config);
  }

  private request(phone10: string, code: string, minutes: number) {
    const timeout = Fast2SmsOtpSender.TIMEOUT_MS;
    const headers = { authorization: this.config.apiKey };
    const json = { headers: { ...headers, 'Content-Type': 'application/json' }, timeout };
    switch (this.route) {
      case 'otp_api':
        return this.http.post(Fast2SmsOtpSender.OTP_API_URL, {
          mobile: phone10,
          otp_id: this.config.otpTemplateId,
          otp: code,
          otp_length: code.length,
          otp_expiry: minutes,
        }, json);
      case 'dlt':
        return this.http.get(Fast2SmsOtpSender.BULK_URL, {
          params: {
            route: 'dlt',
            sender_id: this.config.dltSenderId,
            message: this.config.dltMessageId,
            variables_values: (this.config.dltVariables || '{code}').replace(/\{code\}/g, code).replace(/\{minutes\}/g, String(minutes)),
            numbers: phone10,
            flash: 0,
          },
          headers,
          timeout,
        });
      default:
        return this.http.post(Fast2SmsOtpSender.BULK_URL, { route: 'otp', variables_values: code, numbers: phone10, flash: 0 }, json);
    }
  }

  async sendOtp(phone10: string, code: string, opts: { validMinutes?: number } = {}): Promise<SmsResult> {
    const phone = `***${phone10.slice(-4)}`;
    if (!this.config.apiKey) {
      logger.error({ route: this.route }, 'SMS_API_KEY not configured — cannot send OTP');
      return { success: false, message: 'SMS service not configured' };
    }
    try {
      const { data } = await this.request(phone10, code, Math.max(1, Math.round(opts.validMinutes ?? 5)));
      if (data?.return === true) {
        logger.info({ phone, route: this.route, requestId: data.request_id }, 'OTP SMS sent');
        return { success: true, message: 'OTP sent', requestId: data.request_id };
      }
      logger.error({ phone, route: this.route, fast2smsCode: data?.status_code, reason: data?.message }, 'Fast2SMS refused the OTP SMS');
      return { success: false, message: String(data?.message || 'SMS delivery failed') };
    } catch (error: any) {
      // Fast2SMS explains refusals in the body: website verification, wallet, blocked route, DND, bad number.
      const data = error?.response?.data;
      const reason = data?.message || error?.message;
      logger.error({ phone, route: this.route, status: error?.response?.status, fast2smsCode: data?.status_code, reason }, 'Fast2SMS API call failed');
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
  if (provider === 'FAST2SMS') {
    return new Fast2SmsOtpSender({
      apiKey: env.SMS_API_KEY,
      otpTemplateId: env.FAST2SMS_OTP_TEMPLATE_ID,
      dltSenderId: env.FAST2SMS_DLT_SENDER_ID,
      dltMessageId: env.FAST2SMS_DLT_MESSAGE_ID,
      dltVariables: env.FAST2SMS_DLT_VARIABLES,
    });
  }
  if (env.NODE_ENV === 'production') return new UnavailableOtpSender(provider || 'none');
  return new ConsoleOtpSender();
}
