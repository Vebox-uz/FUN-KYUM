import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../state/auth';
import { BrandMark, Icon } from '../components/Icon';
import { Button } from '../components/UI';

export default function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const setSession = useAuth((state) => state.setSession);
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: { pathname?: string } | string } | null)?.from;
  const destination = typeof from === 'string' ? from : from?.pathname ?? '/me';
  const isRegister = mode === 'register';
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const session = isRegister ? await api.register({ displayName: displayName.trim(), email: email.trim(), password }) : await api.login({ email: email.trim(), password });
      setSession(session.user, session.accessToken); navigate(destination, { replace: true });
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'The server is waking up. Please try again shortly.');
    } finally { setBusy(false); }
  };
  return <section className="auth-page"><div className="auth-illustration"><Link to="/" className="auth-logo"><BrandMark size={36}/><span>quizblast<span className="brand-period">.</span></span></Link><div className="auth-big-stamp"><span>{isRegister ? 'MAKE' : 'GOOD'}<br/>{isRegister ? 'IT' : 'TO'}<br/><em>{isRegister ? 'OFFICIAL' : 'SEE YOU'}</em></span><Icon name="spark" size={27}/></div><div className="auth-doodle"><span>✳</span><span>↗</span><span>◆</span></div><p>{isRegister ? 'Create a home for your best questions.' : 'Your next great round is one sign-in away.'}</p></div>
    <div className="auth-form-wrap"><div className="auth-mobile-logo"><BrandMark size={31}/><span>quizblast<span className="brand-period">.</span></span></div><p className="eyebrow">{isRegister ? 'START BUILDING' : 'WELCOME BACK'}</p><h1>{isRegister ? 'Make room for ideas.' : 'Good to see you.'}</h1><p className="auth-subtitle">{isRegister ? 'One account gets your quizzes, drafts and likes in one place.' : 'Pick up right where you left off.'}</p>
      <form className="stacked-form" onSubmit={(event) => void submit(event)}>
        {isRegister && <label>Display name<input name="displayName" value={displayName} onChange={(event) => setDisplayName(event.target.value)} autoComplete="nickname" minLength={2} maxLength={40} required placeholder="What should we call you?"/></label>}
        <label>Email address<input name="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required maxLength={254} placeholder="you@example.com"/></label>
        <label>Password<input name="password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={isRegister ? 'new-password' : 'current-password'} minLength={isRegister ? 10 : 1} maxLength={128} required placeholder={isRegister ? 'At least 10 characters' : 'Your password'}/>{isRegister && <span className="field-hint">Use at least 10 characters. No symbol gymnastics needed.</span>}</label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <Button disabled={busy}>{busy ? 'One moment…' : <>{isRegister ? 'Create account' : 'Log in'} <Icon name="arrow"/></>}</Button>
      </form>
      <p className="auth-switch">{isRegister ? 'Already have an account?' : 'New to QuizBlast?'} <Link to={isRegister ? '/login' : '/register'}>{isRegister ? 'Log in' : 'Create an account'}</Link></p>
      <p className="auth-small"><Icon name="lock" size={14}/> Your refresh session stays in a secure, HttpOnly cookie.</p>
    </div></section>;
}
