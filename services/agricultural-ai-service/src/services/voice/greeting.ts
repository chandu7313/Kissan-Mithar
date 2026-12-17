import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { SpeechService } from '../ai/speech.service.js';
import { MemoryObjectStore, ObjectStore, S3ObjectStore, sha256Hex } from './objectStore.js';
import { fillTemplate, GUIDE_VOICE_STYLE, VOICE_VERSION, VoiceLang } from './prompts.js';
import { encodeMp3, GeminiTts, heardSimilarity, MP3_FORMAT, TtsProvider } from './voice.service.js';

/**
 * The home screen greeting with the farmer's name: an approved, bundled clip
 * ("Welcome to Kissan Mithar,") followed by the farmer's name said once by the voice
 * ("Ramulu garu!"). Only the name part is made per farmer:
 *
 * - made once per farmer, language and name, then kept under the farmer's private prefix
 *   voice/farmers/<farmerId>/ and served from there;
 * - made again only when the name (or the guide's voice) changes; the old one is deleted;
 * - checked by playing it back through speech-to-text. If the name does not come back, it is
 *   marked unreliable and the app says the plain welcome and shows the name instead of
 *   mispronouncing it;
 * - deleted on request (DELETE /ai/voice/greeting), and by the bucket's lifecycle rule after
 *   the retention period (template.yaml). Account deletion must call deleteFor() too.
 */

export const FARMER_VOICE_PREFIX = 'voice/farmers/';
export const GREETING_TEMPLATE = 'home.greeting_name';
/** Share of the name's letters that must come back from speech-to-text. */
export const NAME_HEARD_MIN = 0.6;

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export const farmerVoicePrefix = (farmerId: string) => {
  if (!SAFE_ID.test(farmerId)) throw new Error('Unexpected farmer id');
  return `${FARMER_VOICE_PREFIX}${farmerId}/`;
};

export interface GreetingName {
  /** False when the voice could not say the name clearly: use the plain welcome instead. */
  reliable: boolean;
  /** The name part ("Ramulu garu!") as MP3; only when reliable. */
  audio?: Buffer;
  /** True when it came from storage (nothing was generated). */
  cached: boolean;
}

type Transcribe = (audio: Buffer, lang: VoiceLang) => Promise<string>;

export class GreetingVoice {
  private readonly inflight = new Map<string, Promise<GreetingName>>();

  constructor(private readonly deps: {
    store: ObjectStore;
    tts: TtsProvider;
    voice: string;
    transcribe: Transcribe;
    style?: string;
  }) {}

  objectKey(farmerId: string, lang: VoiceLang, text: string): string {
    const parts = [VOICE_VERSION, this.deps.voice, this.deps.style ?? GUIDE_VOICE_STYLE, MP3_FORMAT, lang, text];
    return `${farmerVoicePrefix(farmerId)}${lang}-${sha256Hex(JSON.stringify(parts)).slice(0, 32)}.mp3`;
  }

  /** The farmer's name part of the greeting; throws on a value that is not a name. */
  async nameAudio(farmerId: string, lang: VoiceLang, name: string): Promise<GreetingName> {
    const clean = name.trim().replace(/\s+/g, ' ');
    const text = fillTemplate(GREETING_TEMPLATE, lang, { name: clean });
    const key = this.objectKey(farmerId, lang, text);
    const running = this.inflight.get(key);
    if (running) return running;
    const job = this.load(farmerId, lang, clean, text, key).finally(() => this.inflight.delete(key));
    this.inflight.set(key, job);
    return job;
  }

  private async load(farmerId: string, lang: VoiceLang, name: string, text: string, key: string): Promise<GreetingName> {
    const found = await this.deps.store.get(key);
    if (found) {
      const reliable = found.meta.reliable === 'true';
      return { reliable, ...(reliable ? { audio: found.body } : {}), cached: true };
    }

    // Names are never logged.
    const { pcm, sampleRate } = await this.deps.tts.synthesize(text, this.deps.style ?? GUIDE_VOICE_STYLE);
    const audio = await encodeMp3(pcm, sampleRate);
    let score: number;
    try {
      score = heardSimilarity(name, await this.deps.transcribe(audio, lang));
    } catch (err: any) {
      // Could not check it now: do not keep a verdict, so the next login checks again.
      logger.warn({ err: err?.message }, '[Greeting] Could not check the name audio; using the plain welcome this time');
      return { reliable: false, cached: false };
    }
    const reliable = score >= NAME_HEARD_MIN;
    await this.deps.store.put(key, audio, {
      contentType: 'audio/mpeg',
      meta: { reliable: String(reliable), lang, heard: score.toFixed(2), synthetic: 'tts' },
    });
    // Only one name clip per language: the farmer's older name (if it changed) goes.
    const older = (await this.deps.store.list(`${farmerVoicePrefix(farmerId)}${lang}-`)).filter((k) => k !== key);
    if (older.length) await this.deps.store.delete(older);
    logger.info({ stage: 'greeting', lang, reliable, heard: Number(score.toFixed(2)), replaced: older.length }, '[Greeting] Name audio made');
    return { reliable, ...(reliable ? { audio } : {}), cached: false };
  }

  /** Deletes all of a farmer's voice audio; returns how many files went. */
  async deleteFor(farmerId: string): Promise<number> {
    const keys = await this.deps.store.list(farmerVoicePrefix(farmerId));
    await this.deps.store.delete(keys);
    return keys.length;
  }
}

let instance: GreetingVoice | null = null;

export function getGreetingVoice(): GreetingVoice {
  if (!instance) {
    instance = new GreetingVoice({
      store: env.VOICE_BUCKET ? new S3ObjectStore(env.VOICE_BUCKET) : new MemoryObjectStore(),
      tts: GeminiTts,
      voice: env.GEMINI_TTS_VOICE,
      transcribe: async (audio, lang) => (await SpeechService.transcribe(audio.toString('base64'), 'audio/mpeg', lang)).text,
    });
  }
  return instance;
}

/** Tests only. */
export function setGreetingVoiceForTests(voice: GreetingVoice | null): void {
  instance = voice;
}
