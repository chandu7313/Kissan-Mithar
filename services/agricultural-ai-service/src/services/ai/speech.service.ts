import axios from 'axios';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { IntentService, LangCode, normalizeLanguage } from './intent.service.js';
import { DEFAULT_GEMINI_MODEL, isRetryableGeminiError, MIN_CALL_MS } from './providers/gemini.provider.js';
import { toSpokenText } from './spoken-text.js';
import { AppError } from '../../middleware/errorHandler.js';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const GROQ_STT_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';

/** Whole request (all fallbacks) must finish inside the gateway's 25 s. */
export const SPEECH_BUDGET_MS = 20000;
/** Longest text spoken in one go (about a minute of speech, well under Lambda's 6 MB response). */
export const MAX_SPEAK_CHARS = 900;

export const AUDIO_MIME_TYPES = [
  'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac', 'audio/mpeg', 'audio/mp3',
  'audio/ogg', 'audio/webm', 'audio/flac', 'audio/opus',
] as const;

const WHISPER_LANGUAGES: Record<string, LangCode> = { telugu: 'te', kannada: 'kn', hindi: 'hi', english: 'en', te: 'te', kn: 'kn', hi: 'hi', en: 'en' };
/** Asked again in these when Whisper guesses another language. Not English: Whisper does not mistake English. */
const WHISPER_RETRY_LANGUAGES: LangCode[] = ['te', 'kn', 'hi'];

/** How KM 360 should sound to the farmer. */
export const VOICE_STYLE =
  'warm, calm and friendly, like a kind, experienced village agriculture officer talking to a farmer; natural pace, clear and unhurried';

export interface Transcript { text: string; languageCode: LangCode; provider: 'gemini' | 'groq' | 'none' }
export interface SpokenAudio { audioBase64: string; mimeType: 'audio/wav'; model: string }

const geminiHeaders = () => ({ 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY });

/** Error details safe to log: status and Google/Groq's error body, never the request (it carries the key). */
const errInfo = (error: any) => ({ status: error?.response?.status, code: error?.code, err: error?.response?.data?.error?.message || error?.message });

/** Wraps raw 16-bit mono PCM in a WAV header. */
export function pcmToWav(pcm: Buffer, sampleRate = 24000): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** First base64 audio payload anywhere in a Gemini response (Interactions or generateContent shape). */
export function findAudio(node: any, depth = 0): { data: string; mimeType?: string } | undefined {
  if (!node || typeof node !== 'object' || depth > 8) return undefined;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findAudio(item, depth + 1);
      if (hit) return hit;
    }
    return undefined;
  }
  const inline = node.inlineData || node.inline_data;
  if (inline?.data && /audio/i.test(inline.mimeType || inline.mime_type || 'audio')) {
    return { data: inline.data, mimeType: inline.mimeType || inline.mime_type };
  }
  if (node.type === 'audio' && typeof node.data === 'string') return { data: node.data, mimeType: node.mime_type || node.mimeType };
  for (const value of Object.values(node)) {
    const hit = findAudio(value, depth + 1);
    if (hit) return hit;
  }
  return undefined;
}

/** Cuts long replies at a sentence end so speech never stops mid-word. */
export function speakableText(text: string): string {
  const plain = toSpokenText(text).replace(/\s*\n+\s*/g, ' ').trim();
  if (plain.length <= MAX_SPEAK_CHARS) return plain;
  const cut = plain.slice(0, MAX_SPEAK_CHARS);
  const end = Math.max(...['. ', '? ', '! ', '। ', '।'].map((p) => cut.lastIndexOf(p)));
  return (end > MAX_SPEAK_CHARS / 2 ? cut.slice(0, end + 1) : cut).trim();
}

/**
 * Texts this server voiced recently (the greeting, the fixed questions KM 360 asks): said again at
 * once and without another paid voice call. Oldest dropped first; only successful audio is kept.
 */
const voiced = new Map<string, SpokenAudio>();

