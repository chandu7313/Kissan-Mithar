import { z } from 'zod';

/**
 * What a farmer's message is about, as one typed value. Chosen by the understanding step
 * (understand.ts) and checked here before anything uses it.
 */
export const INTENTS = [
  'CROP_PLANNING',
  'CROP_ADVISORY',
  'SOIL_ANALYSIS',
  'FERTILIZER_GUIDANCE',
  'DISEASE_DIAGNOSIS',
  'PEST_IDENTIFICATION',
  'SPRAY_GUIDANCE',
  'WEATHER_INFORMATION',
  'LABOUR_DISCOVERY',
  'LABOUR_REQUEST',
  'MACHINERY_DISCOVERY',
  'MACHINERY_REQUEST',
  'EXPERT_CONSULTATION',
  'FIELD_VISIT_REQUEST',
  'MANDI_PRICE',
  'CROP_PROCUREMENT',
  'AGRI_BAZAAR',
  'GENERAL_AGRICULTURE',
  'UNKNOWN',
] as const;
export type Intent = (typeof INTENTS)[number];

/** One line per intent, for the understanding prompt. */
export const INTENT_MEANINGS: Record<Intent, string> = {
  CROP_PLANNING: 'which crop or variety to grow, sowing plans',
  CROP_ADVISORY: 'care of a standing crop (growth, water, yield) not covered below',
  SOIL_ANALYSIS: 'soil test, soil type, soil health',
  FERTILIZER_GUIDANCE: 'which fertilizer or manure, when, how much',
  DISEASE_DIAGNOSIS: 'disease signs: spots, rot, wilting, yellowing, leaf curl',
  PEST_IDENTIFICATION: 'insects, worms or other pests',
  SPRAY_GUIDANCE: 'when or how to spray, mixing, sprayers',
  WEATHER_INFORMATION: 'rain, temperature, weather',
  LABOUR_DISCOVERY: 'finding farm workers or labour teams',
  LABOUR_REQUEST: 'asking to arrange farm workers for a task and date',
  MACHINERY_DISCOVERY: 'finding a tractor, harvester, drone or other machine to hire',
  MACHINERY_REQUEST: 'asking to arrange a machine for a task and date',
  EXPERT_CONSULTATION: 'talking to an agriculture expert or officer',
  FIELD_VISIT_REQUEST: 'asking an expert to come and see the field',
  MANDI_PRICE: 'market (mandi) prices',
  CROP_PROCUREMENT: 'the farmer wants to sell their produce',
  AGRI_BAZAAR: 'buying seeds, fertilizer, pesticides or tools',
  GENERAL_AGRICULTURE: 'other farming talk, greetings, thanks, short answers like yes or tomorrow',
  UNKNOWN: 'not about farming, or cannot tell',
};

export const STAGES = [
  'land_preparation',
  'nursery',
  'sowing',
  'vegetative',
  'flowering',
  'fruiting',
  'maturity',
  'harvested',
] as const;
export const SEASONS = ['kharif', 'rabi', 'summer'] as const;

/** What models write when they mean "not given"; such a value is dropped, never kept as a name. */
const PLACEHOLDER = /^(null|none|nil|undefined|unknown|not given|not specified|n\/?a|-)$/i;

/** A short name or word: letters, marks, digits, spaces and a few separators. No markup or long text. */
export const word = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[\p{L}\p{M}\p{N} .,'()/-]+$/u)
    .refine((s) => !PLACEHOLDER.test(s));

/** Optional field that is dropped (not the whole result) when the model gets it wrong. */
const opt = <T extends z.ZodTypeAny>(schema: T) => schema.optional().catch(undefined);

export const SlotsSchema = z.object({
  workType: opt(word(40)),
  /** YYYY-MM-DD, as worked out from "tomorrow", "next Monday" and so on. */
  date: opt(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  teamSize: opt(z.number().int().positive().max(500)),
  machineType: opt(word(40)),
  acres: opt(z.number().positive().max(10000)),
  commodity: opt(word(40)),
  quantity: opt(z.number().positive().max(1_000_000)),
  unit: opt(word(20)),
  quality: opt(word(40)),
  market: opt(word(60)),
  speciality: opt(word(60)),
  problem: opt(word(160)),
});
export type Slots = z.infer<typeof SlotsSchema>;
export const SLOT_NAMES = Object.keys(SlotsSchema.shape) as Array<keyof Slots>;

export const TurnUnderstandingSchema = z.object({
  intent: z.enum(INTENTS).catch('UNKNOWN'),
  crop: opt(word(40)),
  stage: opt(z.enum(STAGES)),
  season: opt(z.enum(SEASONS)),
  village: opt(word(60)),
  district: opt(word(60)),
  slots: SlotsSchema.catch({}).default({}),
  missing: z.array(z.enum(SLOT_NAMES as [string, ...string[]])).max(6).catch([]).default([]),
  confidence: z.number().min(0).max(1).catch(0),
});
export type TurnUnderstanding = z.infer<typeof TurnUnderstandingSchema>;

/** The same shape as JSON schema, for Gemini's structured output. */
export const TURN_UNDERSTANDING_JSON_SCHEMA = {
  type: 'object',
  properties: {
    intent: { type: 'string', enum: [...INTENTS] },
    crop: { type: 'string', description: 'crop being talked about now, in English, e.g. Cotton, Paddy, Chilli' },
    stage: { type: 'string', enum: [...STAGES] },
    season: { type: 'string', enum: [...SEASONS] },
    village: { type: 'string' },
    district: { type: 'string' },
    slots: {
      type: 'object',
      properties: {
        workType: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        teamSize: { type: 'integer' },
        machineType: { type: 'string' },
        acres: { type: 'number' },
        commodity: { type: 'string' },
        quantity: { type: 'number' },
        unit: { type: 'string' },
        quality: { type: 'string' },
        market: { type: 'string' },
        speciality: { type: 'string' },
        problem: { type: 'string', description: 'a few words, in English' },
      },
    },
    missing: { type: 'array', items: { type: 'string', enum: [...SLOT_NAMES] } },
    confidence: { type: 'number' },
  },
  required: ['intent', 'confidence'],
};

/** Intents whose details carry over to the next turn (a request being filled in). */
const FAMILY: Partial<Record<Intent, string>> = {
  LABOUR_DISCOVERY: 'labour',
  LABOUR_REQUEST: 'labour',
  MACHINERY_DISCOVERY: 'machinery',
  MACHINERY_REQUEST: 'machinery',
  EXPERT_CONSULTATION: 'expert',
  FIELD_VISIT_REQUEST: 'expert',
  CROP_PROCUREMENT: 'sell',
  MANDI_PRICE: 'mandi',
};
export const familyOf = (intent?: Intent): string | undefined => (intent ? FAMILY[intent] ?? intent : undefined);

/** Short replies ("yes", "tomorrow") that continue whatever the farmer was doing. */
export const isFollowUp = (intent: Intent): boolean => intent === 'GENERAL_AGRICULTURE' || intent === 'UNKNOWN';
