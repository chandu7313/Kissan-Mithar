import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

/**
 * Which data environment the portal is showing. PRODUCTION and DEMO are never
 * mixed: every API call carries `x-data-environment` (see api/client.ts) and
 * the services filter on it. Switching remounts the workspaces so nothing
 * from the previous environment stays on screen.
 */
export type DataEnvironment = 'PRODUCTION' | 'DEMO';
const KEY = 'km.dataEnvironment';

const initial = (): DataEnvironment => {
  try {
    const saved = window.localStorage.getItem(KEY);
    if (saved === 'DEMO' || saved === 'PRODUCTION') return saved;
  } catch {
    /* storage unavailable */
  }
  return import.meta.env.VITE_DEFAULT_DATA_ENV === 'DEMO' ? 'DEMO' : 'PRODUCTION';
};

let current: DataEnvironment = initial();
/** Read by the axios interceptor for every request. */
export const getDataEnvironment = () => current;

const Ctx = createContext<{ env: DataEnvironment; isDemo: boolean; setEnv: (e: DataEnvironment) => void }>({
  env: current,
  isDemo: current === 'DEMO',
  setEnv: () => undefined,
});

export const DataEnvironmentProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [env, setState] = useState<DataEnvironment>(current);
  const setEnv = useCallback((e: DataEnvironment) => {
    current = e;
    try {
      window.localStorage.setItem(KEY, e);
    } catch {
      /* ignore */
    }
    setState(e);
  }, []);
  const value = useMemo(() => ({ env, isDemo: env === 'DEMO', setEnv }), [env, setEnv]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export const useDataEnvironment = () => useContext(Ctx);
