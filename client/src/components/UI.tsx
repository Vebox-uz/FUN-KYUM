import { forwardRef, useCallback, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { Quiz } from '../types';
import { audio } from '../lib/audio';
import { getQuizArtwork } from '../data/demoArtwork';
import { useDemoEngagement } from '../lib/demoEngagement';
import { buildCountPresets } from '../lib/gameRules';
import { Icon } from './Icon';
import { ProgressiveImage } from './Media';
import { useI18n } from '../i18n/useI18n';

export function Button({ children, variant = 'primary', className = '', onClick, disabled, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'quiet' | 'danger' }) {
  return <button className={`button button-${variant} ${className}`} disabled={disabled} onClick={(event) => { if (!disabled) audio.play('click'); onClick?.(event); }} {...props}>{children}</button>;
}

export function Container({ children, narrow = false, className = '', ...props }: HTMLAttributes<HTMLDivElement> & { narrow?: boolean }) {
  return <div className={`container ${narrow ? 'container-narrow' : ''} ${className}`.trim()} {...props}>{children}</div>;
}

export function Card({ children, className = '', ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`card ${className}`.trim()} {...props}>{children}</div>;
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className = '', ...props }, ref) {
  return <input ref={ref} className={`input ${className}`.trim()} {...props}/>;
});

export function PageHeader({ eyebrow, title, description, action }: { eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; action?: ReactNode }) {
  return <header className="page-title"><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1>{title}</h1>{description && <p className="page-description">{description}</p>}</div>{action && <div className="page-title-action">{action}</div>}</header>;
}

// Eski sahifalar uchun Moslashuv: PageTitle = PageHeader.
export function PageTitle(props: { eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; action?: ReactNode }) {
  return <PageHeader {...props}/>;
}

type ModalProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
};

type DialogRef = { current: HTMLElement | null };

let modalLockCount = 0;
let overflowBeforeModal = '';

function lockModalScroll() {
  if (modalLockCount === 0) overflowBeforeModal = document.body.style.overflow;
  modalLockCount += 1;
  document.body.style.overflow = 'hidden';
  return () => {
    modalLockCount = Math.max(0, modalLockCount - 1);
    if (modalLockCount === 0) document.body.style.overflow = overflowBeforeModal;
  };
}

// Shared by the portal dialog and the older specialized dialogs. Keeping this
// in one place makes focus restoration and scroll locking consistent on Back,
// Escape, backdrop clicks, and unmounts.
export function useModalBehavior({ open, onClose, panelRef, initialFocusRef }: {
  open: boolean;
  onClose: () => void;
  panelRef: DialogRef;
  initialFocusRef?: DialogRef;
}) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const unlock = lockModalScroll();
    const panel = panelRef.current;
    const focusable = () => Array.from(panel?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [contenteditable="true"], [tabindex]:not([tabindex="-1"])'
    ) ?? []).filter((element) => !element.closest('[hidden]') && element.getAttribute('aria-hidden') !== 'true');
    const explicitFocus = panel?.querySelector<HTMLElement>('[data-autofocus="true"]');
    const first = initialFocusRef?.current ?? explicitFocus ?? panel?.querySelector<HTMLElement>('.modal-close') ?? focusable()[0] ?? panel;
    first?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) {
        event.preventDefault();
        panel?.focus();
        return;
      }
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      const active = document.activeElement;
      if (!panel?.contains(active) || active === panel) {
        event.preventDefault();
        (event.shiftKey ? lastItem : firstItem).focus();
      } else if (event.shiftKey && active === firstItem) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && active === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      unlock();
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [open, panelRef, initialFocusRef]);
}

export function Modal({ open, onClose, title, description, children, className = '' }: ModalProps) {
  const { t } = useI18n();
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useModalBehavior({ open, onClose, panelRef });

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div className="modal-backdrop" role="presentation" onClick={() => closeRef.current()}>
      <section ref={panelRef} className={`modal-panel confirm-modal ${className}`.trim()} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined} tabIndex={-1} onClick={(event) => event.stopPropagation()}>
        <header className="modal-header">
          <div><h2 id={titleId}>{title}</h2>{description && <p id={descriptionId}>{description}</p>}</div>
          <button type="button" className="icon-button modal-close" onClick={() => closeRef.current()} aria-label={t('common.close')}><Icon name="close" size={20}/></button>
        </header>
        <div className="modal-body">{children}</div>
      </section>
    </div>, document.body
  );
}

type RouteModalProps = Omit<ModalProps, 'children'> & {
  route: string;
  children: ReactNode | ((close: () => void) => ReactNode);
};

