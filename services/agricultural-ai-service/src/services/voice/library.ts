import { logger } from '../../config/logger.js';
import { ObjectStore, PreconditionFailed, sha256Hex } from './objectStore.js';
import { VoiceLang } from './prompts.js';

/**
 * The voice guide's clip library: every fixed spoken instruction, in each language, with
 * where its audio is, what it is (recorded by a person or synthetic), and whether a native
 * speaker has approved it. Farmers only ever hear approved clips.
 *
 * Stored in the voice bucket:
 *   voice/guide/library.json        this list (read-modify-write, guarded by the object's etag)
 *   voice/guide/clips/<sha256>.mp3  the audio, named by its own content hash (never changes)
 *
 * `npm run voice:build -- --publish` adds new or changed clips (as pending); staff with
 * `voice.review` approve them in the admin portal; the app reads the approved list.
 */

export const LIBRARY_KEY = 'voice/guide/library.json';
export const clipObjectKey = (sha256: string) => `voice/guide/clips/${sha256}.mp3`;
export const isSha256 = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

export const APPROVALS = ['pending', 'approved', 'needs_fix'] as const;
export type Approval = (typeof APPROVALS)[number];

/** Where a clip's audio came from. Synthetic audio is never presented as a human recording. */
export type ClipSource = 'recorded' | 'tts';

export interface LibraryClip {
  /** "<prompt>.<lang>", e.g. "otp.prompt.te". */
  id: string;
  prompt: string;
  lang: VoiceLang;
  /** The exact words the clip says. */
  text: string;
  source: ClipSource;
  /** Who or what speaks: "gemini:Sulafat" for synthetic audio, "recorded:<speaker>" for a person. */
  voice: string;
  sha256: string;
  bytes: number;
  durationMs: number;
  format: 'audio/mpeg';
  /** The guide's voice version (VOICE_VERSION) when the clip was made. */
  version: string;
  /** Optional named parts of the clip (start and end in milliseconds). */
  segments?: Array<{ label: string; startMs: number; endMs: number }>;
  approval: Approval;
  reviewNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  addedAt: string;
}

export interface VoiceLibrary {
  schema: 1;
  updatedAt: string;
  clips: Record<string, LibraryClip>;
}

export const emptyLibrary = (): VoiceLibrary => ({ schema: 1, updatedAt: new Date(0).toISOString(), clips: {} });

/**
 * Adds a clip, or replaces the clip with the same id. Unchanged audio keeps its review;
 * new or changed audio starts as pending, so nothing unheard reaches farmers.
 */
export function upsertClip(library: VoiceLibrary, clip: Omit<LibraryClip, 'approval' | 'reviewNote' | 'reviewedBy' | 'reviewedAt' | 'addedAt'>): 'added' | 'changed' | 'same' {
  const existing = library.clips[clip.id];
  if (existing && existing.sha256 === clip.sha256) {
    library.clips[clip.id] = { ...existing, ...clip };
    return 'same';
  }
  library.clips[clip.id] = { ...clip, approval: 'pending', addedAt: new Date().toISOString() };
  return existing ? 'changed' : 'added';
}

/** Records a reviewer's decision on the clip's current audio. */
export function reviewClip(library: VoiceLibrary, id: string, decision: { approval: Approval; note?: string; by: string; sha256?: string }): LibraryClip {
  const clip = library.clips[id];
  if (!clip) throw Object.assign(new Error(`No clip "${id}"`), { statusCode: 404 });
  if (decision.sha256 && decision.sha256 !== clip.sha256) {
    // The audio changed while the reviewer was listening to the old one.
    throw Object.assign(new Error('This clip was replaced while you were reviewing it. Please listen again.'), { statusCode: 409 });
  }
  const note = decision.note?.trim().slice(0, 500);
  library.clips[id] = {
    ...clip,
    approval: decision.approval,
    reviewNote: note || undefined,
    reviewedBy: decision.approval === 'pending' ? undefined : decision.by.slice(0, 120),
    reviewedAt: decision.approval === 'pending' ? undefined : new Date().toISOString(),
  };
  return library.clips[id];
}

