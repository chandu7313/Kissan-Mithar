import { z } from 'zod';
import { familyOf, INTENTS, isFollowUp, SEASONS, SlotsSchema, STAGES, TurnUnderstanding, Slots } from './intents.js';

/**
 * What KM 360 remembers within one conversation, so the farmer is not asked the same thing twice:
 * the crop and stage being talked about, the season, the place, and the details of a request being
 * filled in. Short structured values only, never the farmer's own sentences.
 *
 * Kept in ConversationSession.metadata for a logged-in farmer's own conversation. A guest has no
 * stored conversation: the app sends the state back with the next message and nothing is saved.
 */
const name = z.string().trim().min(1).max(60).regex(/^[\p{L}\p{M}\p{N} .,'()/-]+$/u);
const opt = <T extends z.ZodTypeAny>(schema: T) => schema.optional().catch(undefined);

export const ConversationStateSchema = z.object({
  activeCrop: opt(name),
  stage: opt(z.enum(STAGES)),
  season: opt(z.enum(SEASONS)),
  location: opt(z.object({ village: opt(name), district: opt(name) })),
  lastIntent: opt(z.enum(INTENTS)),
  pendingSlots: opt(SlotsSchema),
  updatedAt: opt(z.string().datetime()),
});
export type ConversationState = z.infer<typeof ConversationStateSchema>;

/** A conversation idle for longer than this starts afresh. */
export const STATE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Largest state a guest's app may send back. */
export const STATE_MAX_CHARS = 2000;

/** A checked state, or an empty one when [raw] is missing, malformed, too large or too old. */
export function readState(raw: unknown, now = Date.now()): ConversationState {
  if (!raw || typeof raw !== 'object') return {};
  try {
    if (JSON.stringify(raw).length > STATE_MAX_CHARS) return {};
  } catch {
    return {};
  }
  const parsed = ConversationStateSchema.safeParse(raw);
  if (!parsed.success) return {};
  const state = parsed.data;
  const at = state.updatedAt ? Date.parse(state.updatedAt) : NaN;
  if (!Number.isFinite(at) || now - at > STATE_TTL_MS) return {};
  return state;
}

const same = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
const defined = (slots: Slots | undefined): Slots =>
  Object.fromEntries(Object.entries(slots || {}).filter(([, v]) => v !== undefined)) as Slots;

/**
 * The state after this turn.
 * - Naming another crop starts that crop afresh (its stage is not the old crop's stage).
 * - Request details carry over while the farmer stays on the same kind of request, or answers
 *   briefly ("yes", "tomorrow"); a new topic drops them.
 */
export function mergeState(prev: ConversationState, u: TurnUnderstanding, now = Date.now()): ConversationState {
  const next: ConversationState = { ...prev };
  if (u.crop && !same(u.crop, prev.activeCrop)) {
    next.activeCrop = u.crop;
    delete next.stage;
  }
  if (u.stage) next.stage = u.stage;
  if (u.season) next.season = u.season;
  // A place the farmer names replaces the old one whole (an old district may not fit a new village).
  if (u.village || u.district) next.location = { village: u.village, district: u.district };

  const slots = defined(u.slots);
  if (isFollowUp(u.intent)) {
    next.pendingSlots = { ...defined(prev.pendingSlots), ...slots };
  } else {
    next.pendingSlots = familyOf(u.intent) === familyOf(prev.lastIntent)
      ? { ...defined(prev.pendingSlots), ...slots }
      : slots;
    next.lastIntent = u.intent;
  }
  if (Object.keys(next.pendingSlots || {}).length === 0) delete next.pendingSlots;
  next.updatedAt = new Date(now).toISOString();
  return next;
}

const SLOT_LABELS: Record<keyof Slots, string> = {
  workType: 'work', date: 'date', teamSize: 'workers', machineType: 'machine', acres: 'acres',
  commodity: 'produce', quantity: 'quantity', unit: 'unit', quality: 'quality', market: 'market',
  speciality: 'expert type', problem: 'problem',
};

/** What the reply model is told about the conversation so far; empty when nothing is known. */
export function stateForPrompt(state: ConversationState): string {
  const known: string[] = [];
  if (state.activeCrop) known.push(`crop: ${state.activeCrop}`);
  if (state.stage) known.push(`stage: ${state.stage.replace('_', ' ')}`);
  if (state.season) known.push(`season: ${state.season}`);
  const place = [state.location?.village, state.location?.district].filter(Boolean).join(', ');
  if (place) known.push(`place: ${place}`);
  const details = Object.entries(defined(state.pendingSlots))
    .map(([k, v]) => `${SLOT_LABELS[k as keyof Slots] ?? k}: ${v}`);
  if (known.length === 0 && details.length === 0) return '';
  return `\nThis conversation so far (the farmer already told you this; do not ask for it again unless they change it):\n` +
    (known.length ? `- ${known.join('; ')}\n` : '') +
    (details.length ? `- details given for the current request: ${details.join('; ')}\n` : '');
}
