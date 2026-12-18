import { prisma } from '../config/db.js';
import { AppError } from '../middleware/errorHandler.js';
import { LocationInput, LocationService } from './location.service.js';

/**
 * First-run steps a farmer finishes after logging in. The server works out what is still missing
 * from the farmer's record, so the app can resume at the right step on any phone.
 * Steps, in order: the farmer's name, then their location.
 */
export type OnboardingStep = 'NAME' | 'LOCATION';

export interface OnboardingStatus {
  completed: boolean;
  nextStep: OnboardingStep | null;
  steps: { name: boolean; location: boolean };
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

type FarmerOnboardingFields = {
  name?: string | null;
  nameConfirmedAt?: Date | null;
  locationConfirmedAt?: Date | null;
  villageId?: string | null;
  village?: string | null;
  district?: string | null;
};

/**
 * Farmers who already had a real name, or a village / district (registered before these steps
 * existed, or entered by staff), are not asked again.
 */
export function onboardingStatus(farmer: FarmerOnboardingFields | null | undefined): OnboardingStatus {
  const name = Boolean(farmer && (farmer.nameConfirmedAt || !isPlaceholderName(farmer.name)));
  const location = Boolean(farmer && (farmer.locationConfirmedAt || farmer.villageId || (farmer.village ?? '').trim() || (farmer.district ?? '').trim()));
  return {
    completed: name && location,
    nextStep: !name ? 'NAME' : !location ? 'LOCATION' : null,
    steps: { name, location },
  };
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

  /** Saves the location the farmer confirmed (detected by GPS, or chosen). Safe to send again. */
  static async saveLocation(farmerId: string, input: LocationInput) {
    const { location, inCoverage, farmer } = await LocationService.save(farmerId, input, { id: farmerId, role: 'FARMER' });
    return { location, inCoverage, onboarding: onboardingStatus(farmer) };
  }
}
