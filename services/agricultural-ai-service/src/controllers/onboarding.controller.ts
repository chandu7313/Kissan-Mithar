import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { logger } from '../config/logger.js';
import { callerFarmerId } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { LlmBudget } from '../services/ai/limits.service.js';
import { AUDIO_MIME_TYPES, SpeechService } from '../services/ai/speech.service.js';
import { extractName } from '../services/onboarding/name-extractor.js';
import { fillTemplate, TEMPLATES, VOICE_LANGS } from '../services/voice/prompts.js';
import { getVoiceService } from '../services/voice/voice.service.js';

const nameSchema = z.object({
  // A name takes a few seconds: 10 s of AAC is about 60 KB (80 KB as base64).
  audioBase64: z.string().min(100, 'No audio received').max(1_500_000, 'Recording is too long'),
  mimeType: z.enum(AUDIO_MIME_TYPES).default('audio/m4a'),
  languageCode: z.enum(VOICE_LANGS),
});

const saySchema = z.object({
  template: z.string().refine((id) => id in TEMPLATES, 'Unknown voice template'),
  languageCode: z.enum(VOICE_LANGS),
  vars: z.record(z.string().max(80)).default({}),
});

/** Onboarding is a farmer's own: staff accounts have no farmer profile to set up. */
function requireFarmer(req: Request): string {
  const farmerId = callerFarmerId(req);
  if (!farmerId) throw new AppError('Only a signed-in farmer can do this.', 403);
  return farmerId;
}

export class OnboardingController {
  /**
   * The farmer's spoken name: speech to text, then the name picked out and checked.
   * The recording is used only for this request and never stored.
   */
  static async name(req: Request, res: Response, next: NextFunction) {
    try {
      const farmerId = requireFarmer(req);
      const parsed = nameSchema.parse(req.body);
      const started = Date.now();
      const heard = await SpeechService.transcribe(parsed.audioBase64, parsed.mimeType, parsed.languageCode);
      const result = await extractName(heard.text, parsed.languageCode);
      void LlmBudget.recordTokens(farmerId, Math.ceil(parsed.audioBase64.length / 1000) + 400);
      // The name itself is personal data: only the outcome is logged.
      logger.info({ stage: 'name', status: result.status, provider: result.provider, confidence: result.confidence, ms: Date.now() - started }, '[Onboarding] Name heard');
      const { provider: _provider, ...data } = result;
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  /**
   * A guide sentence with the farmer's own words in it ("Is your name Ramulu?"), as MP3.
   * Voiced once, then served from the store.
   */
  static async say(req: Request, res: Response, next: NextFunction) {
    try {
      const farmerId = requireFarmer(req);
      const parsed = saySchema.parse(req.body);
      let text: string;
      try {
        text = fillTemplate(parsed.template, parsed.languageCode, parsed.vars);
      } catch (err: any) {
        throw new AppError(err?.message || 'Template values are not allowed', 400);
      }
      const clip = await getVoiceService().say(text, parsed.languageCode);
      if (!clip.cached) void LlmBudget.recordTokens(farmerId, Math.ceil(text.length / 2));
      res.status(200).json({
        success: true,
        data: { audioBase64: clip.audio.toString('base64'), mimeType: clip.mimeType, key: clip.key, cached: clip.cached },
      });
    } catch (error) {
      next(error);
    }
  }
}