/**
 * Voice models that said "too many requests" (e.g. the free plan's daily limit), and until when
 * they are left alone. Asking again for every sentence would only add a wasted second before the
 * app falls back to the phone's own voice. Capped, so a raised limit is picked up soon.
 */
const resting = new Map<string, number>();
export const MAX_REST_MS = 10 * 60 * 1000;

/** How long Gemini asked us to wait: "retry in 14h35m57s", or RetryInfo's retryDelay "52s". */
export function retryAfterMs(error: any): number {
  const info = error?.response?.data?.error;
  const delay = (info?.details || []).find((d: any) => typeof d?.retryDelay === 'string')?.retryDelay;
  const text = delay || /retry in ([\dhms.]+)/i.exec(info?.message || '')?.[1] || '';
  let ms = 0;
  for (const [, n, unit] of text.matchAll(/([\d.]+)([hms])/g)) ms += Number(n) * { h: 3600000, m: 60000, s: 1000 }[unit as 'h' | 'm' | 's'];
  return Math.min(ms || 60000, MAX_REST_MS);
}
let voicedBytes = 0;
export const VOICE_CACHE_MAX_BYTES = 40 * 1024 * 1024;

function keepVoiced(key: string, audio: SpokenAudio): void {
  voiced.set(key, audio);
  voicedBytes += audio.audioBase64.length;
  for (const [oldKey, old] of voiced) {
    if (voicedBytes <= VOICE_CACHE_MAX_BYTES) break;
    voiced.delete(oldKey);
    voicedBytes -= old.audioBase64.length;
  }
}

