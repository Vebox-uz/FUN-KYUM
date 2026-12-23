import { useEffect, useRef, useState } from 'react';

/** A server-offset-aware countdown. The callback is edge-triggered per endsAt value. */
export function useGameTimer(endsAt: number | null, serverOffset = 0, onExpire?: () => void) {
  const [remaining, setRemaining] = useState(() => endsAt ? Math.max(0, endsAt - Date.now() - serverOffset) : 0);
  const expiredRef = useRef(false);
  const callbackRef = useRef(onExpire);
  callbackRef.current = onExpire;

  useEffect(() => {
    expiredRef.current = false;
    if (!endsAt) {
      setRemaining(0);
      return;
    }
    const update = () => {
      const next = Math.max(0, endsAt - Date.now() - serverOffset);
      setRemaining(next);
      if (next === 0 && !expiredRef.current) {
        expiredRef.current = true;
        callbackRef.current?.();
      }
    };
    update();
    const timer = window.setInterval(update, 100);
    return () => window.clearInterval(timer);
  }, [endsAt, serverOffset]);

  return { remaining, seconds: Math.ceil(remaining / 1000), expired: Boolean(endsAt && remaining === 0) };
}
