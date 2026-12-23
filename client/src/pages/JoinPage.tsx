import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { Icon } from '../components/Icon';
import { Button } from '../components/UI';
import { ScanModal } from '../components/ScanModal';
import { useI18n } from '../i18n/useI18n';

export default function JoinPage() {
  const { pin: routePin } = useParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const [pin, setPin] = useState((routePin ?? '').replace(/\D/g, '').slice(0, 6));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [scanOpen, setScanOpen] = useState(false);
  useEffect(() => { if (routePin) setPin(routePin.replace(/\D/g, '').slice(0, 6)); }, [routePin]);
  const openRoom = async (code: string) => {
    if (code.length !== 6 || busy) return;
    setBusy(true); setError('');
    try {
      const result = await api.checkRoom(code);
      if (!result.valid) throw new Error(t('join.invalidPin'));
      navigate(result.gameId ? `/games/${result.gameId}/play/${code}` : `/play/${code}`);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status >= 500) setError(t('join.serverWaking'));
      else setError(cause instanceof Error ? cause.message : t('join.checkFailed'));
    } finally { setBusy(false); }
  };
  const submit = (event: FormEvent) => { event.preventDefault(); void openRoom(pin); };
  return <section className="join-page">
    <Link to="/" className="back-link"><Icon name="back" size={17}/> {t('common.back')}</Link>
    <div className="join-intro">
      <span className="eyebrow">{t('join.eyebrow')}</span>
      <h1>{t('join.title1')}<br/><em>{t('join.title2')}</em></h1>
      <p>{t('join.subtitle')}</p>
    </div>
    <form className="join-page-form" onSubmit={submit}>
      <label htmlFor="pin-entry">{t('join.pinLabel')}</label><input id="pin-entry" className="pin-entry" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••" value={pin} onChange={(event) => { setPin(event.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }} autoFocus/>
      <Button disabled={pin.length !== 6 || busy}>{busy ? t('join.checking') : <>{t('join.submit')} <Icon name="arrow"/></>}</Button>
      <button type="button" className="button button-secondary join-scan-button" onClick={() => setScanOpen(true)}><Icon name="qr" size={17}/> {t('join.scan')}</button>
      {error && <p className="form-error" role="alert">{error}</p>}
      <span className="join-privacy"><Icon name="lock" size={15}/> {t('join.privacy')}</span>
    </form>
    <div className="join-aside"><div className="join-aside-shape" aria-hidden="true">◆</div><p>{t('Fast thumbs are optional.')}<br/><strong>{t('Curiosity is not.')}</strong></p><span>{t('QuizBlast rules of play')}</span></div>
    <ScanModal
      open={scanOpen}
      onClose={() => setScanOpen(false)}
      onDetected={(found) => {
        setScanOpen(false);
        setPin(found);
        setError('');
        void openRoom(found);
      }}
    />
  </section>;
}
