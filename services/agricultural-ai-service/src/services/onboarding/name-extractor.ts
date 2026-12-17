import axios from 'axios';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { GROQ_CHAT_URL } from '../ai/providers/groq.provider.js';
import { DEFAULT_GEMINI_MODEL } from '../ai/providers/gemini.provider.js';
import { isNameValue, LANG_TAG, VoiceLang } from '../voice/prompts.js';

/**
 * The farmer's own name from what they said when asked "What is your name?". They often answer
 * in a full sentence ("నా పేరు రాములు గౌడ్", "mera naam Ram Kumar hai"), so a language model picks
 * the name out; the server then checks its answer before the farmer is asked to confirm it.
 */

export type NameStatus = 'OK' | 'NO_SPEECH' | 'NOT_A_NAME' | 'UNCLEAR';

export interface NameResult {
  status: NameStatus;
  /** The name as said, in the script of the language spoken. Only set when status is OK. */
  name: string | null;
  /** The same name in English letters (a transliteration, for staff search), when known. */
  nameLatin: string | null;
  language: string;
  confidence: number;
  /** Always true: a name is saved only after the farmer says it is right. */
  needsConfirmation: true;
  provider: 'groq' | 'gemini' | 'rules' | 'none';
}

/** What a model (or the rules) returns, before the server checks it. */
export interface RawExtraction {
  extracted_name: string | null;
  name_latin?: string | null;
  language?: string | null;
  confidence?: number | null;
  needs_confirmation?: boolean | null;
  reason?: string | null;
}

export interface NameModel {
  readonly name: 'groq' | 'gemini';
  available(): boolean;
  extract(transcript: string, lang: VoiceLang, timeoutMs: number): Promise<RawExtraction>;
}

/** Below this the farmer is asked to say it again instead of being shown a guess. */
export const MIN_CONFIDENCE = 0.5;
export const NAME_BUDGET_MS = 12000;

const LANGUAGE_NAMES: Record<VoiceLang, string> = { en: 'English', te: 'Telugu', hi: 'Hindi', kn: 'Kannada' };

export const NAME_SYSTEM_PROMPT = `You pick out a person's own name from what an Indian farmer said when an app asked "What is your name?".
They may answer in Telugu, Hindi, Kannada or English, often in a full sentence.

Rules:
- Return only the person's own name. Leave out phrases like "my name is", "నా పేరు", "मेरा नाम", "ನನ್ನ ಹೆಸರು", "है", "అండి", greetings and filler words.
- Copy the name exactly as written in the text, in the same script. Do not translate it and do not change its spelling.
- Never add a surname, initial, title or honorific (garu, ji, sir, Mr, Shri) that is not in the text.
- If they also mention a village, town, mandal, district, crop, or a relative ("son of ...", "from ..."), leave that out.
- If no name is said, or it cannot be made out, set extracted_name to null. Never guess.
- name_latin: the same name written in English letters (transliteration, not translation), or null.
- confidence: from 0 to 1, how sure you are that extracted_name is exactly the person's name as said.

Examples:
"My name is Ram Reddy." -> {"extracted_name":"Ram Reddy","name_latin":"Ram Reddy","language":"en-IN","confidence":0.97,"needs_confirmation":true,"reason":"name after 'my name is'"}
"నా పేరు రాములు గౌడ్." -> {"extracted_name":"రాములు గౌడ్","name_latin":"Ramulu Goud","language":"te-IN","confidence":0.95,"needs_confirmation":true,"reason":"name after 'నా పేరు'"}
"मेरा नाम राम कुमार है।" -> {"extracted_name":"राम कुमार","name_latin":"Ram Kumar","language":"hi-IN","confidence":0.95,"needs_confirmation":true,"reason":"name between 'मेरा नाम' and 'है'"}
"ನನ್ನ ಹೆಸರು ರಾಮಪ್ಪ." -> {"extracted_name":"ರಾಮಪ್ಪ","name_latin":"Ramappa","language":"kn-IN","confidence":0.95,"needs_confirmation":true,"reason":"name after 'ನನ್ನ ಹೆಸರು'"}
"నా పేరు శ్రీనివాస్, మాది జడ్చర్ల." -> {"extracted_name":"శ్రీనివాస్","name_latin":"Srinivas","language":"te-IN","confidence":0.9,"needs_confirmation":true,"reason":"జడ్చర్ల is their village, not their name"}
"హలో, వినిపిస్తుందా?" -> {"extracted_name":null,"name_latin":null,"language":"te-IN","confidence":0,"needs_confirmation":true,"reason":"no name said"}

Reply with JSON only, with exactly these keys: extracted_name, name_latin, language (te-IN, hi-IN, kn-IN or en-IN), confidence, needs_confirmation (always true), reason.`;

