import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Quiz } from '../types';
import { audio } from '../lib/audio';
import { getQuizArtwork } from '../data/demoArtwork';
import { useDemoEngagement } from '../lib/demoEngagement';
import { Icon } from './Icon';

export function Button({ children, variant = 'primary', className = '', onClick, disabled, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'quiet' | 'danger' }) {
  return <button className={`button button-${variant} ${className}`} disabled={disabled} onClick={(event) => { if (!disabled) audio.play('click'); onClick?.(event); }} {...props}>{children}</button>;
}

export function PageTitle({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: string; action?: ReactNode }) {
  return <div className="page-title"><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1>{title}</h1>{description && <p className="page-description">{description}</p>}</div>{action && <div className="page-title-action">{action}</div>}</div>;
}

export function QuizCard({ quiz, compact = false }: { quiz: Quiz; compact?: boolean }) {
  const currentQuiz = useDemoEngagement(quiz) ?? quiz;
  const artwork = getQuizArtwork(currentQuiz.id, currentQuiz.category, currentQuiz.title);
  return <Link className={`quiz-card theme-${currentQuiz.background ?? 'orbit'} ${compact ? 'quiz-card-compact' : ''}`} to={`/quiz/${encodeURIComponent(currentQuiz.id)}`}>
    <div className={`quiz-art ${artwork ? 'has-artwork' : ''}`} style={artwork ? { backgroundImage: `url("${artwork}")` } : undefined} aria-hidden="true"><span className="art-orbit"/><span className="art-dot"/><span className="art-spark">✳</span><span className="art-number">{String(currentQuiz.questionCount ?? currentQuiz.questions.length).padStart(2, '0')}</span></div>
    <div className="quiz-card-body"><div className="quiz-card-meta"><span>{currentQuiz.category}</span><span className={`difficulty difficulty-${currentQuiz.difficulty}`}>{currentQuiz.difficulty}</span></div>
      <h3>{currentQuiz.title}</h3><p>{currentQuiz.description}</p><div className="quiz-card-footer"><span><Icon name="play" size={15}/>{formatCount(currentQuiz.playCount)}</span><span><Icon name="heart" size={15}/>{formatCount(currentQuiz.likeCount)}</span><span className="card-go">Open <Icon name="arrow" size={16}/></span></div></div>
  </Link>;
}

export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <section className="empty-state"><div className="empty-mark"><Icon name="spark" size={26}/></div><h2>{title}</h2><p>{children}</p>{action}</section>;
}

export function SkeletonCard() {
  return <div className="quiz-skeleton" aria-hidden="true"><div className="skeleton-art"/><div className="skeleton-line short"/><div className="skeleton-line"/><div className="skeleton-line medium"/></div>;
}

export function StatusBanner({ online, message }: { online: boolean; message?: string }) {
  if (online) return null;
  return <div className="status-banner" role="status"><Icon name="wifi"/><span>{message ?? 'Connection interrupted — reconnecting automatically.'}</span></div>;
}

export function Countdown({ endsAt, serverOffset = 0 }: { endsAt: number | null; serverOffset?: number }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!endsAt) return;
    const update = () => setSeconds(Math.max(0, Math.ceil((endsAt - (Date.now() + serverOffset)) / 1000)));
    update();
    const timer = window.setInterval(update, 150);
    return () => window.clearInterval(timer);
  }, [endsAt, serverOffset]);
  return <div className={`countdown-ring ${seconds <= 5 ? 'countdown-urgent' : ''}`} aria-label={`${seconds} seconds remaining`} role="timer"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="28"/><circle className="ring-progress" cx="32" cy="32" r="28"/></svg><strong>{seconds}</strong></div>;
}

export function CountUp({ value }: { value: number }) {
  const [display, setDisplay] = useState(value);
  useEffect(() => {
    const start = display;
    const diff = value - start;
    if (!diff) return;
    const t0 = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const p = Math.min((now - t0) / 360, 1);
      setDisplay(Math.round(start + diff * (1 - (1 - p) ** 3)));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <span>{display.toLocaleString()}</span>;
}

export function formatCount(value: number) {
  if (value >= 1000000) return `${(value / 1000000).toFixed(1)}m`;
  if (value >= 1000) return `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}k`;
  return String(value);
}
