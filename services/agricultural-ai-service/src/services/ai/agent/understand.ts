import { env } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';
import { GeminiProvider } from '../providers/gemini.provider.js';
import { IntentService } from '../intent.service.js';
import { cropsIn } from '../rag.service.js';
import { LLMMessage } from '../types.js';
import {
  Intent, INTENT_MEANINGS, INTENTS, SEASONS, STAGES, TURN_UNDERSTANDING_JSON_SCHEMA,
  TurnUnderstanding, TurnUnderstandingSchema,
} from './intents.js';
import { ConversationState } from './state.js';

export interface Understood {
  understanding: TurnUnderstanding;
  /** 'model': the typed step answered. 'fallback': it did not, and word lists were used. */
  source: 'model' | 'fallback';
  ms: number;
  tokensUsed: number;
}

/** Most the typed step may take; the reply still has most of the turn's 21 s after it. */
export const UNDERSTAND_TIMEOUT_MS = 2500;

const SYSTEM = `You read one message from an Indian farmer to KM 360, a farming assistant, and describe it as JSON.
Messages may be in Telugu, Hindi, Kannada or English, typed or spoken (speech recognition can make mistakes).
Use the conversation state and the recent turns to understand short follow-ups: "now the flowers are coming" continues the same crop.
Fields:
- intent, one of:
${INTENTS.map((i) => `  ${i}: ${INTENT_MEANINGS[i]}`).join('\n')}
- crop: the crop being talked about now, in English (Cotton, Paddy, Chilli, Maize, Groundnut...). Keep the state's crop unless the farmer names another.
- stage: only if the farmer said it, now or earlier (${STAGES.join(', ')}). season: only if said (${SEASONS.join(', ')}; vanakalam/kharif, yasangi/rabi). Never guess a stage or season: "tell me about my cotton" has no stage.
- village, district: only if the farmer names a place.
- Leave out any field that was not said. Never write "null", "unknown" or similar.
- slots: only values the farmer actually said. Never guess. Turn "tomorrow" or "next Monday" into a YYYY-MM-DD date using today's date.
- missing: slots the request still needs that nobody has given (labour: workType, date, teamSize; machinery: machineType, date; selling: commodity, quantity, unit).
- confidence: 0 to 1.`;

const FALLBACK_INTENTS: Record<string, Intent> = {
  DISEASE_DIAGNOSIS: 'DISEASE_DIAGNOSIS',
  FERTILIZER_GUIDE: 'FERTILIZER_GUIDANCE',
  MANDI_PRICE: 'MANDI_PRICE',
  WEATHER_INQUIRY: 'WEATHER_INFORMATION',
  MACHINERY_BOOKING: 'MACHINERY_DISCOVERY',
  LABOUR_BOOKING: 'LABOUR_DISCOVERY',
  COMMERCE_SEARCH: 'AGRI_BAZAAR',
  GENERAL_FARM_INQUIRY: 'GENERAL_AGRICULTURE',
};

/**
 * When the typed step cannot answer: the old word lists, at confidence 0 so nothing is narrowed
 * on the strength of them (every tool stays available to the reply model).
 */
export function fallbackUnderstanding(message: string): TurnUnderstanding {
  const detected = IntentService.classifyIntent(message);
  return TurnUnderstandingSchema.parse({
    intent: FALLBACK_INTENTS[detected.intent] ?? 'UNKNOWN',
    crop: cropsIn(message)[0],
    confidence: 0,
  });
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s);

export class TurnUnderstander {
  constructor(private gemini = new GeminiProvider()) {}

  isAvailable(): boolean {
    return Boolean(env.GEMINI_INTENT_MODEL) && this.gemini.isAvailable();
  }

  /** What [message] is about, checked against the schema. Never throws. */
  async run(input: { message: string; history: LLMMessage[]; state: ConversationState; today: string }): Promise<Understood> {
    const started = Date.now();
    if (!this.isAvailable() || !input.message.trim()) {
      return { understanding: fallbackUnderstanding(input.message), source: 'fallback', ms: 0, tokensUsed: 0 };
    }
    const recent = input.history.slice(-4)
      .map((m) => `${m.role === 'assistant' ? 'KM 360' : 'Farmer'}: ${clip(m.content.replace(/\s+/g, ' '), 200)}`)
      .join('\n');
    const prompt = `Today: ${input.today}\nState: ${JSON.stringify({ ...input.state, updatedAt: undefined })}\n` +
      (recent ? `Recent turns:\n${recent}\n` : '') + `Message: ${input.message}`;
    try {
      const { json, tokensUsed } = await this.gemini.generateJson({
        model: env.GEMINI_INTENT_MODEL,
        system: SYSTEM,
        prompt,
        schema: TURN_UNDERSTANDING_JSON_SCHEMA,
        timeoutMs: UNDERSTAND_TIMEOUT_MS,
      });
      const parsed = TurnUnderstandingSchema.safeParse(json);
      if (!parsed.success) {
        logger.warn({ issues: parsed.error.issues.slice(0, 3).map((i) => i.path.join('.')) }, '[Understand] Answer did not match the schema');
        return { understanding: fallbackUnderstanding(input.message), source: 'fallback', ms: Date.now() - started, tokensUsed };
      }
      return { understanding: parsed.data, source: 'model', ms: Date.now() - started, tokensUsed };
    } catch (err: any) {
      logger.warn({ status: err?.response?.status, code: err?.code, err: err?.response ? undefined : err?.message }, '[Understand] Typed step failed, using word lists');
      return { understanding: fallbackUnderstanding(input.message), source: 'fallback', ms: Date.now() - started, tokensUsed: 0 };
    }
  }
}