const userPrompt = (transcript: string, lang: VoiceLang) =>
  `The app is set to ${LANGUAGE_NAMES[lang]} (${LANG_TAG[lang]}).\nWhat the farmer said (speech-to-text, may have mistakes):\n"""${transcript}"""`;

/** The JSON object in a model's reply (also when wrapped in a code fence). */
export function parseExtraction(text: string): RawExtraction {
  const body = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('No JSON object in the reply');
  const parsed = JSON.parse(body.slice(start, end + 1));
  if (typeof parsed !== 'object' || parsed === null || !('extracted_name' in parsed)) throw new Error('Reply has no extracted_name');
  const name = parsed.extracted_name;
  if (name !== null && typeof name !== 'string') throw new Error('extracted_name is not text');
  return parsed as RawExtraction;
}

const errInfo = (error: any) => ({ status: error?.response?.status, code: error?.code, err: error?.response?.data?.error?.message || error?.message });

export const GroqNameModel: NameModel = {
  name: 'groq',
  available: () => Boolean(env.GROQ_API_KEY && env.GROQ_API_KEY.length > 5),
  async extract(transcript, lang, timeoutMs) {
    const body: any = {
      model: env.GROQ_MODEL,
      temperature: 0,
      max_completion_tokens: 800,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: NAME_SYSTEM_PROMPT },
        { role: 'user', content: userPrompt(transcript, lang) },
      ],
    };
    if (/gpt-oss/.test(env.GROQ_MODEL)) body.reasoning_effort = 'low';
    const res = await axios.post(GROQ_CHAT_URL, body, {
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.GROQ_API_KEY}` },
      timeout: timeoutMs,
    });
    return parseExtraction(String(res.data?.choices?.[0]?.message?.content || ''));
  },
};

export const GeminiNameModel: NameModel = {
  name: 'gemini',
  available: () => Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY.length > 5),
  async extract(transcript, lang, timeoutMs) {
    const model = env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
    const res = await axios.post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      systemInstruction: { parts: [{ text: NAME_SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt(transcript, lang) }] }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 400, thinkingConfig: { thinkingLevel: 'low' } },
    }, { headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY }, timeout: timeoutMs });
    const text = (res.data?.candidates?.[0]?.content?.parts || [])
      .filter((p: any) => p.text && !p.thought).map((p: any) => p.text).join('');
    return parseExtraction(text);
  },
};

export const DEFAULT_NAME_MODELS: NameModel[] = [GroqNameModel, GeminiNameModel];

/** Lower case, one space, no punctuation: for comparing a name with what was said. */
const plain = (text: string) =>
  text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

/** Polite words that are never part of the name itself. */
const HONORIFICS = new Set([
  'garu', 'gaaru', 'గారు', 'గారూ', 'andi', 'అండి', 'ji', 'jee', 'जी', 'sahab', 'saab', 'साहब', 'sir', 'सर',
  'avaru', 'ಅವರು', 'mr', 'mrs', 'ms', 'madam',
]);

/** Words of "my name is ..." in each language: never part of a name. */
const NAME_PHRASE_WORDS = new Set([
  'my', 'name', 'is', 'names', 'i', 'am', 'im', 'this', 'hello', 'hi', 'namaste',
  'నా', 'పేరు', 'నాపేరు', 'ఏంటంటే', 'అని', 'అంటారు', 'naa', 'peru', 'na',
  'मेरा', 'नाम', 'है', 'हूँ', 'हूं', 'मैं', 'mera', 'naam', 'hai', 'hoon', 'main',
  'ನನ್ನ', 'ಹೆಸರು', 'ಅಂತ', 'ಆಗಿದೆ', 'ಇದೆ', 'nanna', 'hesaru',
  'నమస్కారం', 'హలో', 'नमस्ते', 'हेलो', 'ನಮಸ್ಕಾರ', 'ಹಲೋ', 'namaskaram', 'namaskara',
]);

const LATIN_SHAPE = /^[A-Za-z][A-Za-z .'-]{0,59}$/;

/**
 * Checks a model's answer against what the farmer actually said. Every word of the name must
 * be in the transcript (so nothing is invented or translated), polite words and "my name is"
 * words are removed, and the result must look like a name.
 */
export function validateName(raw: RawExtraction, transcript: string, lang: VoiceLang, provider: NameResult['provider']): NameResult {
  const language = LANG_TAG[lang];
  const base = { language, needsConfirmation: true as const, provider };
  const heard = plain(transcript);
  if (!heard) return { ...base, status: 'NO_SPEECH', name: null, nameLatin: null, confidence: 0 };

  let confidence = Math.min(1, Math.max(0, Number(raw.confidence ?? 0) || 0));
  const proposed = typeof raw.extracted_name === 'string' ? raw.extracted_name : '';
  const words = proposed.normalize('NFC').replace(/[,;:!?।"“”()[\]{}]/g, ' ').split(/\s+/)
    .map((w) => w.replace(/^[.'-]+|[.'-]+$/g, ''))
    .filter(Boolean);

  const kept: string[] = [];
  let dropped = false;
  for (const word of words) {
    const key = plain(word);
    if (!key || HONORIFICS.has(key) || NAME_PHRASE_WORDS.has(key)) continue;
    // A word the farmer never said (an invented surname, a translation) is not kept.
    if (!heard.includes(key)) {
      dropped = true;
      continue;
    }
    kept.push(word);
  }
  const name = kept.join(' ');
  if (!name) return { ...base, status: proposed ? 'UNCLEAR' : 'NOT_A_NAME', name: null, nameLatin: null, confidence: 0 };
  if (dropped) confidence = Math.min(confidence, 0.6);

  const looksLikeName = isNameValue(name);
  if (!looksLikeName || confidence < MIN_CONFIDENCE) {
    return { ...base, status: 'UNCLEAR', name: null, nameLatin: null, confidence };
  }

  const latinRaw = typeof raw.name_latin === 'string' ? raw.name_latin.trim().replace(/\s+/g, ' ') : '';
  const nameLatin = LATIN_SHAPE.test(name) ? name : LATIN_SHAPE.test(latinRaw) && !dropped ? latinRaw : null;
  return { ...base, status: 'OK', name, nameLatin, confidence };
}

const GREETING = /^(?:hi|hello|namaste|namaskaram|namaskara|నమస్కారం|హలో|नमस्ते|हेलो|ನಮಸ್ಕಾರ|ಹಲೋ)(?:[\s,!.]+|$)/iu;
const LEAD_INS = [
  /^(?:my\s+name\s+is|my\s+name's|my\s+name|name\s+is|i\s+am|i'm|this\s+is)\s+/iu,
  /^నా\s*పేరు(?:\s*ఏంటంటే)?\s*/u,
  /^naa?\s*peru\s+/iu,
  /^मेरा\s+नाम\s*/u,
  /^mera\s+naam\s+/iu,
  /^मैं\s+/u,
  /^ನನ್ನ\s+ಹೆಸರು\s*/u,
  /^nanna\s+hesaru\s+/iu,
];
const TRAILERS = /\s+(?:है|हूँ|हूं|hai|hoon|hu|అండి|అని|andi|ಅಂತ|ಆಗಿದೆ|ಇದೆ|here|sir|madam)\s*$/iu;

/** Last resort when no model answers: strips "my name is ..." in each language and keeps the rest. */
export function rulesExtract(transcript: string, lang: VoiceLang): RawExtraction {
  const original = transcript.normalize('NFC').trim();
  let text = original.replace(GREETING, '');
  const greeted = text !== original;
  let matched = false;
  for (const pattern of LEAD_INS) {
    if (pattern.test(text)) {
      text = text.replace(pattern, '');
      matched = true;
      break;
    }
  }
  // Anything after the first pause ("..., మాది జడ్చర్ల") is not the name.
  text = text.split(/[,.!?।]/)[0] ?? '';
  let previous = '';
  while (previous !== text) {
    previous = text;
    text = text.replace(TRAILERS, '').trim();
  }
  const words = text.split(/\s+/).filter(Boolean);
  // A question ("can you hear me?") or a greeting without "my name is" is not a clear answer.
  const confidence = /[?？]/.test(original) ? 0.3
    : matched && words.length >= 1 && words.length <= 4 ? 0.75
    : !matched && !greeted && words.length >= 1 && words.length <= 3 ? 0.6 : 0.3;
  return {
    extracted_name: words.length ? words.join(' ') : null,
    name_latin: null,
    language: LANG_TAG[lang],
    confidence,
    needs_confirmation: true,
    reason: matched ? 'rules: name after the lead-in phrase' : 'rules: short answer taken as the name',
  };
}

/** The name in [transcript]: Groq, then Gemini, then the rules; the answer is always checked. */
export async function extractName(
  transcript: string,
  lang: VoiceLang,
  opts: { models?: NameModel[]; budgetMs?: number } = {},
): Promise<NameResult> {
  const text = transcript.replace(/\[\?\]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return validateName({ extracted_name: null }, '', lang, 'none');

  const started = Date.now();
  const budget = opts.budgetMs ?? NAME_BUDGET_MS;
  for (const model of opts.models ?? DEFAULT_NAME_MODELS) {
    if (!model.available()) continue;
    const left = budget - (Date.now() - started);
    if (left < 1500) break;
    try {
      const raw = await model.extract(text, lang, Math.min(left, 8000));
      return validateName(raw, text, lang, model.name);
    } catch (error: any) {
      logger.warn({ provider: model.name, ...errInfo(error) }, '[Name] Extraction failed, trying the next');
    }
  }
  return validateName(rulesExtract(text, lang), text, lang, 'rules');
}
