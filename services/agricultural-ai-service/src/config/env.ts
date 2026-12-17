import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const isProduction = process.env.NODE_ENV === 'production';

function requireEnv(key: string, devDefault: string): string {
  const value = process.env[key];
  if (value) return value;
  if (isProduction) {
    throw new Error(`FATAL: Missing required environment variable "${key}" in production.`);
  }
  return devDefault;
}

export const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: parseInt(process.env.PORT || '4014', 10),
  API_PREFIX: process.env.API_PREFIX || '/api',
  CORS_ORIGINS: process.env.CORS_ORIGINS || '*',
  DATABASE_URL: requireEnv(
    'DATABASE_URL',
    'postgresql://postgres:postgres@localhost:5432/kissan_mithar?schema=public'
  ),
  JWT_SECRET: requireEnv('JWT_SECRET', 'kissan_mithar_jwt_super_secret_key_2026_dev'),
  INTERNAL_SERVICE_SECRET: requireEnv(
    'INTERNAL_SERVICE_SECRET',
    'kissan_mithar_internal_service_secret_dev_2026'
  ),
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  // Stable Gemini model with no announced shutdown (1.5 and 2.5 are retired). Override per environment.
  GEMINI_MODEL: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
  // Tried once when the main model is busy (429/5xx) or slow. Set to an empty string to disable.
  GEMINI_FALLBACK_MODEL: process.env.GEMINI_FALLBACK_MODEL ?? 'gemini-3.5-flash-lite',
  // KM 360's quick first step: what the farmer's message is about, as checked JSON. Empty disables it.
  GEMINI_INTENT_MODEL: process.env.GEMINI_INTENT_MODEL ?? 'gemini-3.5-flash-lite',
  // KM 360's voice (text-to-speech). The language is detected from the text by the model.
  GEMINI_TTS_MODEL: process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-tts',
  GEMINI_TTS_FALLBACK_MODEL: process.env.GEMINI_TTS_FALLBACK_MODEL ?? 'gemini-3.8-flash-lite-tts',
  GEMINI_TTS_VOICE: process.env.GEMINI_TTS_VOICE || 'Sulafat',
  // How fast KM 360 talks: 'slow' (clear, with pauses; for first-time users) or 'normal'.
  TTS_PACE: process.env.TTS_PACE === 'slow' ? 'slow' : 'normal',
  /** Private S3 bucket for the voice guide's clips (each sentence is voiced once). Empty: kept in memory. */
  VOICE_BUCKET: process.env.VOICE_BUCKET || '',
  // Backup AI when Gemini is busy (OpenAI-compatible API), and its speech-to-text model.
  GROQ_API_KEY: process.env.GROQ_API_KEY || '',
  GROQ_MODEL: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
  GROQ_STT_MODEL: process.env.GROQ_STT_MODEL || 'whisper-large-v3',
  ML_SERVICE_URL: (process.env.ML_SERVICE_URL || 'http://localhost:8000').replace(/\/+$/, ''),
  MEDIA_SERVICE_URL: process.env.MEDIA_SERVICE_URL || '',
  NOTIFICATION_SERVICE_URL: process.env.NOTIFICATION_SERVICE_URL || '',
  FIELD_SERVICE_URL: process.env.FIELD_SERVICE_URL || '',
  MARKETPLACE_SERVICE_URL: process.env.MARKETPLACE_SERVICE_URL || '',
  GATEWAY_URL: process.env.GATEWAY_URL || '',
};
