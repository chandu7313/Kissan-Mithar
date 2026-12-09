import { Request, Response, NextFunction } from 'express';
import { callerFarmerId } from './auth.js';
import { LlmBudget, limitMessage } from '../services/ai/limits.service.js';
import { IntentService } from '../services/ai/intent.service.js';
import { logger } from '../config/logger.js';

/** Best-effort guest identity: the first X-Forwarded-For entry (set by the gateway), else the socket IP. */
const guestId = (req: Request): string => {
  const xff = req.headers['x-forwarded-for'];
  const first = (Array.isArray(xff) ? xff[0] : xff)?.split(',')[0]?.trim();
  return first || req.ip || 'unknown';
};

/**
 * Guards POST /chat. A limited request gets a normal 200 chat reply (with `limited: true`) rather than an
 * HTTP error, because the mobile app silently swaps in offline mock answers whenever /ai/chat fails.
 * No session is read, no message is saved and the LLM is never called for a limited request.
 */
export const llmLimiter = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const farmerId = callerFarmerId(req);
    const decision = await LlmBudget.check({ farmerId, guestId: guestId(req) });
    if (decision.ok) return next();

    const text = typeof req.body?.message === 'string' ? req.body.message : '';
    const lang = IntentService.resolveReplyLanguage(text, req.body?.languageCode).code;
    logger.info({ reason: decision.reason, signedIn: Boolean(farmerId) }, '[LLM budget] request limited');

    res.setHeader('Retry-After', String(decision.retryAfterSeconds));
    res.status(200).json({
      success: true,
      data: {
        sessionId: typeof req.body?.sessionId === 'string' ? req.body.sessionId : '',
        messageId: '',
        reply: limitMessage(decision.reason, lang),
        languageCode: lang,
        detectedIntent: 'RATE_LIMITED',
        uiCards: [],
        toolCallsExecuted: [],
        actions: [],
        limited: true,
        limitReason: decision.reason,
        retryAfterSeconds: decision.retryAfterSeconds,
      },
    });
  } catch (err) {
    // A failure in the limiter itself must not take the assistant down.
    logger.warn({ err }, '[LLM budget] limiter error, allowing request');
    next();
  }
};

/**
 * Guards the voice endpoints (/transcribe, /speak). A limited request gets HTTP 429; the app then
 * falls back to typing or to the phone's own voice.
 */
export const speechLimiter = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const decision = await LlmBudget.checkSpeech({ farmerId: callerFarmerId(req), guestId: guestId(req) });
    if (decision.ok) return next();
    const lang = IntentService.resolveReplyLanguage(typeof req.body?.text === 'string' ? req.body.text : '', req.body?.languageCode).code;
    res.setHeader('Retry-After', String(decision.retryAfterSeconds));
    res.status(429).json({
      success: false,
      message: limitMessage(decision.reason, lang),
      limitReason: decision.reason,
      retryAfterSeconds: decision.retryAfterSeconds,
    });
  } catch (err) {
    logger.warn({ err }, '[LLM budget] speech limiter error, allowing request');
    next();
  }
};
