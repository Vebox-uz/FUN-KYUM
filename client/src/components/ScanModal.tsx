import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n/useI18n';
import { BrandMark, Icon } from './Icon';
import { Button } from './UI';

const PIN_RE = /(?:^|\D)(\d{6})(?!\d)/;

export function extractPin(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const direct = /^(\d{6})$/.exec(text);
  if (direct) return direct[1];
  try {
    const url = new URL(text);
    const fromJoin = /\/join\/(\d{6})/.exec(url.pathname);
    if (fromJoin) return fromJoin[1];
    const pinParam = url.searchParams.get('pin') ?? url.searchParams.get('game');
    if (pinParam && /^\d{6}$/.test(pinParam)) return pinParam;
  } catch { /* not a URL, fall through to a loose match */ }
  const loose = PIN_RE.exec(text);
  return loose ? loose[1] : null;
}

type CameraState = 'idle' | 'starting' | 'scanning' | 'denied' | 'unsupported' | 'error';

export function ScanModal({
  open,
  onClose,
  onDetected
}: {
  open: boolean;
  onClose: () => void;
  onDetected: (pin: string) => void;
}) {
  const { t } = useI18n();
  const [state, setState] = useState<CameraState>('idle');
  const [manualPin, setManualPin] = useState('');
  const [message, setMessage] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number>(0);
  const timerRef = useRef<number>(0);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const detectedRef = useRef(false);

  const stopCamera = useCallback(() => {
    window.cancelAnimationFrame(frameRef.current);
    window.clearTimeout(timerRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const finish = useCallback((pin: string) => {
    if (detectedRef.current) return;
    detectedRef.current = true;
    stopCamera();
    navigator.vibrate?.(35);
    onDetected(pin);
  }, [onDetected, stopCamera]);

  const scanFrame = useCallback(async (canvas: HTMLCanvasElement, context: CanvasRenderingContext2D) => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || !video.videoWidth) return;
    const maxEdge = 420;
    const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    context.drawImage(video, 0, 0, width, height);
    const image = context.getImageData(0, 0, width, height);
    try {
      const { default: jsQR } = await import('jsqr');
      const result = jsQR(image.data, width, height, { inversionAttempts: 'attemptBoth' });
      if (result?.data) {
        const pin = extractPin(result.data);
        if (pin) {
          setMessage(t('scan.found', { pin }));
          finish(pin);
        }
      }
    } catch {
      setState('error');
    }
  }, [finish, t]);

  useEffect(() => {
    if (!open) return;
    detectedRef.current = false;
    setMessage('');
    setManualPin('');
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      stopCamera();
    };
  }, [open, onClose, stopCamera]);

  const startCamera = useCallback(async () => {
    setMessage('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setState('unsupported');
      return;
    }
    setState('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) { stopCamera(); return; }
      video.srcObject = stream;
      await video.play().catch(() => undefined);
      setState('scanning');
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) { setState('unsupported'); stopCamera(); return; }
      const tick = () => {
        if (detectedRef.current) return;
        void scanFrame(canvas, context);
        timerRef.current = window.setTimeout(() => {
          if (!detectedRef.current) frameRef.current = window.requestAnimationFrame(tick);
        }, 160);
      };
      tick();
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') setState('denied');
      else if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError' || name === 'NotReadableError') setState('unsupported');
      else setState('unsupported');
      stopCamera();
    }
  }, [scanFrame, stopCamera]);

  useEffect(() => {
    if (!open || state !== 'starting') return;
    // If the browser never resolves getUserMedia (headless or blocked), stop waiting.
    const failsafe = window.setTimeout(() => setState((current) => (current === 'starting' ? 'unsupported' : current)), 6000);
    return () => window.clearTimeout(failsafe);
  }, [open, state]);

  const submitManual = () => {
    const pin = extractPin(manualPin);
    if (!pin) { setMessage(t('join.invalidPin')); return; }
    finish(pin);
  };

  if (!open) return null;

  return (
    <div className="modal-backdrop scan-backdrop" role="presentation" onClick={onClose}>
      <section
        className="scan-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="scan-modal-title"
        aria-describedby="scan-modal-body"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="scan-modal-head">
          <span className="scan-brand"><BrandMark size={26} /><span>quizblast</span></span>
          <button ref={closeRef} type="button" className="icon-button scan-close" onClick={onClose} aria-label={t('common.close')}>
            <Icon name="close" size={18} />
          </button>
        </header>
        <div className="scan-modal-copy">
          <span className="eyebrow">QR · JOIN</span>
          <h2 id="scan-modal-title">{t('scan.title')}</h2>
          <p id="scan-modal-body">{t('scan.body')}</p>
        </div>
        <div className={`scan-stage scan-stage-${state}`}>
          <video ref={videoRef} className="scan-video" playsInline muted autoPlay aria-hidden="true" />
          <div className="scan-frame" aria-hidden="true">
            <span className="scan-corner scan-corner-tl" /><span className="scan-corner scan-corner-tr" />
            <span className="scan-corner scan-corner-bl" /><span className="scan-corner scan-corner-br" />
            {state === 'scanning' && <span className="scan-laser" />}
            {state !== 'scanning' && (
              <span className="scan-stage-icon">
                <Icon name={state === 'denied' || state === 'unsupported' || state === 'error' ? 'qr' : 'camera'} size={34} />
              </span>
            )}
          </div>
        </div>
        <div className="scan-status" role="status" aria-live="polite">
          {state === 'scanning' && <span className="scan-live"><i /> {t('scan.noCode')}</span>}
          {state === 'starting' && <span className="scan-live"><i /> {t('join.checking')}</span>}
          {(state === 'denied' || state === 'unsupported' || state === 'error') && (
            <span className="scan-error"><Icon name="info" size={16} /> {state === 'denied' ? t('scan.denied') : t('scan.unsupported')}</span>
          )}
          {message && <span className="scan-found"><Icon name="check" size={16} /> {message}</span>}
        </div>
        <div className="scan-actions">
          {state === 'scanning'
            ? <Button variant="secondary" onClick={() => { stopCamera(); setState('idle'); }}><Icon name="closeCircle" size={16} /> {t('scan.stop')}</Button>
            : <Button onClick={() => void startCamera()} disabled={state === 'starting'}><Icon name="camera" size={17} /> {state === 'starting' ? t('join.checking') : t('scan.start')}</Button>}
        </div>
        <div className="scan-manual">
          <span>{t('scan.orManual')}</span>
          <div className="scan-manual-row">
            <input
              aria-label={t('join.pinLabel')}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="••••••"
              value={manualPin}
              onChange={(event) => { setManualPin(event.target.value.replace(/\D/g, '').slice(0, 6)); setMessage(''); }}
              onKeyDown={(event) => { if (event.key === 'Enter') submitManual(); }}
            />
            <Button variant="secondary" disabled={manualPin.length !== 6} onClick={submitManual}>{t('common.join')}</Button>
          </div>
          <span className="scan-privacy"><Icon name="lock" size={14} /> {t('scan.cameraHint')}</span>
        </div>
        <footer className="scan-footer">
          <Link to="/join" onClick={onClose}>{t('join.privacy')} <Icon name="arrow" size={15} /></Link>
        </footer>
      </section>
    </div>
  );
}
