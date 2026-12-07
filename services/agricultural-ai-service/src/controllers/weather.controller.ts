import { Request, Response, NextFunction } from 'express';
import { WeatherService } from '../services/weather.service.js';
import { AppError } from '../middleware/errorHandler.js';

export class WeatherController {
  static async getWeather(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const latStr = (req.query.lat || req.query.latitude) as string;
      const lngStr = (req.query.lng || req.query.lon || req.query.longitude) as string;

      // Never fall back to a default city: weather for the wrong place is worse than an error.
      if (!latStr || !lngStr) {
        throw new AppError('Latitude and longitude are required (lat and lng query parameters)', 400);
      }
      const lat = parseFloat(latStr);
      const lng = parseFloat(lngStr);

      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        throw new AppError('Valid latitude (-90..90) and longitude (-180..180) are required', 400);
      }

      const weather = await WeatherService.getWeather(lat, lng);

      res.status(200).json({
        success: true,
        data: weather,
      });
    } catch (error) {
      next(error);
    }
  }
}
