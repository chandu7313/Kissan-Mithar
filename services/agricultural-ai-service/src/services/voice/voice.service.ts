import { createHash } from 'node:crypto';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { AppError } from '../../middleware/errorHandler.js';
import { SpeechService } from '../ai/speech.service.js';
import { GUIDE_VOICE_STYLE, VOICE_VERSION, VoiceLang } from './prompts.js';

/**
 * The voice guide's audio: each sentence is voiced once, kept, and served from then on.
 * Paid voice calls happen only for words never said before (a new farmer's name).
 */

/** Makes speech from text. Gemini today; any provider that returns 16-bit mono PCM fits. */
export interface TtsProvider {
  readonly name: string;
  synthesize(text: string, style: string): Promise<{ pcm: Buffer; sampleRate: number; model: string }>;
}

/** Keeps finished clips by key. Keys are content hashes: a stored clip never changes. */
export interface AudioStore {
  readonly name: string;
  get(key: string): Promise<Buffer | null>;
  put(key: string, audio: Buffer): Promise<void>;
}

export interface VoiceClip {
  key: string;
  audio: Buffer;
  mimeType: 'audio/mpeg';
  /** True when the clip came from the store (no voice call was made). */
  cached: boolean;
}

/** The sample rate and PCM samples of a 16-bit mono WAV (the shape Gemini returns). */
export function wavToPcm(wav: Buffer): { pcm: Buffer; sampleRate: number } {
  if (wav.length < 12 || wav.subarray(0, 4).toString('ascii') !== 'RIFF' || wav.subarray(8, 12).toString('ascii') !== 'WAVE') {
    throw new Error('Not a WAV file');
  }
  let offset = 12;
  let sampleRate = 24000;
  let channels = 1;
  let bits = 16;
  while (offset + 8 <= wav.length) {
    const id = wav.subarray(offset, offset + 4).toString('ascii');
    const size = wav.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ') {
      channels = wav.readUInt16LE(body + 2);
      sampleRate = wav.readUInt32LE(body + 4);
      bits = wav.readUInt16LE(body + 14);
    } else if (id === 'data') {
      if (channels !== 1 || bits !== 16) throw new Error(`Unsupported WAV: ${channels} channel(s), ${bits}-bit`);
      // A streamed WAV may give an unknown (huge) size: take what is there.
      return { pcm: wav.subarray(body, Math.min(wav.length, body + size)), sampleRate };
    }
    offset = body + size + (size % 2);
  }
  throw new Error('WAV has no audio data');
}

/**
 * How clips are encoded; part of every clip key, so changing it makes every clip again.
 * 40 kbit/s keeps Gemini's 24 kHz: at 32 kbit/s LAME resamples to 22.05 kHz, and the JS
 * port's resampler turns everything after the first frame into silence.
 */
export const MP3_FORMAT = 'mp3-mono-40k';
const MP3_KBPS = 40;

/** Sample rate in the first MP3 frame header, or 0 when the buffer does not start with a frame. */
export function mp3SampleRate(mp3: Buffer): number {
  if (mp3.length < 4 || mp3[0] !== 0xff || (mp3[1] & 0xe0) !== 0xe0) return 0;
  const rates: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
  return rates[(mp3[1] >> 3) & 3]?.[(mp3[2] >> 2) & 3] ?? 0;
}

/**
 * Length of an MP3 in milliseconds, from its frame headers (skips an ID3 tag; tolerates junk).
 * Works for the guide's own clips and for recordings dropped in by hand.
 */
export function mp3DurationMs(mp3: Buffer): number {
  const kbpsV1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const kbpsV2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  let offset = 0;
  if (mp3.length > 10 && mp3.subarray(0, 3).toString('latin1') === 'ID3') {
    offset = 10 + ((mp3[6] & 0x7f) << 21 | (mp3[7] & 0x7f) << 14 | (mp3[8] & 0x7f) << 7 | (mp3[9] & 0x7f));
  }
  let samples = 0;
  let rate = 0;
  while (offset + 4 <= mp3.length) {
    const b1 = mp3[offset + 1];
    const b2 = mp3[offset + 2];
    const version = (b1 >> 3) & 3; // 3 = MPEG-1, 2 = MPEG-2, 0 = MPEG-2.5
    const isLayer3 = ((b1 >> 1) & 3) === 1;
    const sr = mp3SampleRate(mp3.subarray(offset, offset + 4));
    const kbps = (version === 3 ? kbpsV1 : kbpsV2)[(b2 >> 4) & 15];
    if (mp3[offset] !== 0xff || (b1 & 0xe0) !== 0xe0 || version === 1 || !isLayer3 || !sr || !kbps) {
      offset++;
      continue;
    }
    const length = Math.floor(((version === 3 ? 144000 : 72000) * kbps) / sr) + ((b2 >> 1) & 1);
    samples += version === 3 ? 1152 : 576;
    rate = sr;
    offset += length;
  }
  return rate ? Math.round((samples * 1000) / rate) : 0;
}