export class SpeechService {
  static isAvailable(): { transcribe: boolean; speak: boolean } {
    const gemini = Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY.length > 5);
    const groq = Boolean(env.GROQ_API_KEY && env.GROQ_API_KEY.length > 5);
    return { transcribe: gemini || groq, speak: gemini };
  }

  /**
   * Farmer's voice note to text, in the language they spoke (Telugu, Kannada, Hindi or English),
   * written in that language's own script.
   *
   * Order: the main Gemini model, then Groq Whisper, then the lighter Gemini model. The lighter model
   * was seen writing Kannada and Hindi speech in Telugu script, so it is only the last resort.
   */
  static async transcribe(audioBase64: string, mimeType: string, appLanguage?: string): Promise<Transcript> {
    const started = Date.now();
    const left = () => SPEECH_BUDGET_MS - (Date.now() - started);
    const hint = normalizeLanguage(appLanguage);
    const main = env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
    const lite = env.GEMINI_FALLBACK_MODEL;

    const attempts: Array<{ name: string; run: () => Promise<Transcript> }> = [];
    if (env.GEMINI_API_KEY) attempts.push({ name: main, run: () => this.geminiTranscribe(main, audioBase64, mimeType, hint, left()) });
    if (env.GROQ_API_KEY) attempts.push({ name: env.GROQ_STT_MODEL, run: () => this.groqTranscribe(audioBase64, mimeType, hint, left()) });
    if (env.GEMINI_API_KEY && lite && lite !== main) attempts.push({ name: lite, run: () => this.geminiTranscribe(lite, audioBase64, mimeType, hint, left()) });

    for (const attempt of attempts) {
      if (left() < MIN_CALL_MS) break;
      try {
        const heard = await attempt.run();
        logger.info({ stage: 'stt', model: attempt.name, ms: Date.now() - started, chars: heard.text.length, languageCode: heard.languageCode }, '[Speech] Transcribed');
        return heard;
      } catch (error: any) {
        logger.warn({ model: attempt.name, ...errInfo(error) }, '[Speech] Transcription failed, trying the next');
      }
    }
    throw new AppError('Speech recognition is not available right now', 503);
  }

  private static async geminiTranscribe(model: string, audioBase64: string, mimeType: string, hint: LangCode | undefined, timeLeft: number): Promise<Transcript> {
    const res = await axios.post(`${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent`, {
      contents: [{
        role: 'user',
        parts: [
          { inlineData: { mimeType: mimeType === 'audio/x-wav' ? 'audio/wav' : mimeType, data: audioBase64 } },
          {
            text: 'This is a voice message from an Indian farmer. It may be in Telugu, Kannada, Hindi or English, or a mix. '
              + 'Write down exactly what they said, in the language they spoke, using that language\'s own script '
              + '(Telugu script for Telugu, Kannada script for Kannada, Devanagari for Hindi). Do not translate, answer or add anything. '
              + 'If there is no clear speech, return an empty text. '
              + `${hint ? `Their app is set to ${hint}, but trust the audio. ` : ''}`
              + 'Reply as JSON: {"text": "...", "language": "te" | "kn" | "hi" | "en"}',
          },
        ],
      }],
      // Writing down speech needs no reasoning; thinking only made it slower (often past the time limit).
      generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 1024, thinkingConfig: { thinkingLevel: 'low' } },
    }, { headers: geminiHeaders(), timeout: Math.min(8000, timeLeft) });

    const raw = (res.data?.candidates?.[0]?.content?.parts || [])
      .filter((p: any) => p.text && !p.thought).map((p: any) => p.text).join('').trim();
    let text = raw;
    let lang: LangCode | undefined;
    try {
      const parsed = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ''));
      text = String(parsed.text ?? '').trim();
      lang = normalizeLanguage(parsed.language);
    } catch { /* plain text answer */ }
    const detected = IntentService.resolveReplyLanguage(text, lang || hint);
    // The script of the words beats the model's label; the label beats the app setting.
    return { text, languageCode: detected.sure ? detected.code : lang || detected.code, provider: 'gemini' };
  }

  /**
   * Groq Whisper. It guesses the language itself, and on a short clip it can guess one KM 360 does not
   * speak (a 3-second Kannada clip came back as Punjabi). Then it is asked again in Telugu, Kannada and
   * Hindi at once, and the answer Whisper is most sure of wins, if it is written in that language's script.
   */
  private static async groqTranscribe(audioBase64: string, mimeType: string, hint: LangCode | undefined, timeLeft: number): Promise<Transcript> {
    const started = Date.now();
    const heard = await this.groqWhisper(audioBase64, mimeType, undefined, timeLeft);
    const whisperLang = WHISPER_LANGUAGES[heard.language];
    if (whisperLang || !heard.text) {
      const detected = IntentService.resolveReplyLanguage(heard.text, whisperLang || hint);
      return { text: heard.text, languageCode: detected.sure ? detected.code : whisperLang || detected.code, provider: 'groq' };
    }

    const remaining = timeLeft - (Date.now() - started);
    if (remaining < MIN_CALL_MS) throw new Error(`Groq heard ${heard.language || 'an unknown language'}, no time to ask again`);
    const tries = await Promise.allSettled(WHISPER_RETRY_LANGUAGES.map((lang) => this.groqWhisper(audioBase64, mimeType, lang, remaining)));
    const best = tries
      .map((t, i) => (t.status === 'fulfilled' ? { ...t.value, lang: WHISPER_RETRY_LANGUAGES[i] } : undefined))
      .filter((r): r is NonNullable<typeof r> => Boolean(r?.text) && Number.isFinite(r!.score)
        && IntentService.resolveReplyLanguage(r!.text).code === r!.lang)
      .sort((a, b) => b.score - a.score)[0];
    if (!best) throw new Error(`Groq heard ${heard.language || 'an unknown language'}, and none of ours fit`);
    logger.info({ guessed: heard.language, chosen: best.lang }, '[Speech] Whisper guessed a language we do not speak; kept the best of ours');
    return { text: best.text, languageCode: best.lang, provider: 'groq' };
  }

  /** One Whisper call. `score` is the average log-probability of the words (higher = surer). */
  private static async groqWhisper(audioBase64: string, mimeType: string, language: LangCode | undefined, timeLeft: number) {
    const ext = mimeType.includes('wav') ? 'wav' : mimeType.includes('ogg') || mimeType.includes('opus') ? 'ogg'
      : mimeType.includes('webm') ? 'webm' : mimeType.includes('flac') ? 'flac' : mimeType.includes('mpeg') || mimeType.includes('mp3') ? 'mp3' : 'm4a';
    const form = new FormData();
    form.append('file', new Blob([Buffer.from(audioBase64, 'base64')], { type: mimeType }), `voice.${ext}`);
    form.append('model', env.GROQ_STT_MODEL);
    form.append('response_format', 'verbose_json');
    form.append('temperature', '0');
    if (language) form.append('language', language);
    const res = await fetch(GROQ_STT_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.GROQ_API_KEY}` },
      body: form,
      signal: AbortSignal.timeout(timeLeft),
    });
    if (!res.ok) throw Object.assign(new Error(`Groq transcription failed (${res.status})`), { response: { status: res.status } });
    const data: any = await res.json();
    const segments: any[] = Array.isArray(data?.segments) ? data.segments : [];
    const scored = segments.filter((s) => Number.isFinite(s?.avg_logprob));
    const score = scored.length ? scored.reduce((sum, s) => sum + s.avg_logprob, 0) / scored.length : Number.NaN;
    return { text: String(data?.text || '').trim(), language: String(data?.language || '').toLowerCase(), score };
  }

  /**
   * KM 360's reply as natural speech (24 kHz mono WAV). The TTS model detects the language from the text.
   * Throws when no voice model answers; the app then uses the phone's own voice.
   */
  static async speak(text: string): Promise<SpokenAudio> {
    const spoken = speakableText(text);
    if (!spoken) throw new AppError('Nothing to say', 400);
    if (!env.GEMINI_API_KEY) throw new AppError('Voice is not configured', 503);

    const started = Date.now();
    const left = () => SPEECH_BUDGET_MS - (Date.now() - started);
    const models = [env.GEMINI_TTS_MODEL, env.GEMINI_TTS_FALLBACK_MODEL].filter((m, i, a): m is string => Boolean(m) && a.indexOf(m) === i);

    const key = `${env.GEMINI_TTS_VOICE}|${VOICE_STYLE}|${spoken}`;
    const kept = voiced.get(key);
    if (kept) {
      voiced.delete(key); // most recently used goes last
      voiced.set(key, kept);
      logger.info({ stage: 'tts', model: kept.model, ms: 0, chars: spoken.length, cached: true }, '[Speech] Voiced');
      return kept;
    }

    for (const [i, model] of models.entries()) {
      if (left() < MIN_CALL_MS) break;
      if ((resting.get(model) ?? 0) > Date.now()) continue;
      try {
        const res = await axios.post(`${GEMINI_BASE}/interactions`, {
          model,
          input: [{
            type: 'user_input',
            content: [{ type: 'text', text: spoken, annotations: [{ type: 'speech_metadata', style: VOICE_STYLE }] }],
          }],
          response_format: { type: 'audio', mime_type: 'audio/wav' },
          generation_config: { speech_config: [{ voice: env.GEMINI_TTS_VOICE }] },
        }, { headers: geminiHeaders(), timeout: Math.min(i === 0 ? 12000 : 8000, left()) });

        const audio = findAudio(res.data);
        if (!audio?.data) throw new Error('No audio in the voice response');
        let wav: Buffer = Buffer.from(audio.data, "base64");
        if (wav.subarray(0, 4).toString('ascii') !== 'RIFF') {
          const rate = Number(/rate=(\d+)/.exec(audio.mimeType || '')?.[1]) || 24000;
          wav = pcmToWav(wav, rate);
        }
        const result: SpokenAudio = { audioBase64: wav.toString('base64'), mimeType: 'audio/wav', model };
        keepVoiced(key, result);
        logger.info({ stage: 'tts', model, ms: Date.now() - started, chars: spoken.length, cached: false }, '[Speech] Voiced');
        return result;
      } catch (error: any) {
        logger.warn({ model, ...errInfo(error) }, '[Speech] Gemini voice failed');
        if (error?.response?.status === 429) resting.set(model, Date.now() + retryAfterMs(error));
        if (error?.response && !isRetryableGeminiError(error)) break;
      }
    }
    throw new AppError('Voice is not available right now', 503);
  }
}