/** What the app may play: every clip except those marked Needs fix, without reviewer details. */
export function publicManifest(library: VoiceLibrary) {
  const clips: Record<string, Pick<LibraryClip, 'sha256' | 'bytes' | 'durationMs' | 'source' | 'version' | 'lang' | 'prompt' | 'format' | 'segments'>> = {};
  for (const clip of Object.values(library.clips).sort((a, b) => a.id.localeCompare(b.id))) {
    if (clip.approval === 'needs_fix') continue;
    clips[clip.id] = {
      sha256: clip.sha256,
      bytes: clip.bytes,
      durationMs: clip.durationMs,
      source: clip.source,
      version: clip.version,
      lang: clip.lang,
      prompt: clip.prompt,
      format: clip.format,
      ...(clip.segments?.length ? { segments: clip.segments } : {}),
    };
  }
  return { schema: 1 as const, updatedAt: library.updatedAt, clips };
}

export class VoiceLibraryStore {
  private cached: { library: VoiceLibrary; etag?: string; at: number } | null = null;

  /** cacheMs: how long a read is reused (the app's manifest is read often; reviews are rare). */
  constructor(private readonly store: ObjectStore, private readonly cacheMs = 60_000) {}

  get storeName() {
    return this.store.name;
  }

  async read(options: { fresh?: boolean } = {}): Promise<{ library: VoiceLibrary; etag?: string }> {
    if (!options.fresh && this.cached && Date.now() - this.cached.at < this.cacheMs) return this.cached;
    const found = await this.store.get(LIBRARY_KEY);
    const library = found ? (JSON.parse(found.body.toString('utf8')) as VoiceLibrary) : emptyLibrary();
    if (library.schema !== 1 || typeof library.clips !== 'object') throw new Error('Voice library has an unknown format');
    this.cached = { library, etag: found?.etag, at: Date.now() };
    return this.cached;
  }

  /** Read, change, write back; retried when someone else wrote in between. */
  async update<T>(change: (library: VoiceLibrary) => T): Promise<{ library: VoiceLibrary; result: T }> {
    for (let attempt = 1; ; attempt++) {
      const { library, etag } = await this.read({ fresh: true });
      const copy: VoiceLibrary = JSON.parse(JSON.stringify(library));
      const result = change(copy);
      copy.updatedAt = new Date().toISOString();
      try {
        await this.store.put(LIBRARY_KEY, Buffer.from(JSON.stringify(copy, null, 2)), {
          contentType: 'application/json',
          ...(etag ? { ifMatch: etag } : { ifNoneMatch: true }),
        });
        this.cached = null;
        return { library: copy, result };
      } catch (err) {
        if (!(err instanceof PreconditionFailed) || attempt >= 4) throw err;
      }
    }
  }

  /** Stores audio under its content hash; returns the hash. */
  async putClip(audio: Buffer): Promise<string> {
    const sha256 = sha256Hex(audio);
    const existing = await this.store.get(clipObjectKey(sha256));
    if (!existing) {
      await this.store.put(clipObjectKey(sha256), audio, {
        contentType: 'audio/mpeg',
        cacheControl: 'public, max-age=31536000, immutable',
      });
    }
    return sha256;
  }

  /** The clip's audio, or null when missing or damaged (its bytes no longer match its hash). */
  async clip(sha256: string): Promise<Buffer | null> {
    if (!isSha256(sha256)) return null;
    const found = await this.store.get(clipObjectKey(sha256));
    if (!found) return null;
    if (sha256Hex(found.body) !== sha256) {
      logger.error({ sha256 }, '[VoiceLibrary] Stored clip is damaged: its content does not match its hash');
      return null;
    }
    return found.body;
  }
}
