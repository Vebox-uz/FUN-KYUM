import { Grid, Ring, DotWave } from 'ldrs/react';
import 'ldrs/react/Grid.css';
import 'ldrs/react/Ring.css';
import 'ldrs/react/DotWave.css';

/**
 * 3D-style loaders from the ldrs (uiball Loaders) set. Each variant maps to a
 * brand colour token so they stay readable in both light and dark themes.
 */
export function Loader3D({
  variant = 'grid',
  size = 44,
  tone = 'teal',
  speed = 1.25,
  label
}: {
  variant?: 'grid' | 'ring' | 'wave';
  size?: number;
  tone?: 'teal' | 'tomato' | 'ink' | 'cream';
  speed?: number;
  label?: string;
}) {
  const color = tone === 'tomato' ? '#f05a3a' : tone === 'ink' ? '#1f2926' : tone === 'cream' ? '#fff8ec' : '#2c8e80';
  const marker = <span className="sr-only">{label ?? 'Loading'}</span>;
  if (variant === 'ring') {
    return (
      <span className="loader3d" role="status" aria-live="polite">
        <Ring size={String(size)} stroke={String(Math.max(3, Math.round(size / 9)))} speed={String(speed)} color={color} />
        {marker}
      </span>
    );
  }
  if (variant === 'wave') {
    return (
      <span className="loader3d" role="status" aria-live="polite">
        <DotWave size={String(size)} speed={String(speed)} color={color} />
        {marker}
      </span>
    );
  }
  return (
    <span className="loader3d" role="status" aria-live="polite">
      <Grid size={String(size)} speed={String(speed)} color={color} />
      {marker}
    </span>
  );
}