// The query string is a history entry, not a second source of truth for the
// page. A trigger pushes it; Back clears it and calls onClose. A directly
// loaded ?modal= URL is closed with replace, so closing never navigates away.
export function useRouteModal(route: string, open: boolean, onClose: () => void) {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const routed = searchParams.get('modal') === route;
  const pushed = useRef(false);
  const dismissed = useRef(false);
  const wasRouted = useRef(routed);
  const closeCallback = useRef(onClose);
  const searchParamsRef = useRef(searchParams);
  const setSearchParamsRef = useRef(setSearchParams);
  const navigateRef = useRef(navigate);
  const routedRef = useRef(routed);
  closeCallback.current = onClose;
  searchParamsRef.current = searchParams;
  setSearchParamsRef.current = setSearchParams;
  navigateRef.current = navigate;
  routedRef.current = routed;

  const closedByBack = wasRouted.current && !routed && open;
  const visible = !dismissed.current && !closedByBack && (open || routed);

  useEffect(() => {
    if (!open && !routed) dismissed.current = false;
    const backClosed = wasRouted.current && !routed;
    if (open && !routed && !backClosed && !dismissed.current) {
      const next = new URLSearchParams(searchParamsRef.current);
      next.set('modal', route);
      pushed.current = true;
      setSearchParamsRef.current(next);
    }
    if (backClosed && open) {
      dismissed.current = true;
      pushed.current = false;
      closeCallback.current();
    }
    wasRouted.current = routed;
  }, [open, routed, route]);

  const close = useCallback(() => {
    dismissed.current = true;
    closeCallback.current();
    if (!routedRef.current) return;
    if (pushed.current) {
      pushed.current = false;
      navigateRef.current(-1);
      return;
    }
    const next = new URLSearchParams(searchParamsRef.current);
    next.delete('modal');
    setSearchParamsRef.current(next, { replace: true });
  }, []);

  return { close, routed, open: visible };
}

export function RouteModal({ route, open, onClose, children, ...props }: RouteModalProps) {
  const { close, open: visible } = useRouteModal(route, open, onClose);
  return <Modal {...props} open={visible} onClose={close}>{typeof children === 'function' ? children(close) : children}</Modal>;
}

