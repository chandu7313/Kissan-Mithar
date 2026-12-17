import { Router } from 'express';
import { AIController } from '../controllers/ai.controller.js';
import { OnboardingController } from '../controllers/onboarding.controller.js';
import { llmLimiter, speechLimiter } from '../middleware/llmLimiter.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';

const router = Router();

// Chat endpoint (supports both authenticated farmers and guest visitors)
router.post('/chat', optionalAuth, llmLimiter, AIController.chat);

// Voice: farmer's speech to text (language auto-detected) and KM 360's reply as natural speech
router.post('/transcribe', optionalAuth, speechLimiter, AIController.transcribe);
router.post('/speak', optionalAuth, speechLimiter, AIController.speak);

// First-run onboarding (signed-in farmers only): the spoken name, and guide sentences with it.
router.post('/name', requireAuth, speechLimiter, OnboardingController.name);
router.post('/voice/say', requireAuth, speechLimiter, OnboardingController.say);

// Session endpoints: saved conversations belong to signed-in farmers only
router.get('/sessions', requireAuth, AIController.getSessions);
router.post('/sessions', requireAuth, AIController.createSession);
router.get('/sessions/:id/messages', requireAuth, AIController.getSessionMessages);
router.delete('/sessions/:id', requireAuth, AIController.deleteSession);

export default router;
