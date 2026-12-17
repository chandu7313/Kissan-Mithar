import { AgentTool } from '../types.js';
import { Intent } from './intents.js';
import { Understood } from './understand.js';

/** Offered whatever the topic: an expert call, and opening a part of the app. */
const ALWAYS = ['book_expert_call', 'open_app_section'];

/** The tools the reply model needs for each kind of message. Fewer tools, fewer tokens per turn. */
const TOOLS_FOR: Record<Intent, string[]> = {
  CROP_PLANNING: ['ml_recommend_crop', 'ml_predict_yield', 'get_weather_forecast'],
  CROP_ADVISORY: ['rag_query_agricultural_corpus', 'ml_recommend_irrigation', 'ml_predict_yield', 'get_weather_forecast'],
  SOIL_ANALYSIS: ['ml_analyze_soil', 'ml_recommend_fertilizer', 'request_fertilizer_plan'],
  FERTILIZER_GUIDANCE: ['ml_recommend_fertilizer', 'request_fertilizer_plan', 'rag_query_agricultural_corpus', 'search_products'],
  DISEASE_DIAGNOSIS: ['request_disease_help', 'rag_query_agricultural_corpus'],
  PEST_IDENTIFICATION: ['request_disease_help', 'rag_query_agricultural_corpus'],
  SPRAY_GUIDANCE: ['get_weather_forecast', 'rag_query_agricultural_corpus', 'search_products'],
  WEATHER_INFORMATION: ['get_weather_forecast'],
  LABOUR_DISCOVERY: ['book_labour'],
  LABOUR_REQUEST: ['book_labour'],
  MACHINERY_DISCOVERY: ['book_machinery'],
  MACHINERY_REQUEST: ['book_machinery'],
  EXPERT_CONSULTATION: [],
  FIELD_VISIT_REQUEST: [],
  MANDI_PRICE: ['get_mandi_prices'],
  CROP_PROCUREMENT: ['sell_crop', 'get_mandi_prices'],
  AGRI_BAZAAR: ['search_products', 'sell_crop'],
  GENERAL_AGRICULTURE: ['rag_query_agricultural_corpus', 'get_weather_forecast'],
  UNKNOWN: [],
};

/** Below this the typed step is not sure enough to narrow anything. */
export const NARROW_MIN_CONFIDENCE = 0.6;

/**
 * Tools the reply model is offered this turn. Every tool when the typed step did not answer or
 * was unsure, so a wrong guess never takes a tool away from the farmer. A short follow-up
 * ("yes", "tomorrow") keeps the tools of the request in progress.
 */
export function toolsForTurn(all: AgentTool[], u: Understood, lastIntent?: Intent): AgentTool[] {
  const { intent, confidence } = u.understanding;
  if (u.source !== 'model' || confidence < NARROW_MIN_CONFIDENCE) return all;
  const names = new Set([...ALWAYS, ...TOOLS_FOR[intent]]);
  if ((intent === 'GENERAL_AGRICULTURE' || intent === 'UNKNOWN') && lastIntent) {
    for (const n of TOOLS_FOR[lastIntent]) names.add(n);
  }
  return all.filter((t) => names.has(t.name));
}
