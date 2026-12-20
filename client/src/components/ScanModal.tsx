import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useI18n } from '../i18n/useI18n';
import { parseScanPayload } from '../lib/scan';
import { BrandMark, Icon } from './Icon';
import { Button } from './UI';

export { extractPin } from '../lib/scan';

type CameraState = 'idle' | 'starting' | 'scanning' | 'denied' | 'unsupported' | 'error';

const SCAN_INTERVAL_MS = 90;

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
  const navigate = useNavigate();
  const [state, setState] = useState<CameraState>('idle');
  const [manualPin, setManualPin] = useState('');
  const [message, setMessage] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number>(0);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const detectedRef = useRef(false);
  const scanningRef = useRef(false);

  const stopCamera = useCallback(() => {
    scanningRef.current = false;
    window.clearTimeout(timerRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.pause?.();
      videoRef.current.srcObject = null;
    }
  }, []);

  const finish = useCallback((pin: string) => {
    if (detectedRef.current) return;
    detectedRef.current = true;
    stopCamera();
    navigator.vibrate?.(35);
    onDetected(pin);
  }, [onDetected, stopCamera]);

  const handlePayload = useCallback((raw: string) => {
    const payload = parseScanPayload(raw);
    if (payload.pin) {
      setMessage(t('Code found: {pin}', { pin: payload.pin }));
      finish(payload.pin);
      return true;
    }
    // A QR code that only contains a URL (for example a host's custom link) is
    // opened in the app so the browser can resolve the join route itself.
    if (payload.url) {
      try {
        const url = new URL(payload.url);
        if (url.origin === window.location.origin) {
          const routePin = parseScanPayload(url.pathname + url.search).pin;
          if (routePin) {
            setMessage(t('Code found: {pin}', { pin: routePin }));
            finish(routePin);
            return true;
          }
          stopCamera();
          onClose();
          navigate(url.pathname + url.search);
          return true;
        }
      } catch { /* fall through to the message below */ }
    }
    return false;
  }, [finish, navigate, onClose, stopCamera, t]);

  const startCamera = useCallback(async () => {
    setMessage('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setState('unsupported');
      return;
    }
    setState('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        // High resolution and continuous focus make small on-screen QR codes
        // readable; `ideal` keeps older phones working if a constraint is unknown.
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, focusMode: 'continuous' } as MediaTrackConstraints,
        audio: false
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) { stopCamera(); return; }
      video.srcObject = stream;
      video.setAttribute('playsinline', 'true');
      video.muted = true;
      await video.play().catch(() => undefined);
      setState('scanning');
      scanningRef.current = true;

      // Scanning uses a small off-screen canvas. The native video stream is shown
      // untouched so the preview stays sharp instead of being upscaled.
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) { setState('unsupported'); stopCamera(); return; }

      const scanOnce = (width: number, height: number, invert: 'attemptBoth' | 'dontInvert') => {
        if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
        context.drawImage(video, 0, 0, width, height);
        const image = context.getImageData(0, 0, width, height);
        return import('jsqr').then(({ default: jsQR }) => jsQR(image.data, width, height, { inversionAttempts: invert }));
      };

      const tick = async () => {
        if (!scanningRef.current || detectedRef.current) return;
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        if (vw && vh) {
          try {
            // Try a bounded full-frame read first (good for large/close codes),
            // then fall back to a sharper centre crop for small codes on a TV.
            const maxFull = 720;
            const fullScale = Math.min(1, maxFull / Math.max(vw, vh));
            const fullW = Math.max(1, Math.round(vw * fullScale));
            const fullH = Math.max(1, Math.round(vh * fullScale));
            let result = await scanOnce(fullW, fullH, 'attemptBoth');
            if (!result && vw > 240 && vh > 240) {
              // Centre crop uses the native pixels, so small codes stay crisp.
              canvas.width = 1; canvas.height = 1;
              const cropSide = Math.round(Math.min(vw, vh) * 0.62);
              canvas.width = cropSide;
              canvas.height = cropSide;
              context.drawImage(video, (vw - cropSide) / 2, (vh - cropSide) / 2, cropSide, cropSide, 0, 0, cropSide, cropSide);
              const image = context.getImageData(0, 0, cropSide, cropSide);
              const { default: jsQR } = await import('jsqr');
              result = jsQR(image.data, cropSide, cropSide, { inversionAttempts: 'attemptBoth' });
            }
            if (result?.data && handlePayload(result.data)) return;
          } catch {
            // A transient decode failure is fine; keep scanning.
          }
        }
        if (scanningRef.current) timerRef.current = window.setTimeout(() => { void tick(); }, SCAN_INTERVAL_MS);
      };
      void tick();
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') setState('denied');
      else setState('unsupported');
      stopCamera();
    }
  }, [handlePayload, stopCamera]);

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }
    detectedRef.current = false;
    setState('idle');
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

  useEffect(() => {
    if (!open || state !== 'starting') return;
    // If the browser never resolves getUserMedia (headless or blocked), stop waiting.
    const failsafe = window.setTimeout(() => setState((current) => (current === 'starting' ? 'unsupported' : current)), 6000);
    return () => window.clearTimeout(failsafe);
  }, [open, state]);

  const submitManual = () => {
    const payload = parseScanPayload(manualPin);
    if (!payload.pin) { setMessage(t('join.invalidPin')); return; }
    finish(payload.pin);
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
          <span className="scan-brand"><BrandMark size={26} /><span>{t('quizblast')}</span></span>
          <button ref={closeRef} type="button" className="icon-button scan-close" onClick={onClose} aria-label={t('common.close')}>
            <Icon name="close" size={18} />
          </button>
        </header>
        <div className="scan-modal-copy">
          <span className="eyebrow">{t('QR · JOIN')}</span>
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
