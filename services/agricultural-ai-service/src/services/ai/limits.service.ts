import { counterAdd, counterGet } from '../../config/redis.js';
import { logger } from '../../config/logger.js';

/** Voice requests allowed per chat message: one to listen, up to three pieces of the reply, one spare. */
export const SPEECH_PER_MESSAGE = 5;

/**
 * LLM spend protection. Every chat turn can cost money, so /api/ai/chat is guarded by:
 *   1. a per-minute burst limit per caller          (stops scripts hammering the key)
 *   2. a daily message cap per caller               (stops one account running up a bill)
 *   3. a daily token cap per signed-in farmer       (real usage reported by the LLM)
 *   4. a daily message cap shared by ALL guests     (guest identity is easy to fake)
 *   5. a daily token cap shared by EVERYONE         (hard ceiling on total spend)
 * Counters live in Redis when configured (shared across Lambda copies) and fall back to process memory.
 * Limits are read on every request so they can be tuned with environment variables.
 */

export interface LlmLimits {
  ratePerMinFarmer: number;
  ratePerMinGuest: number;
  dailyMessagesFarmer: number;
  dailyMessagesGuest: number;
  dailyTokensFarmer: number;
  globalDailyGuestMessages: number;
  globalDailyTokens: number;
}

const int = (key: string, fallback: number): number => {
  const n = Number.parseInt(process.env[key] || '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export const readLimits = (): LlmLimits => ({
  ratePerMinFarmer: int('AI_RATE_PER_MIN_FARMER', 10),
  ratePerMinGuest: int('AI_RATE_PER_MIN_GUEST', 4),
  dailyMessagesFarmer: int('AI_DAILY_MESSAGES_FARMER', 100),
  dailyMessagesGuest: int('AI_DAILY_MESSAGES_GUEST', 15),
  dailyTokensFarmer: int('AI_DAILY_TOKENS_FARMER', 150_000),
  globalDailyGuestMessages: int('AI_GLOBAL_DAILY_GUEST_MESSAGES', 300),
  globalDailyTokens: int('AI_GLOBAL_DAILY_TOKENS', 1_500_000),
});

export type LimitReason =
  | 'RATE'
  | 'DAILY_MESSAGES'
  | 'DAILY_TOKENS'
  | 'GUEST_BUDGET'
  | 'GLOBAL_BUDGET';

export type LimitDecision = { ok: true } | { ok: false; reason: LimitReason; retryAfterSeconds: number };

const IST_OFFSET_MS = 5.5 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

/** The budget day is the Indian calendar day, so it resets at midnight IST. */
export const dayKey = (now = Date.now()): string => new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);

export const secondsUntilNextDay = (now = Date.now()): number => {
  const local = now + IST_OFFSET_MS;
  return Math.max(1, Math.ceil((DAY_MS - (local % DAY_MS)) / 1000));
};

const DAY_TTL = 26 * 3600;

