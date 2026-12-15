import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { Icon } from '../components/Icon';
import { Button } from '../components/UI';

export default function JoinPage() {
  const { pin: routePin } = useParams();
  const navigate = useNavigate();
  const [pin, setPin] = useState((routePin ?? '').replace(/\D/g, '').slice(0, 6));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (routePin) setPin(routePin.replace(/\D/g, '').slice(0, 6)); }, [routePin]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pin.length !== 6 || busy) return;
    setBusy(true); setError('');
    try {
      const result = await api.checkRoom(pin);
      if (!result.valid) throw new Error('That PIN is not active. Check the screen and try again.');
      navigate(`/play/${pin}`);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status >= 500) setError('The game server is waking up. Try again in a few seconds.');
      else setError(cause instanceof Error ? cause.message : 'Could not check that PIN.');
    } finally { setBusy(false); }
  };
  return <section className="join-page">
    <Link to="/" className="back-link"><Icon name="back" size={17}/> Back home</Link>
    <div className="join-intro"><span className="eyebrow">GRAB A SEAT</span><h1>What’s the<br/><em>game code?</em></h1><p>Ask your host for the six-digit PIN on the big screen.</p></div>
    <form className="join-page-form" onSubmit={submit}>
      <label htmlFor="pin-entry">GAME PIN</label><input id="pin-entry" className="pin-entry" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••" value={pin} onChange={(event) => { setPin(event.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }} autoFocus/>
      <Button disabled={pin.length !== 6 || busy}>{busy ? 'Checking room…' : <>Join the game <Icon name="arrow"/></>}</Button>
      {error && <p className="form-error" role="alert">{error}</p>}
      <span className="join-privacy"><Icon name="lock" size={15}/> No account needed. Just a nickname.</span>
    </form>
    <div className="join-aside"><div className="join-aside-shape" aria-hidden="true">◆</div><p>Fast thumbs are optional.<br/><strong>Curiosity is not.</strong></p><span>— QuizBlast rules of play</span></div>
  </section>;
}
