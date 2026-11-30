import { UserSession } from '../types/index.js';

const STORAGE_KEY = 'kissan_mithar_expert_session';

export class AuthStore {
  static getSession(): UserSession | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  static setSession(session: UserSession): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  }

  static clearSession(): void {
    localStorage.removeItem(STORAGE_KEY);
  }
}
