import { useEffect, useState } from 'react';
import { Loader3D } from './Loader';

const LOADER_DELAY_MS = 180;
const LOADER_FAILSAFE_MS = 3200;

/**
 * Defers the loader for a moment so cached or fast navigations never flash,
 * and falls back to a simple animated mark if the loader chunk cannot load.
 */
export function LiveLoader({
  variant = 'grid',
  size = 44,
  tone = 'teal',
  label
}: {
  variant?: 'grid' | 'ring' | 'wave';
  size?: number;
  tone?: 'teal' | 'tomato' | 'ink' | 'cream';
  label?: string;
}) {
  const [show, setShow] = useState(false);
  const [degraded, setDegraded] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setShow(true), LOADER_DELAY_MS);
    const failsafe = window.setTimeout(() => setDegraded(true), LOADER_FAILSAFE_MS);
    return () => { window.clearTimeout(timer); window.clearTimeout(failsafe); };
  }, []);

  if (degraded) {
    return <span className="loader3d loader-fallback" role="status" aria-live="polite"><span className="loading-mark" /><span className="sr-only">{label ?? 'Loading'}</span></span>;
  }
  if (!show) {
    return <span className="loader3d loader-placeholder" aria-hidden="true" style={{ width: size, height: Math.round(size * 0.8) }} />;
  }
  return <Loader3D variant={variant} size={size} tone={tone} label={label} />;
}
