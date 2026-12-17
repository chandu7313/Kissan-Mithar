import { useEffect, useRef } from 'react';

/**
 * Tiny cross-page intent bus. The command palette / dashboard can ask a
 * workspace to perform an action (e.g. open the "Register farmer" dialog or a
 * farmer's dossier) after navigating to it. If the target page is not yet
 * mounted, the intent is held until it subscribes.
 */
export type PortalIntent =
  | { type: 'farmers:add' }
  | { type: 'farmers:open'; id: string; tab?: 'overview' | 'records' }
  | { type: 'machinery:add' }
  | { type: 'labour-groups:add' }
  | { type: 'advisory:add' }
  | { type: 'broadcast:compose' };

const pending: PortalIntent[] = [];
const EVENT = 'km:intent';

export function emitIntent(intent: PortalIntent) {
  pending.push(intent);
  window.dispatchEvent(new CustomEvent(EVENT));
}

export function useIntent<T extends PortalIntent['type']>(type: T, handler: (intent: Extract<PortalIntent, { type: T }>) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const drain = () => {
      for (let i = pending.length - 1; i >= 0; i--) {
        if (pending[i].type === type) {
          const [intent] = pending.splice(i, 1);
          ref.current(intent as Extract<PortalIntent, { type: T }>);
        }
      }
    };
    drain();
    window.addEventListener(EVENT, drain);
    return () => window.removeEventListener(EVENT, drain);
  }, [type]);
}