export const LlmBudget = {
  /**
   * Counts this attempt and decides whether it may reach the LLM.
   * `caller` is the farmer id for signed-in farmers, or a guest identifier (client IP).
   */
  async check(caller: { farmerId: string | null; guestId: string }): Promise<LimitDecision> {
    const limits = readLimits();
    const day = dayKey();
    const isFarmer = Boolean(caller.farmerId);
    const who = isFarmer ? `f:${caller.farmerId}` : `g:${caller.guestId}`;

    // 1. Burst (fixed one-minute window). Counted even when it ends up blocked.
    const minute = Math.floor(Date.now() / 60000);
    const burst = await counterAdd(`ai:rate:${who}:${minute}`, 1, 90);
    if (burst > (isFarmer ? limits.ratePerMinFarmer : limits.ratePerMinGuest)) {
      return { ok: false, reason: 'RATE', retryAfterSeconds: 60 - (Math.floor(Date.now() / 1000) % 60) };
    }

    const tomorrow = secondsUntilNextDay();

    // 2. Daily messages per caller.
    const msgs = await counterAdd(`ai:msgs:${day}:${who}`, 1, DAY_TTL);
    if (msgs > (isFarmer ? limits.dailyMessagesFarmer : limits.dailyMessagesGuest)) {
      return { ok: false, reason: 'DAILY_MESSAGES', retryAfterSeconds: tomorrow };
    }

    // 3. Global hard ceiling on tokens (checked before the guest/farmer specifics so it always wins).
    const globalTokens = await counterGet(`ai:tokens:${day}:global`);
    if (globalTokens >= limits.globalDailyTokens) {
      logger.warn({ globalTokens, cap: limits.globalDailyTokens }, '[LLM budget] global daily token cap reached');
      return { ok: false, reason: 'GLOBAL_BUDGET', retryAfterSeconds: tomorrow };
    }

    if (isFarmer) {
      // 4a. Daily tokens for this farmer.
      const used = await counterGet(`ai:tokens:${day}:${who}`);
      if (used >= limits.dailyTokensFarmer) {
        return { ok: false, reason: 'DAILY_TOKENS', retryAfterSeconds: tomorrow };
      }
    } else {
      // 4b. All guests together (guest ids can be spoofed, so this is the real guest cap).
      const guests = await counterAdd(`ai:msgs:${day}:guests`, 1, DAY_TTL);
      if (guests > limits.globalDailyGuestMessages) {
        logger.warn({ guests, cap: limits.globalDailyGuestMessages }, '[LLM budget] guest daily message cap reached');
        return { ok: false, reason: 'GUEST_BUDGET', retryAfterSeconds: tomorrow };
      }
    }

    return { ok: true };
  },

  /**
   * Voice requests (speech to text, text to speech). Separate, more generous counters than chat:
   * one chat turn can bring one listening request and up to three voiced pieces of the reply (the app
   * voices it sentence by sentence; the same text in total). Still under the global daily token ceiling.
   */
  async checkSpeech(caller: { farmerId: string | null; guestId: string }): Promise<LimitDecision> {
    const limits = readLimits();
    const isFarmer = Boolean(caller.farmerId);
    const who = isFarmer ? `f:${caller.farmerId}` : `g:${caller.guestId}`;
    const minute = Math.floor(Date.now() / 60000);
    const burst = await counterAdd(`ai:speech:${who}:${minute}`, 1, 90);
    if (burst > SPEECH_PER_MESSAGE * (isFarmer ? limits.ratePerMinFarmer : limits.ratePerMinGuest)) {
      return { ok: false, reason: 'RATE', retryAfterSeconds: 60 - (Math.floor(Date.now() / 1000) % 60) };
    }
    const tomorrow = secondsUntilNextDay();
    const day = dayKey();
    const daily = await counterAdd(`ai:speech:${day}:${who}`, 1, DAY_TTL);
    if (daily > SPEECH_PER_MESSAGE * (isFarmer ? limits.dailyMessagesFarmer : limits.dailyMessagesGuest)) {
      return { ok: false, reason: 'DAILY_MESSAGES', retryAfterSeconds: tomorrow };
    }
    if ((await counterGet(`ai:tokens:${day}:global`)) >= limits.globalDailyTokens) {
      return { ok: false, reason: 'GLOBAL_BUDGET', retryAfterSeconds: tomorrow };
    }
    return { ok: true };
  },

  /** Adds the tokens a finished LLM call actually used. Never throws. */
  async recordTokens(farmerId: string | null, tokens: number): Promise<void> {
    if (!Number.isFinite(tokens) || tokens <= 0) return;
    try {
      const day = dayKey();
      await counterAdd(`ai:tokens:${day}:global`, tokens, DAY_TTL);
      if (farmerId && farmerId !== 'guest') await counterAdd(`ai:tokens:${day}:f:${farmerId}`, tokens, DAY_TTL);
    } catch (err) {
      logger.warn({ err }, '[LLM budget] could not record token usage');
    }
  },
};

const MESSAGES: Record<'en' | 'te' | 'kn' | 'hi', Record<'RATE' | 'DAILY', string>> = {
  kn: {
    RATE: 'ನೀವು ತುಂಬಾ ಬೇಗ ಸಂದೇಶಗಳನ್ನು ಕಳುಹಿಸುತ್ತಿದ್ದೀರಿ. ದಯವಿಟ್ಟು ಒಂದು ನಿಮಿಷ ಕಾಯ್ದು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    DAILY: 'ಇಂದಿನ AI ಸಹಾಯಕರ ಮಿತಿ ಮುಗಿದಿದೆ. ದಯವಿಟ್ಟು ನಾಳೆ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ. ತುರ್ತು ಬೆಳೆ ಸಮಸ್ಯೆಗಳಿಗೆ ನಿಮ್ಮ ಹತ್ತಿರದ ಕೃಷಿ ವಿಸ್ತರಣಾ ಅಧಿಕಾರಿ (AEO) ಅಥವಾ KVK ಅನ್ನು ಸಂಪರ್ಕಿಸಿ.',
  },
  en: {
    RATE: 'You are sending messages too quickly. Please wait a minute and try again.',
    DAILY: 'You have reached today\'s limit for the AI assistant. Please try again tomorrow, or contact your nearest Agricultural Extension Officer (AEO) or KVK for urgent crop problems.',
  },
  te: {
    RATE: 'మీరు చాలా వేగంగా సందేశాలు పంపుతున్నారు. దయచేసి ఒక నిమిషం ఆగి మళ్లీ ప్రయత్నించండి.',
    DAILY: 'ఈ రోజుకు AI సహాయకుడి పరిమితి చేరుకున్నారు. దయచేసి రేపు మళ్లీ ప్రయత్నించండి. అత్యవసర పంట సమస్యలకు మీ సమీప వ్యవసాయ విస్తరణ అధికారి (AEO) లేదా KVK ను సంప్రదించండి.',
  },
  hi: {
    RATE: 'आप बहुत तेज़ी से संदेश भेज रहे हैं। कृपया एक मिनट रुककर फिर कोशिश करें।',
    DAILY: 'आज के लिए AI सहायक की सीमा पूरी हो गई है। कृपया कल फिर कोशिश करें। फसल की ज़रूरी समस्या के लिए अपने नज़दीकी कृषि विस्तार अधिकारी (AEO) या KVK से संपर्क करें।',
  },
};

export const limitMessage = (reason: LimitReason, lang: string): string => {
  const l = (lang === 'te' || lang === 'kn' || lang === 'hi' ? lang : 'en') as 'en' | 'te' | 'kn' | 'hi';
  return MESSAGES[l][reason === 'RATE' ? 'RATE' : 'DAILY'];
};
