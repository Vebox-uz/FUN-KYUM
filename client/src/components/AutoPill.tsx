import { useEffect, useState } from 'react';
import { Icon } from './Icon';

/** Counts down to the server's next automatic transition. */
export function AutoPill({
  autoAt,
  serverOffset,
  label,
  tone = 'light',
  compact = false
}: {
  autoAt: number | null;
  serverOffset?: number;
  label: string;
  tone?: 'light' | 'dark' | 'on-color';
  compact?: boolean;
}) {
  const [seconds, setSeconds] = useState<number | null>(null);
  useEffect(() => {
    if (!autoAt) { setSeconds(null); return; }
    const update = () => {
      const remaining = autoAt - (Date.now() + (serverOffset ?? 0));
      setSeconds(Math.max(0, Math.ceil(remaining / 1000)));
    };
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [autoAt, serverOffset]);
  if (!autoAt) return null;
  return (
    <span className={`auto-pill auto-pill-${tone} ${compact ? 'auto-pill-compact' : ''}`} role="status" aria-live="polite">
      <i className="auto-pill-dot" aria-hidden="true" />
      {!compact && <Icon name="timer" size={15} />}
      <span>{label.replace('{seconds}', String(seconds ?? 0))}</span>
    </span>
  );
}
