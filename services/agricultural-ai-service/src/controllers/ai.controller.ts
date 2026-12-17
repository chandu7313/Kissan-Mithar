import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { OrchestratorService } from '../services/ai/orchestrator.service.js';
import { prisma } from '../config/db.js';
import { AppError } from '../middleware/errorHandler.js';
import { callerFarmerId } from '../middleware/auth.js';
import { AUDIO_MIME_TYPES, SpeechService } from '../services/ai/speech.service.js';
import { LlmBudget } from '../services/ai/limits.service.js';

const chatSchema = z.object({
  // Capped: every character is billed as LLM input tokens.
  message: z.string().min(1, 'Message cannot be empty').max(2000, 'Message is too long (max 2000 characters)'),
  sessionId: z.string().optional(),
  languageCode: z.string().optional(),
  audioUrl: z.string().optional(),
  imageUrl: z.string().optional(),
  // A compressed phone photo is a few hundred KB; 8 MB of base64 is a generous ceiling under the 10 MB body limit.
  imageBase64: z.string().max(8_000_000, 'Photo is too large').optional(),
  inputMode: z.enum(['voice', 'text']).optional(),
  // A guest's conversation state from the last reply; its fields are checked in readState.
  state: z.record(z.unknown()).optional(),
});

const transcribeSchema = z.object({
  // Lambda accepts at most 6 MB per request: about 3.5 MB of audio, minutes of speech.
  audioBase64: z.string().min(100, 'No audio received').max(5_000_000, 'Voice message is too long'),
  mimeType: z.enum(AUDIO_MIME_TYPES).default('audio/wav'),
  languageCode: z.string().max(8).optional(),
});

const speakSchema = z.object({
  text: z.string().trim().min(1, 'Nothing to say').max(4000, 'Text is too long'),
  languageCode: z.string().max(8).optional(),
});

/** 404 (not 403) for both "missing" and "someone else's", so session ids cannot be probed. */
const sessionNotFound = () => new AppError('Conversation not found', 404);

async function findOwnedSession(sessionId: string, farmerId: string) {
  const session = await prisma.conversationSession.findUnique({ where: { id: sessionId } });
  if (!session || session.farmerId !== farmerId) throw sessionNotFound();
  return session;
}

export class AIController {
  /**
   * Conversational turn with the agricultural multi-agent assistant.
   * Guests may chat, but without saved history. A supplied sessionId must belong to the caller.
   */
  static async chat(req: Request, res: Response, next: NextFunction) {
    try {
      const parsed = chatSchema.parse(req.body);
      const farmerId = callerFarmerId(req) || 'guest';

      const response = await OrchestratorService.processMessage({
        farmerId,
        sessionId: parsed.sessionId,
        message: parsed.message,
        languageCode: parsed.languageCode,
        audioUrl: parsed.audioUrl,
        imageUrl: parsed.imageUrl,
        imageBase64: parsed.imageBase64,
        inputMode: parsed.inputMode,
        state: parsed.state,
        channel: 'APP',
      });

      res.status(200).json({
        success: true,
        data: response,
      });
    } catch (error) {
      next(error);
    }
  }

  /** Farmer's voice note to text, in the language they spoke (auto-detected). */
  static async transcribe(req: Request, res: Response, next: NextFunction) {
    try {
      const parsed = transcribeSchema.parse(req.body);
      const result = await SpeechService.transcribe(parsed.audioBase64, parsed.mimeType, parsed.languageCode);
      // Rough token cost (Gemini bills about 32 tokens per second of audio) against the daily ceiling.
      void LlmBudget.recordTokens(callerFarmerId(req), Math.ceil(parsed.audioBase64.length / 1000));
      res.status(200).json({ success: true, data: { text: result.text, languageCode: result.languageCode } });
    } catch (error) {
      next(error);
    }
  }

  /** KM 360's reply as natural speech (base64 WAV). */
  static async speak(req: Request, res: Response, next: NextFunction) {
    try {
      const parsed = speakSchema.parse(req.body);
      const audio = await SpeechService.speak(parsed.text);
      void LlmBudget.recordTokens(callerFarmerId(req), Math.ceil(parsed.text.length / 2));
      res.status(200).json({ success: true, data: { audioBase64: audio.audioBase64, mimeType: audio.mimeType } });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Retrieves the caller's own conversation sessions
   */
  static async getSessions(req: Request, res: Response, next: NextFunction) {
    try {
      const farmerId = callerFarmerId(req);
      if (!farmerId) {
        return res.status(200).json({ success: true, data: [] });
      }

      const sessions = await prisma.conversationSession.findMany({
        where: { farmerId },
        orderBy: { updatedAt: 'desc' },
        include: {
          messages: {
            take: 1,
            orderBy: { createdAt: 'desc' },
          },
        },
      });

      res.status(200).json({
        success: true,
        data: sessions,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Retrieves chat history for one of the caller's own sessions
   */
  static async getSessionMessages(req: Request, res: Response, next: NextFunction) {
    try {
      const farmerId = callerFarmerId(req);
      if (!farmerId) throw sessionNotFound();
      const { id } = req.params;
      await findOwnedSession(id, farmerId);

      const messages = await prisma.chatMessage.findMany({
        where: { sessionId: id },
        orderBy: { createdAt: 'asc' },
      });

      res.status(200).json({
        success: true,
        data: messages,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Creates a new conversation session for the authenticated farmer
   */
  static async createSession(req: Request, res: Response, next: NextFunction) {
    try {
      const farmerId = callerFarmerId(req);
      if (!farmerId) throw new AppError('Only signed-in farmers can save conversations.', 403);
      const { title, languageCode } = req.body || {};

      const session = await prisma.conversationSession.create({
        data: {
          farmerId,
          title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 120) : 'New Consultation',
          languageCode: typeof languageCode === 'string' && languageCode ? languageCode.slice(0, 8) : 'en',
        },
      });

      res.status(201).json({
        success: true,
        data: session,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Deletes one of the caller's own conversation sessions
   */
  static async deleteSession(req: Request, res: Response, next: NextFunction) {
    try {
      const farmerId = callerFarmerId(req);
      if (!farmerId) throw sessionNotFound();
      const { id } = req.params;

      // Ownership is part of the delete predicate, so it cannot race with a lookup.
      const { count } = await prisma.conversationSession.deleteMany({ where: { id, farmerId } });
      if (count === 0) throw sessionNotFound();

      res.status(200).json({
        success: true,
        message: 'Session deleted successfully',
      });
    } catch (error) {
      next(error);
    }
  }
}
