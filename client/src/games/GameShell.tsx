import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Button } from '../components/UI';
import { useI18n } from '../i18n/useI18n';
import type { GameDefinition } from '../data/arcadeContent';
import { ArcadeMascot, type ArcadeMascotVariant } from '../components/ArcadeMascot';
import { gameMascot } from './gameVisuals';
import { GameReaction } from './GameReaction';

export interface GameShellProps {
  definition: GameDefinition;
  children: ReactNode;
  score: number;
  streak?: number;
  seconds?: number | null;
  round?: number;
  total?: number;
  onExit: () => void;
  onReplay?: () => void;
  footer?: ReactNode;
  className?: string;
  /** Override the game mascot for topic-specific word rounds. */
  mascotVariant?: ArcadeMascotVariant;
}

const INTERACTIVE = 'button, a, [role="button"]';

export function GameShell({ definition, children, score, streak = 0, seconds = null, round, total, onExit, onReplay, footer, className = '', mascotVariant }: GameShellProps) {
  const { t } = useI18n();
  const [reaction, setReaction] = useState<number | null>(null);
  const reactionId = useRef(0);
  const reactionTimer = useRef<number | null>(null);
  const lastHover = useRef<{ target: Element; at: number } | null>(null);

  useEffect(() => () => {
    if (reactionTimer.current !== null) window.clearTimeout(reactionTimer.current);
  }, []);

  const trigger = (target: EventTarget | null, hover = false) => {
    if (typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const element = target instanceof Element ? target.closest(INTERACTIVE) : null;
    if (!element || element.hasAttribute('disabled')) return;
    const now = Date.now();
    if (hover && lastHover.current?.target === element && now - lastHover.current.at < 450) return;
    if (hover) lastHover.current = { target: element, at: now };
    const id = ++reactionId.current;
    setReaction(id);
    if (reactionTimer.current !== null) window.clearTimeout(reactionTimer.current);
    reactionTimer.current = window.setTimeout(() => setReaction(null), 1050);
  };

  const pointerOver = (event: ReactPointerEvent<HTMLElement>) => {
    const target = event.target instanceof Element ? event.target.closest(INTERACTIVE) : null;
    if (target && event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) return;
    trigger(event.target, true);
  };
  const click = (event: ReactMouseEvent<HTMLElement>) => trigger(event.target);

  return <section className={`arcade-game arcade-${definition.accent} arcade-game-${definition.id} ${className}`.trim()} onPointerOver={pointerOver} onClickCapture={click}>
    <header className="arcade-top">
      <Link className="game-brand" to="/games" onClick={onExit} aria-label={t('QuizBlast games')}><ArcadeMascot variant={mascotVariant ?? gameMascot(definition.id)} className="arcade-brand-mascot"/><Icon name={definition.icon} size={23}/><span>{t(definition.title)}</span></Link>
      <div className="arcade-top-stats">
        <span className="arcade-score"><small>{t('Score')}</small><strong>{score.toLocaleString()}</strong></span>
        <span className="arcade-streak"><small>{t('Streak')}</small><strong>×{streak}</strong></span>
        {seconds !== null && <span className={`arcade-timer ${seconds <= 10 ? 'is-urgent' : ''}`}><Icon name="timer" size={17}/><strong>{seconds}</strong><small>s</small></span>}
      </div>
    </header>
    {round !== undefined && total !== undefined && <div className="arcade-progress" aria-label={t('Game progress')}><span style={{ width: `${Math.min(100, Math.max(0, (round / Math.max(1, total)) * 100))}%` }}/><small>{round} / {total}</small></div>}
    <div className="arcade-content">{children}</div>
    {footer && <footer className="arcade-footer">{footer}</footer>}
    <div className="arcade-bottom-actions">
      <Link to="/games" className="back-link" onClick={onExit}><Icon name="back" size={16}/>{t('All games')}</Link>
      {onReplay && <Button type="button" variant="secondary" onClick={onReplay}><Icon name="play" size={16}/>{t('Play again')}</Button>}
    </div>
    {reaction !== null && <GameReaction key={reaction} gameId={definition.id} mascotVariant={mascotVariant}/>}
  </section>;
}
