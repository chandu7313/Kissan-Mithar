import fs from 'fs';
import path from 'path';
import { cloudinary } from '../config/cloudinary.js';
import { env } from '../config/env.js';

export interface CloudinarySignPayload {
  timestamp: number;
  signature: string;
  apiKey: string;
  cloudName: string;
  uploadPreset?: string;
  folder: string;
}

export class MediaService {
  /**
   * Generates a signed payload for direct Cloudinary uploads.
   */
  static generateSignature(folder = 'kissan_mithar_uploads'): CloudinarySignPayload {
    const timestamp = Math.round(Date.now() / 1000);
    const paramsToSign = { folder, timestamp };

    const signature = cloudinary.utils.api_sign_request(
      paramsToSign,
      env.CLOUDINARY_API_SECRET
    );

    return {
      timestamp,
      signature,
      apiKey: env.CLOUDINARY_API_KEY,
      cloudName: env.CLOUDINARY_CLOUD_NAME,
      folder,
    };
  }

  /**
   * Persists an audio recording (URL, data URL, or raw base64) to Cloudinary
   * when real credentials are configured, or falls back to local disk.
   */
  static async saveAudio(
    audioData: string,
    filenameHint?: string
  ): Promise<{ url: string; filename: string; size: number }> {
    if (audioData.startsWith('http://') || audioData.startsWith('https://')) {
      return { url: audioData, filename: filenameHint || 'audio.m4a', size: 0 };
    }

    let buffer: Buffer;
    let ext = 'webm';

    if (audioData.startsWith('data:')) {
      const match = audioData.match(/^data:audio\/([a-zA-Z0-9]+);base64,(.+)$/);
      if (match) {
        ext = match[1] === 'mp4' ? 'm4a' : match[1];
        buffer = Buffer.from(match[2], 'base64');
      } else {
        const commaIdx = audioData.indexOf(',');
        buffer = Buffer.from(audioData.substring(commaIdx + 1), 'base64');
      }
    } else {
      buffer = Buffer.from(audioData, 'base64');
    }

    if (
      env.CLOUDINARY_CLOUD_NAME &&
      env.CLOUDINARY_API_KEY &&
      env.CLOUDINARY_API_KEY !== 'mock_cloudinary_key'
    ) {
      try {
        const uploadRes = await cloudinary.uploader.upload(audioData, {
          resource_type: 'auto',
          folder: 'kissan_mithar_voice',
        });
        return {
          url: uploadRes.secure_url,
          filename: filenameHint || uploadRes.public_id,
          size: uploadRes.bytes || buffer.length,
        };
      } catch {
        // Fall through to filesystem fallback
      }
    }

    const isLambda = Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT);
    const baseDir = isLambda ? '/tmp' : process.cwd();
    const uploadDir = path.join(baseDir, 'uploads', 'voice');
    await fs.promises.mkdir(uploadDir, { recursive: true });

    const safeFilename = `voice_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${ext}`;
    const filePath = path.join(uploadDir, safeFilename);
    await fs.promises.writeFile(filePath, buffer);

    const origin = env.PUBLIC_BASE_URL
      ? env.PUBLIC_BASE_URL.replace(/\/+$/, '')
      : `http://localhost:${env.PORT}`;

    return {
      url: `${origin}/uploads/voice/${safeFilename}`,
      filename: safeFilename,
      size: buffer.length,
    };
  }

  /**
   * Best-effort deletion of Cloudinary URLs belonging to our configured cloud
   * during account deletion. Returns counts without throwing on missing assets.
   */
  static async cleanupUrls(urls: string[]): Promise<{ destroyed: number; skipped: number }> {
    const cloudConfigured =
      Boolean(env.CLOUDINARY_CLOUD_NAME) &&
      Boolean(env.CLOUDINARY_API_KEY) &&
      Boolean(env.CLOUDINARY_API_SECRET) &&
      env.CLOUDINARY_API_KEY !== 'mock_cloudinary_key';

    let destroyed = 0;
    let skipped = 0;
    const seen = new Set<string>();

    for (const rawUrl of urls) {
      if (typeof rawUrl !== 'string' || !rawUrl.trim()) continue;
      if (seen.has(rawUrl)) continue;
      seen.add(rawUrl);

      const parsed = this.extractCloudinaryPublicId(rawUrl);
      if (!parsed || !cloudConfigured) {
        skipped++;
        continue;
      }

      try {
        const res = await cloudinary.uploader.destroy(parsed.publicId, {
          resource_type: parsed.resourceType,
          invalidate: true,
        });
        if (res?.result === 'ok' || res?.result === 'not found') {
          destroyed++;
        } else {
          skipped++;
        }
      } catch {
        skipped++;
      }
    }

    return { destroyed, skipped };
  }

  private static extractCloudinaryPublicId(
    rawUrl: string
  ): { publicId: string; resourceType: 'image' | 'video' | 'raw' } | null {
    try {
      const url = new URL(rawUrl);
      if (!url.hostname.endsWith('cloudinary.com')) return null;
      const parts = url.pathname.split('/').filter(Boolean);
      // Format: /<cloud_name>/<resource_type>/upload/[v<ver>/]<public_id>.<ext>
      const uploadIdx = parts.indexOf('upload');
      if (uploadIdx < 2 || uploadIdx + 1 >= parts.length) return null;
      const resourceRaw = parts[uploadIdx - 1];
      const resourceType: 'image' | 'video' | 'raw' =
        resourceRaw === 'video' ? 'video' : resourceRaw === 'raw' ? 'raw' : 'image';
      const rest = parts.slice(uploadIdx + 1);
      if (rest[0] && /^v\d+$/.test(rest[0])) rest.shift();
      if (!rest.length) return null;
      const joined = rest.join('/');
      const dot = joined.lastIndexOf('.');
      const publicId = dot > 0 ? joined.slice(0, dot) : joined;
      return publicId ? { publicId, resourceType } : null;
    } catch {
      return null;
    }
  }
}
