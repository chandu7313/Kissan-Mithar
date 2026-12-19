import { Router, Response, NextFunction } from 'express';
import { AiRequest, requireInternalService } from '../middleware/auth.js';
import { getGreetingVoice } from '../services/voice/greeting.js';

const router = Router();

router.delete(
  '/farmers/:farmerId/voice',
  requireInternalService,
  async (req: AiRequest, res: Response, next: NextFunction) => {
    try {
      const farmerId = String(req.params.farmerId || '').trim();
      const deletedCount = await getGreetingVoice().deleteFor(farmerId);
      res.status(200).json({
        success: true,
        data: { farmerId, deletedCount },
      });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
