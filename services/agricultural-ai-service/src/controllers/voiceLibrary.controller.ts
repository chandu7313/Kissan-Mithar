import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { callerFarmerId } from '../middleware/auth.js';
import { LlmBudget } from '../services/ai/limits.service.js';
import { getGreetingVoice } from '../services/voice/greeting.js';
import { APPROVALS, isSha256, publicManifest, reviewClip, VoiceLibraryStore } from '../services/voice/library.js';
import { MemoryObjectStore, S3ObjectStore, sha256Hex } from '../services/voice/objectStore.js';
import { isNameValue, isVoiceLang } from '../services/voice/prompts.js';

/**
 * Voice guide library (approved clips for the app, review for staff) and the farmer's
 * personal greeting. See docs/KISSAN_MITHAR_VOICE_ASSET_GUIDE.md.
 */

let library: VoiceLibraryStore | null = null;
export function getVoiceLibrary(): VoiceLibraryStore {
  if (!library) library = new VoiceLibraryStore(env.VOICE_BUCKET ? new S3ObjectStore(env.VOICE_BUCKET) : new MemoryObjectStore());
  return library;
}
/** Tests only. */
export function setVoiceLibraryForTests(store: VoiceLibraryStore | null): void {
  library = store;
}

const reviewSchema = z.object({
  approval: z.enum(APPROVALS),
  note: z.string().max(500).optional(),
  /** The audio the reviewer listened to; refused if the clip changed since. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
});

const greetingSchema = z.object({
  languageCode: z.string().refine(isVoiceLang, 'Unsupported language'),
  name: z.string().trim().min(2).max(60).refine(isNameValue, 'Not a name'),
});

function sendAudio(res: Response, audio: Buffer, sha256: string, cacheControl: string) {
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Content-Length', String(audio.length));
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('ETag', `"${sha256}"`);
  res.status(200).end(audio);
}

const etagMatches = (req: Request, etag: string) =>
  (req.headers['if-none-match'] || '').split(',').map((t) => t.trim().replace(/^W\//, '')).includes(etag);

export class VoiceLibraryController {
  /** Approved clips for the app (public: the language screen plays before sign-in). */
  static async manifest(req: Request, res: Response, next: NextFunction) {
    try {
      const { library: lib } = await getVoiceLibrary().read();
      const body = JSON.stringify(publicManifest(lib));
      const etag = `"${sha256Hex(body).slice(0, 32)}"`;
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.setHeader('ETag', etag);
      if (etagMatches(req, etag)) {
        res.status(304).end();
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.status(200).send(body);
    } catch (error) {
      next(error);
    }
  }

  /** A playable clip's audio (anything not marked Needs fix), by content hash. Never changes, so it may be cached for a year. */
  static async clip(req: Request, res: Response, next: NextFunction) {
    try {
      const sha256 = String(req.params.sha256 || '').replace(/\.mp3$/, '');
      if (!isSha256(sha256)) throw new AppError('Clip not found', 404);
      const store = getVoiceLibrary();
      const { library: lib } = await store.read();
      if (!Object.values(lib.clips).some((c) => c.sha256 === sha256 && c.approval !== 'needs_fix')) {
        throw new AppError('Clip not found', 404);
      }
      if (etagMatches(req, `"${sha256}"`)) {
        res.status(304).end();
        return;
      }
      const audio = await store.clip(sha256);
      if (!audio) throw new AppError('Clip is not available', 404);
      sendAudio(res, audio, sha256, 'public, max-age=31536000, immutable');
    } catch (error) {
      next(error);
    }
  }

  /** Every clip with its review status (staff with voice.review). */
  static async reviewList(_req: Request, res: Response, next: NextFunction) {
    try {
      const { library: lib } = await getVoiceLibrary().read({ fresh: true });
      const clips = Object.values(lib.clips).sort((a, b) => a.prompt.localeCompare(b.prompt) || a.lang.localeCompare(b.lang));
      const counts = { pending: 0, approved: 0, needs_fix: 0 };
      for (const clip of clips) counts[clip.approval]++;
      res.status(200).json({ success: true, data: { updatedAt: lib.updatedAt, counts, clips } });
    } catch (error) {
      next(error);
    }
  }

  /** Any clip's audio, including ones not approved yet (staff with voice.review). */
  static async reviewClipAudio(req: Request, res: Response, next: NextFunction) {
    try {
      const sha256 = String(req.params.sha256 || '').replace(/\.mp3$/, '');
      if (!isSha256(sha256)) throw new AppError('Clip not found', 404);
      const audio = await getVoiceLibrary().clip(sha256);
      if (!audio) throw new AppError('Clip not found', 404);
      sendAudio(res, audio, sha256, 'private, max-age=3600');
    } catch (error) {
      next(error);
    }
  }

  /** Approve a clip, mark it as needing a fix (with a note), or put it back to pending. */
  static async review(req: Request, res: Response, next: NextFunction) {
    try {
      const parsed = reviewSchema.parse(req.body);
      const user = (req as any).user ?? {};
      const by = String(user.name || user.email || user.userId || 'staff');
      const id = String(req.params.id || '');
      try {
        const { result } = await getVoiceLibrary().update((lib) => reviewClip(lib, id, { ...parsed, by }));
        res.status(200).json({ success: true, data: result });
      } catch (err: any) {
        if (err?.statusCode) throw new AppError(err.message, err.statusCode);
        throw err;
      }
    } catch (error) {
      next(error);
    }
  }

  /**
   * The name part of the farmer's home greeting ("Ramulu garu!"), made once and kept.
   * reliable=false means: say the plain welcome and show the name instead.
   */
  static async greeting(req: Request, res: Response, next: NextFunction) {
    try {
      const farmerId = callerFarmerId(req);
      if (!farmerId) throw new AppError('Only a signed-in farmer can do this.', 403);
      const parsed = greetingSchema.parse(req.body);
      const result = await getGreetingVoice().nameAudio(farmerId, parsed.languageCode as any, parsed.name);
      if (!result.cached) void LlmBudget.recordTokens(farmerId, 60);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        success: true,
        data: {
          reliable: result.reliable,
          cached: result.cached,
          source: 'tts',
          ...(result.audio ? { audioBase64: result.audio.toString('base64'), mimeType: 'audio/mpeg', sha256: sha256Hex(result.audio) } : {}),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /** Deletes the farmer's own name audio. */
  static async deleteGreeting(req: Request, res: Response, next: NextFunction) {
    try {
      const farmerId = callerFarmerId(req);
      if (!farmerId) throw new AppError('Only a signed-in farmer can do this.', 403);
      const deleted = await getGreetingVoice().deleteFor(farmerId);
      res.status(200).json({ success: true, data: { deleted } });
    } catch (error) {
      next(error);
    }
  }
}
