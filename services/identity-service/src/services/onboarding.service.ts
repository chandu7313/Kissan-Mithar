import { prisma } from '../config/db.js';
import { AppError } from '../middleware/errorHandler.js';

/**
 * First-run steps a farmer finishes after logging in. The server works out what is still missing
 * from the farmer's record, so the app can resume at the right step on any phone.
 * Location joins this list in a later step of the onboarding work.
 */
export type OnboardingStep = 'NAME';

export interface OnboardingStatus {
  completed: boolean;
  nextStep: OnboardingStep | null;
  steps: { name: boolean };
}

/** Names the app stored before the farmer gave theirs. */
const PLACEHOLDER_NAMES = new Set(['', 'farmer', 'user', 'kisan', 'kissan', 'guest']);

export const isPlaceholderName = (name: string | null | undefined) =>
  PLACEHOLDER_NAMES.has((name ?? '').trim().toLowerCase());

/** One word of a name: letters (with their vowel signs), or an initial with a dot ("K."). */
const NAME_WORD = /^(?:\p{L}\p{M}*\.|[\p{L}\p{M}][\p{L}\p{M}'-]*)$/u;
const LATIN_NAME = /^[A-Za-z][A-Za-z .'-]{0,59}$/;

/** A person's name: 2 to 60 characters, at most five words, letters only (any script). */
export function isNameLike(value: string): boolean {
  const words = value.trim().split(/\s+/).filter(Boolean);
  const text = words.join(' ');
  return text.length >= 2 && text.length <= 60 && words.length <= 5 && words.every((w) => NAME_WORD.test(w))
    && !isPlaceholderName(text);
}

type FarmerNameFields = { name?: string | null; nameConfirmedAt?: Date | null };

/**
 * Farmers who already had a real name (registered before this step existed, or named by staff)
 * are not asked again.
 */
export function onboardingStatus(farmer: FarmerNameFields | null | undefined): OnboardingStatus {
  const name = Boolean(farmer && (farmer.nameConfirmedAt || !isPlaceholderName(farmer.name)));
  return { completed: name, nextStep: name ? null : 'NAME', steps: { name } };
}

export interface SaveNameInput {
  value: string;
  latin?: string | null;
  source: 'VOICE' | 'TYPED';
}

export class OnboardingService {
  static async status(farmerId: string): Promise<OnboardingStatus> {
    const farmer = await prisma.farmer.findUnique({ where: { id: farmerId } });
    if (!farmer) throw new AppError('Farmer profile not found', 404);
    return onboardingStatus(farmer);
  }

  /**
   * Saves the name the farmer confirmed (said and confirmed, or typed). Saving again replaces it,
   * so a retried request never creates anything new.
   */
  static async saveName(farmerId: string, input: SaveNameInput) {
    const value = input.value.normalize('NFC').trim().replace(/\s+/g, ' ');
    if (!isNameLike(value)) {
      throw new AppError('Please give a name of 2 to 60 letters.', 400, { code: 'NAME_INVALID' });
    }
    const latin = (input.latin ?? '').trim().replace(/\s+/g, ' ');
    const nameLatin = LATIN_NAME.test(value) ? value : LATIN_NAME.test(latin) ? latin : null;

    const existing = await prisma.farmer.findUnique({ where: { id: farmerId } });
    if (!existing) throw new AppError('Farmer profile not found', 404);

    const farmer = await prisma.farmer.update({
      where: { id: farmerId },
      data: { name: value, nameLatin, nameSource: input.source, nameConfirmedAt: new Date() },
    });
    return { profile: farmer, onboarding: onboardingStatus(farmer) };
  }
}
