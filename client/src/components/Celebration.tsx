import { useEffect, useState, type CSSProperties } from 'react';

type Particle = {
  id: number;
  kind: 'ribbon' | 'dot' | 'star';
  color: string;
  tx: string;
  ty: string;
  rot: string;
  delay: string;
  dur: string;
  size: string;
  left?: string;
};

const PALETTE = ['#ef5b40', '#249685', '#f2b632', '#4673b8', '#ff7b5c', '#4fd1b5', '#ffd166', '#ec4899'];

function makeBurst(count: number, variant: 'correct' | 'podium'): Particle[] {
  const kinds: Particle['kind'][] = ['ribbon', 'dot', 'star', 'ribbon'];
  return Array.from({ length: count }, (_, i) => {
    const color = PALETTE[i % PALETTE.length];
    const kind = kinds[i % kinds.length];
    if (variant === 'podium') {
      const spread = ((i * 37) % 94) + 3;
      const drift = (((i * 53) % 160) - 80);
      const rot = ((i * 91) % 720) - 360;
      return {
        id: i,
        kind,
        color,
        left: `${spread}%`,
        tx: `${drift}px`,
        ty: `${72 + ((i * 19) % 34)}vh`,
        rot: `${rot}deg`,
        delay: `${((i * 41) % 620)}ms`,
        dur: `${1500 + ((i * 83) % 950)}ms`,
        size: `${8 + (i % 6) * 2}px`
      };
    }
    const angle = (Math.PI * 2 * i) / count + ((i % 3) - 1) * 0.14;
    const distance = 95 + ((i * 37) % 175);
    const tx = Math.round(Math.cos(angle) * distance);
    const ty = Math.round(Math.sin(angle) * distance - 36);
    const rot = ((i * 113) % 640) - 320;
    return {
      id: i,
      kind,
      color,
      tx: `${tx}px`,
      ty: `${ty}px`,
      rot: `${rot}deg`,
      delay: `${(i % 5) * 28}ms`,
      dur: `${760 + (i % 6) * 95}ms`,
      size: `${7 + (i % 5) * 2}px`
    };
  });
}

const CORRECT_PARTICLES = makeBurst(30, 'correct');
const PODIUM_PARTICLES = makeBurst(48, 'podium');

export function CelebrationBurst({
  trigger,
  label,
  sublabel,
  variant = 'correct'
}: {
  trigger: number;
  label?: string;
  sublabel?: string;
  variant?: 'correct' | 'podium';
}) {
  const [activeKey, setActiveKey] = useState(0);

  useEffect(() => {
    if (trigger <= 0) return;
    setActiveKey(trigger);
    const timer = window.setTimeout(() => setActiveKey(0), variant === 'podium' ? 2700 : 1450);
    return () => window.clearTimeout(timer);
  }, [trigger, variant]);

  if (!activeKey) return null;
  const particles = variant === 'podium' ? PODIUM_PARTICLES : CORRECT_PARTICLES;

  return (
    <div key={activeKey} className={`celebration-layer celebration-${variant}`} aria-hidden="true">
      {variant === 'correct' && <span className="celebration-ring" />}
      {particles.map((p) => {
        const style = {
          '--tx': p.tx,
          '--ty': p.ty,
          '--rot': p.rot,
          '--delay': p.delay,
          '--dur': p.dur,
          '--size': p.size,
          '--color': p.color,
          ...(p.left ? { left: p.left } : {})
        } as CSSProperties;
        return p.kind === 'star' ? (
          <svg key={p.id} className="celebration-piece piece-star" style={style} viewBox="0 0 24 24">
            <path d="M12 2.2 14.9 8.4 21.6 9.2 16.6 13.8 17.9 20.5 12 17.2 6.1 20.5 7.4 13.8 2.4 9.2 9.1 8.4Z" fill="currentColor" />
          </svg>
        ) : (
          <span key={p.id} className={`celebration-piece piece-${p.kind}`} style={style} />
        );
      })}
      {label && (
        <div className="celebration-badge">
          <strong>{label}</strong>
          {sublabel && <span>{sublabel}</span>}
        </div>
      )}
    </div>
  );
}