/** 16-bit mono PCM to MP3 (about 5 KB a second). Refuses output LAME resampled (it would be silent). */
export async function encodeMp3(pcm: Buffer, sampleRate: number, kbps = MP3_KBPS): Promise<Buffer> {
  // ESM-only package; loaded when first needed.
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const samples = new Int16Array(Math.floor(pcm.length / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2);
  const encoder = new Mp3Encoder(1, sampleRate, kbps);
  const parts: Buffer[] = [];
  for (let i = 0; i < samples.length; i += 1152) {
    const chunk = encoder.encodeBuffer(samples.subarray(i, i + 1152));
    if (chunk.length) parts.push(Buffer.from(chunk));
  }
  const tail = encoder.flush();
  if (tail.length) parts.push(Buffer.from(tail));
  const mp3 = Buffer.concat(parts);
  const outRate = mp3SampleRate(mp3);
  if (outRate !== sampleRate) throw new Error(`MP3 encoder changed the sample rate (${sampleRate} -> ${outRate} Hz); its resampled audio is silent`);
  return mp3;
}

const plainLetters = (t: string) => t.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\d]/gu, '');

/**
 * Share of the expected letters found in what speech-to-text heard (order-free). Enough to
 * catch a wrong language, silence or a badly mispronounced name; not a grammar check.
 */
export function heardSimilarity(expected: string, heard: string): number {
  const want = [...plainLetters(expected)];
  const got = new Map<string, number>();
  for (const ch of plainLetters(heard)) got.set(ch, (got.get(ch) ?? 0) + 1);
  let hit = 0;
  for (const ch of want) {
    const n = got.get(ch) ?? 0;
    if (n > 0) {
      hit++;
      got.set(ch, n - 1);
    }
  }
  return want.length ? hit / want.length : 0;
}

/** Gemini's voice (the same models and voice as KM 360), with the guide's slower style. */
export const GeminiTts: TtsProvider = {
  name: 'gemini',
  async synthesize(text, style) {
    const { wav, model } = await SpeechService.synthesize(text, style);
    return { ...wavToPcm(wav), model };
  },
};

/** One Lambda copy's memory: for local development, or when no bucket is set. Oldest dropped first. */
export class MemoryAudioStore implements AudioStore {
  readonly name = 'memory';
  private readonly clips = new Map<string, Buffer>();
  private bytes = 0;

  constructor(private readonly maxBytes = 20 * 1024 * 1024) {}

  async get(key: string): Promise<Buffer | null> {
    const clip = this.clips.get(key);
    if (!clip) return null;
    this.clips.delete(key); // most recently used goes last
    this.clips.set(key, clip);
    return clip;
  }

  async put(key: string, audio: Buffer): Promise<void> {
    if (this.clips.has(key)) return;
    this.clips.set(key, audio);
    this.bytes += audio.length;
    for (const [oldKey, old] of this.clips) {
      if (this.bytes <= this.maxBytes) break;
      this.clips.delete(oldKey);
      this.bytes -= old.length;
    }
  }
}

type S3Like = { send(command: any): Promise<any> };

/** A private S3 bucket (VOICE_BUCKET). Only this service reads and writes it. */
export class S3AudioStore implements AudioStore {
  readonly name = 's3';

  constructor(
    private readonly bucket: string,
    private readonly prefix = 'voice',
    private client?: S3Like,
  ) {}

  private async s3(): Promise<S3Like> {
    if (!this.client) {
      // Loaded on first use, so chat requests do not pay for it at cold start.
      const { S3Client } = await import('@aws-sdk/client-s3');
      this.client = new S3Client({});
    }
    return this.client;
  }

