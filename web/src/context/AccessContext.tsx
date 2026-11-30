import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AccessApi, AccessProfile } from '../api/access.api.js';

/**
 * Client-side view of the authenticated principal's permissions.
 *
 * SECURITY NOTE: this is a UX layer only. Every permission shown here was
 * resolved by the API gateway from the database (GET /api/access/me), and the
 * gateway independently enforces every API call. Nothing here reads the role
 * stored in localStorage.
 */
interface AccessContextValue {
  access: AccessProfile | null;
  loading: boolean;
  error: string | null;
  can: (permission: string) => boolean;
  canAny: (...permissions: string[]) => boolean;
  canAll: (...permissions: string[]) => boolean;
  refresh: () => Promise<void>;
}

const AccessContext = createContext<AccessContextValue>({
  access: null,
  loading: true,
  error: null,
  can: () => false,
  canAny: () => false,
  canAll: () => false,
  refresh: async () => undefined,
});

const REFRESH_MS = 60_000;

export const AccessProvider: React.FC<{
  sessionToken: string;
  onRevoked: (reason: string) => void;
  children: React.ReactNode;
}> = ({ sessionToken, onRevoked, children }) => {
  const [access, setAccess] = useState<AccessProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const onRevokedRef = useRef(onRevoked);
  onRevokedRef.current = onRevoked;

  const refresh = useCallback(async () => {
    try {
      const profile = await AccessApi.me();
      setAccess(profile);
      setError(null);
    } catch (err: any) {
      const status = err?.response?.status;
      const message = err?.response?.data?.error?.message || err?.message || 'Unable to load your access profile';
      if (status === 401 || status === 403) {
        setAccess(null);
        onRevokedRef.current(message);
        return;
      }
      // Network / 5xx: keep the last known profile but never grant anything new
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    setAccess(null);
    void refresh();
    const timer = window.setInterval(() => void refresh(), REFRESH_MS);
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [sessionToken, refresh]);

  const value = useMemo<AccessContextValue>(() => {
    const set = new Set(access?.permissions ?? []);
    return {
      access,
      loading,
      error,
      can: (p) => set.has(p),
      canAny: (...ps) => ps.some((p) => set.has(p)),
      canAll: (...ps) => ps.every((p) => set.has(p)),
      refresh,
    };
  }, [access, loading, error, refresh]);

  return <AccessContext.Provider value={value}>{children}</AccessContext.Provider>;
};

export const useAccess = () => useContext(AccessContext);
