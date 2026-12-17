/**
 * Fast2SMS sender: the request each route sends, how replies are read, and that logs never hold
 * the code or the full phone number. No network: a fake HTTP client records the calls.
 */
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://x:x@127.0.0.1:1/x';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-fast2sms-test-only';

import { checker } from './helpers/fakeDb.js';

const { assert, done } = checker('Fast2SMS sender');

type Call = { method: 'get' | 'post'; url: string; body?: any; config?: any };

function fakeHttp(reply: (call: Call) => any) {
  const calls: Call[] = [];
  const respond = async (call: Call) => {
    calls.push(call);
    const out = reply(call);
    if (out instanceof Error) throw out;
    return { data: out };
  };
  return {
    calls,
    http: {
      get: (url: string, config?: any) => respond({ method: 'get', url, config }),
      post: (url: string, body?: any, config?: any) => respond({ method: 'post', url, body, config }),
    } as any,
  };
}

/** Everything the logger printed while `run` ran. */
async function captureLogs(run: () => Promise<void>): Promise<string> {
  const { logger } = await import('../src/config/logger.js');
  const seen: string[] = [];
  const original = { info: logger.info, error: logger.error, warn: logger.warn };
  const keep = (...args: any[]) => { seen.push(JSON.stringify(args)); };
  Object.assign(logger, { info: keep, error: keep, warn: keep });
  try {
    await run();
  } finally {
    Object.assign(logger, original);
  }
  return seen.join('\n');
}

async function main() {
  const { Fast2SmsOtpSender, fast2SmsRoute } = await import('../src/services/sms.service.js');
  const ok = { return: true, status_code: 200, request_id: 'req-1', message: 'OTP sent successfully' };

  // Route choice follows the settings present.
  assert(fast2SmsRoute({ apiKey: 'k', otpTemplateId: 'T1', dltSenderId: 'S', dltMessageId: 'M' }) === 'otp_api', 'template ID → OTP Message API');
  assert(fast2SmsRoute({ apiKey: 'k', dltSenderId: 'KMITHR', dltMessageId: '171' }) === 'dlt', 'sender + message ID → DLT route');
  assert(fast2SmsRoute({ apiKey: 'k', dltSenderId: 'KMITHR' }) === 'otp_route', 'half a DLT setup → older otp route');
  assert(fast2SmsRoute({ apiKey: 'k' }) === 'otp_route', 'nothing set → older otp route');

  // OTP Message API: JSON POST to /dev/otp/send with our own code.
  {
    const f = fakeHttp(() => ok);
    const sender = new Fast2SmsOtpSender({ apiKey: 'KEY', otpTemplateId: 'TPL9' }, f.http);
    let res: any;
    const logs = await captureLogs(async () => { res = await sender.sendOtp('9876543210', '482913', { validMinutes: 5 }); });
    const c = f.calls[0];
    assert(res.success && res.requestId === 'req-1', 'otp_api: success read from "return": true', res);
    assert(c.method === 'post' && c.url === 'https://www.fast2sms.com/dev/otp/send', 'otp_api: POST /dev/otp/send', c);
    assert(c.body.mobile === '9876543210' && c.body.otp_id === 'TPL9' && c.body.otp === '482913'
      && c.body.otp_length === 6 && c.body.otp_expiry === 5, 'otp_api: body has mobile, otp_id, our code, length and expiry', c.body);
    assert(c.config.headers.authorization === 'KEY' && c.config.headers['Content-Type'] === 'application/json', 'otp_api: key in the authorization header, JSON body');
    assert(!logs.includes('482913') && !logs.includes('9876543210') && logs.includes('***3210'), 'otp_api: logs hold neither the code nor the full number', logs);
  }

  // DLT route: GET bulkV2 with the approved sender and message, values filled in.
  {
    const f = fakeHttp(() => ok);
    const sender = new Fast2SmsOtpSender({ apiKey: 'KEY', dltSenderId: 'KMITHR', dltMessageId: '171', dltVariables: '{code}|{minutes}' }, f.http);
    const res = await sender.sendOtp('9876543210', '482913', { validMinutes: 5 });
    const c = f.calls[0];
    assert(res.success, 'dlt: success');
    assert(c.method === 'get' && c.url === 'https://www.fast2sms.com/dev/bulkV2', 'dlt: GET bulkV2', c);
    assert(c.config.params.route === 'dlt' && c.config.params.sender_id === 'KMITHR' && c.config.params.message === '171'
      && c.config.params.variables_values === '482913|5' && c.config.params.numbers === '9876543210', 'dlt: approved IDs and filled values', c.config.params);
    assert(c.config.headers.authorization === 'KEY' && !('authorization' in c.config.params), 'dlt: key in the header, not the URL');
  }
  {
    const f = fakeHttp(() => ok);
    await new Fast2SmsOtpSender({ apiKey: 'KEY', dltSenderId: 'KMITHR', dltMessageId: '171' }, f.http).sendOtp('9876543210', '111222');
    assert(f.calls[0].config.params.variables_values === '111222', 'dlt: values default to just the code');
  }

  // Older otp route: unchanged request.
  {
    const f = fakeHttp(() => ({ return: true, request_id: 'r2', message: ['SMS sent successfully.'] }));
    const res = await new Fast2SmsOtpSender({ apiKey: 'KEY' }, f.http).sendOtp('9876543210', '482913');
    const c = f.calls[0];
    assert(res.success && c.method === 'post' && c.url === 'https://www.fast2sms.com/dev/bulkV2'
      && c.body.route === 'otp' && c.body.variables_values === '482913' && c.body.numbers === '9876543210', 'otp_route: POST bulkV2 route=otp', c);
  }

  // Refusals: Fast2SMS answers 400 with a reason; the farmer-facing error stays generic upstream.
  {
    const refusal = Object.assign(new Error('Request failed with status code 400'), {
      response: { status: 400, data: { return: false, status_code: 996, message: 'Before using OTP Message API, complete website verification.' } },
    });
    const f = fakeHttp(() => refusal);
    let res: any;
    const logs = await captureLogs(async () => { res = await new Fast2SmsOtpSender({ apiKey: 'KEY', otpTemplateId: 'T' }, f.http).sendOtp('9876543210', '482913'); });
    assert(!res.success && /website verification/.test(res.message), 'refusal: reason kept for the server log', res);
    assert(logs.includes('996') && logs.includes('otp_api') && !logs.includes('482913') && !logs.includes('9876543210'), 'refusal: Fast2SMS code and route logged, code and number not', logs);
  }
  {
    const f = fakeHttp(() => ({ return: false, status_code: 416, message: "You don't have sufficient wallet balance" }));
    const res = await new Fast2SmsOtpSender({ apiKey: 'KEY', otpTemplateId: 'T' }, f.http).sendOtp('9876543210', '482913');
    assert(!res.success && /wallet/.test(res.message), 'a 200 with "return": false is a failure');
  }
  {
    const f = fakeHttp(() => ok);
    const res = await new Fast2SmsOtpSender({ apiKey: '', otpTemplateId: 'T' }, f.http).sendOtp('9876543210', '482913');
    assert(!res.success && f.calls.length === 0, 'no API key: nothing is sent');
  }

  done();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