export function QuizCard({ quiz, compact = false }: { quiz: Quiz; compact?: boolean }) {
  const { t } = useI18n();
  const currentQuiz = useDemoEngagement(quiz) ?? quiz;
  const customCover = currentQuiz.coverThumbUrl || currentQuiz.coverImageUrl;
  const artwork = customCover ? undefined : getQuizArtwork(currentQuiz.id, currentQuiz.category, currentQuiz.title);
  const hasMedia = Boolean(customCover || artwork);
  return <Link className={`quiz-card theme-${currentQuiz.background ?? 'orbit'} ${compact ? 'quiz-card-compact' : ''}`} to={`/quiz/${encodeURIComponent(currentQuiz.id)}`}>
    <div className={`quiz-art ${hasMedia ? 'has-artwork' : ''}`} style={artwork ? { backgroundImage: `url("${artwork}")` } : undefined} aria-hidden="true">
      {customCover && <ProgressiveImage src={customCover} thumbSrc={currentQuiz.coverThumbUrl && currentQuiz.coverThumbUrl !== customCover ? currentQuiz.coverThumbUrl : undefined} alt="" fit="cover" className="quiz-art-cover"/>}
      <span className="art-orbit"/><span className="art-dot"/><span className="art-spark">✳</span><span className="art-number">{String(currentQuiz.questionCount ?? currentQuiz.questions.length).padStart(2, '0')}</span>
    </div>
    <div className="quiz-card-body"><div className="quiz-card-meta"><span>{currentQuiz.category}</span><span className={`difficulty difficulty-${currentQuiz.difficulty}`}>{currentQuiz.difficulty}</span></div>
      <h3>{currentQuiz.title}</h3><p>{currentQuiz.description}</p><div className="quiz-card-footer"><span><Icon name="play" size={15}/>{formatCount(currentQuiz.playCount)}</span><span><Icon name="heart" size={15}/>{formatCount(currentQuiz.likeCount)}</span><span className="card-go">{t('Open')} <Icon name="arrow" size={16}/></span></div></div>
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
  return <div className="status-banner" role="status"><Icon name="wifi"/><span>{message ?? 'Connection interrupted. Reconnecting automatically.'}</span></div>;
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

export type OptionShape = 'circle' | 'diamond' | 'triangle' | 'square';
const DEFAULT_SHAPES: OptionShape[] = ['circle', 'diamond', 'triangle', 'square'];

export function OptionBadge({
  index,
  shape,
  label,
  size = 'md'
}: {
  index: number;
  shape?: string;
  label?: string;
  size?: 'xs' | 'sm' | 'md';
}) {
  const resolved: OptionShape = (shape === 'circle' || shape === 'diamond' || shape === 'triangle' || shape === 'square')
    ? shape
    : DEFAULT_SHAPES[index % DEFAULT_SHAPES.length];
  const colorIndex = index % 4;
  const letter = label ?? String.fromCharCode(65 + index);
  return (
    <span className={`option-badge option-badge-${colorIndex} option-badge-${resolved} option-badge-size-${size}`} aria-hidden="true">
      <svg className="option-badge-svg" viewBox="0 0 36 36" focusable="false">
        {resolved === 'circle' && (
          <>
            <circle cx="18" cy="18" r="16" className="badge-fill" />
            <circle cx="18" cy="18" r="14.6" className="badge-rim" />
          </>
        )}
        {resolved === 'diamond' && (
          <>
            <path d="M15.4 3.2a3.6 3.6 0 0 1 5.2 0l12.2 12.2a3.6 3.6 0 0 1 0 5.2L20.6 32.8a3.6 3.6 0 0 1-5.2 0L3.2 20.6a3.6 3.6 0 0 1 0-5.2Z" className="badge-fill" />
            <path d="M16 4.9a2.8 2.8 0 0 1 4 0l11.1 11.1a2.8 2.8 0 0 1 0 4L20 31.1a2.8 2.8 0 0 1-4 0L4.9 20a2.8 2.8 0 0 1 0-4Z" className="badge-rim" />
          </>
        )}
        {resolved === 'triangle' && (
          <>
            <path d="M15.1 4.8a3.3 3.3 0 0 1 5.8 0l12.2 22.8A3.2 3.2 0 0 1 30.3 32.3H5.7a3.2 3.2 0 0 1-2.8-4.7Z" className="badge-fill" />
            <path d="M15.9 6.6a2.4 2.4 0 0 1 4.2 0l11.2 21A2.3 2.3 0 0 1 29.3 31H6.7a2.3 2.3 0 0 1-2-3.4Z" className="badge-rim" />
          </>
        )}
        {resolved === 'square' && (
          <>
            <rect x="3" y="3" width="30" height="30" rx="8.5" className="badge-fill" />
            <rect x="4.4" y="4.4" width="27.2" height="27.2" rx="7.2" className="badge-rim" />
          </>
        )}
      </svg>
      <span className="option-badge-letter">{letter}</span>
    </span>
  );
}

export function RoundSettings({
  total,
  count,
  shuffle,
  onChange
}: {
  total: number;
  count: number;
  shuffle: boolean;
  onChange: (next: { count: number; shuffle: boolean }) => void;
}) {
  const { t } = useI18n();
  if (total <= 1) return null;
  const clamped = Math.max(1, Math.min(total, count));
  const presets = buildCountPresets(total);
  const selectCount = (next: number) => {
    const safe = Math.max(1, Math.min(total, next));
    onChange({ count: safe, shuffle: safe < total ? true : shuffle });
  };
  const summary = clamped < total
    ? `${clamped} ${shuffle ? 'random' : 'first'} questions out of ${total}`
    : `All ${total} questions · ${shuffle ? t('random order') : t('original order')}`;

  return (
    <div className="round-settings" role="group" aria-label={t('Round settings')}>
      <div className="round-settings-head">
        <strong>{t('Round setup')}</strong>
        <span className="round-settings-summary">{summary}</span>
      </div>
      <div className="round-count-row">
        <span className="round-settings-label">{t('Questions to play')}</span>
        <div className="round-presets">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              className={`round-preset ${clamped === preset ? 'is-active' : ''}`}
              aria-pressed={clamped === preset}
              onClick={() => selectCount(preset)}
            >
              {preset === total ? `All (${total})` : preset}
            </button>
          ))}
        </div>
        <div className="round-stepper" aria-label={t('Custom question count')}>
          <button type="button" className="round-step-btn" aria-label={t('Fewer questions')} disabled={clamped <= 1} onClick={() => selectCount(clamped - 1)}>−</button>
          <input
            type="number"
            aria-label={t('Number of questions')}
            min={1}
            max={total}
            value={clamped}
            onChange={(event) => {
              const parsed = Number(event.target.value);
              if (Number.isFinite(parsed) && parsed >= 1) selectCount(parsed);
            }}
          />
          <button type="button" className="round-step-btn" aria-label={t('More questions')} disabled={clamped >= total} onClick={() => selectCount(clamped + 1)}>+</button>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={shuffle}
        className={`round-shuffle-toggle ${shuffle ? 'is-on' : ''}`}
        onClick={() => onChange({ count: clamped, shuffle: !shuffle })}
      >
        <span className="round-shuffle-copy">
          <strong>{t('Shuffle question order')}</strong>
          <small>{shuffle ? t('Questions are picked and ordered randomly each run.') : t('Questions appear in the quiz’s original order.')}</small>
        </span>
        <span className="round-switch-track" aria-hidden="true"><span className="round-switch-thumb" /></span>
      </button>
    </div>
  );
}
