import { apiClient } from './client.js';

/**
 * Voice Clips: the app's spoken instructions. A native speaker listens to each one and marks it
 * OK (approved) or Needs fix. The app only plays approved clips; the rest show their words only.
 * Needs the voice.review permission.
 */

export type VoiceApproval = 'pending' | 'approved' | 'needs_fix';

export interface VoiceClip {
  id: string;
  prompt: string;
  lang: string;
  text: string;
  source: 'tts' | 'recorded';
  voice: string;
  sha256: string;
  bytes: number;
  durationMs: number;
  format: string;
  version: number;
  approval: VoiceApproval;
  reviewNote: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  addedAt: string;
}

export interface VoiceReviewList {
  updatedAt: string | null;
  counts: Record<VoiceApproval, number>;
  clips: VoiceClip[];
}

export class VoiceClipsApi {
  static async list(): Promise<VoiceReviewList> {
    const res = await apiClient.get('/ai/voice/review');
    return res.data?.data;
  }

  /** The clip's MP3 (any approval state), as a blob for an <audio> element. */
  static async audio(sha256: string): Promise<Blob> {
    const res = await apiClient.get(`/ai/voice/review/clips/${sha256}`, { responseType: 'blob' });
    return res.data as Blob;
  }

  /** sha256 makes sure the reviewer approves the audio they heard, not a newer one. */
  static async review(id: string, approval: VoiceApproval, sha256: string, note?: string): Promise<VoiceClip> {
    const res = await apiClient.put(`/ai/voice/review/${encodeURIComponent(id)}`, { approval, sha256, note: note || undefined });
    return res.data?.data;
  }
}