  private objectKey(key: string) {
    return `${this.prefix}/${key}.mp3`;
  }

  async get(key: string): Promise<Buffer | null> {
    const { GetObjectCommand } = await import('@aws-sdk/client-s3');
    try {
      const out = await (await this.s3()).send(new GetObjectCommand({ Bucket: this.bucket, Key: this.objectKey(key) }));
      return Buffer.from(await out.Body.transformToByteArray());
    } catch (err: any) {
      if (err?.name === 'NoSuchKey' || err?.$metadata?.httpStatusCode === 404) return null;
      throw err;
    }
  }

  async put(key: string, audio: Buffer): Promise<void> {
    const { PutObjectCommand } = await import('@aws-sdk/client-s3');
    await (await this.s3()).send(new PutObjectCommand({
      Bucket: this.bucket,
      Key: this.objectKey(key),
      Body: audio,
      ContentType: 'audio/mpeg',
    }));
  }
}

export class VoiceService {
  /** Clips being made right now: a second request for the same words waits for the first. */
  private readonly inflight = new Map<string, Promise<VoiceClip>>();

  constructor(private readonly deps: {
    tts: TtsProvider;
    store: AudioStore;
    voice: string;
    style?: string;
    version?: string;
  }) {}

  get storeName(): string {
    return this.deps.store.name;
  }

  /** The clip's key: the same words, language, voice, style and encoding always give the same key. */
  keyFor(text: string, lang: VoiceLang): string {
    const parts = [this.deps.version ?? VOICE_VERSION, this.deps.voice, this.deps.style ?? GUIDE_VOICE_STYLE, MP3_FORMAT, lang, text];
    return `${this.deps.version ?? VOICE_VERSION}/${lang}/${createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 40)}`;
  }

  async say(text: string, lang: VoiceLang): Promise<VoiceClip> {
    const clean = text.trim().replace(/\s+/g, ' ');
    if (!clean) throw new AppError('Nothing to say', 400);
    const key = this.keyFor(clean, lang);
    const running = this.inflight.get(key);
    if (running) return running;
    const job = this.load(clean, lang, key).finally(() => this.inflight.delete(key));
    this.inflight.set(key, job);
    return job;
  }

  private async load(text: string, lang: VoiceLang, key: string): Promise<VoiceClip> {
    const started = Date.now();
    const store = this.deps.store;
    let kept: Buffer | null = null;
    try {
      kept = await store.get(key);
    } catch (err: any) {
      logger.warn({ store: store.name, key, err: err?.message }, '[Voice] Reading the stored clip failed; making it again');
    }
    if (kept) {
      logger.info({ stage: 'voice', store: store.name, key, cached: true, ms: Date.now() - started }, '[Voice] Clip from store');
      return { key, audio: kept, mimeType: 'audio/mpeg', cached: true };
    }

    // The words are never logged: they can hold a farmer's name.
    const { pcm, sampleRate, model } = await this.deps.tts.synthesize(text, this.deps.style ?? GUIDE_VOICE_STYLE);
    const audio = await encodeMp3(pcm, sampleRate);
    try {
      await store.put(key, audio);
    } catch (err: any) {
      logger.warn({ store: store.name, key, err: err?.message }, '[Voice] Keeping the clip failed');
    }
    logger.info({ stage: 'voice', store: store.name, key, lang, model, cached: false, bytes: audio.length, ms: Date.now() - started }, '[Voice] Clip made');
    return { key, audio, mimeType: 'audio/mpeg', cached: false };
  }
}

let instance: VoiceService | null = null;

/** The service for this process: S3 when VOICE_BUCKET is set, otherwise memory. */
export function getVoiceService(): VoiceService {
  if (!instance) {
    const store = env.VOICE_BUCKET ? new S3AudioStore(env.VOICE_BUCKET) : new MemoryAudioStore();
    if (!env.VOICE_BUCKET && env.NODE_ENV === 'production') {
      logger.warn('[Voice] VOICE_BUCKET is not set: voice clips are kept in memory only and made again after a restart');
    }
    instance = new VoiceService({ tts: GeminiTts, store, voice: env.GEMINI_TTS_VOICE });
  }
  return instance;
}

/** Tests only: replace the service (pass null to go back to the configured one). */
export function setVoiceServiceForTests(service: VoiceService | null): void {
  instance = service;
}
