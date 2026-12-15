import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../state/auth';
import { Icon } from '../components/Icon';
import { Button, PageTitle } from '../components/UI';

export default function SettingsPage() {
  const user = useAuth((state) => state.user);
  const updateUser = useAuth((state) => state.updateUser);
  const clearSession = useAuth((state) => state.clearSession);
  const navigate = useNavigate();
  const [name, setName] = useState(user?.displayName ?? '');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setMessage(''); setError('');
    try { const next = await api.patchMe({ displayName: name.trim() }); updateUser({ ...(user ?? next), displayName: next.displayName }); setMessage('Your display name has been updated.'); }
    catch (cause) { setError(cause instanceof ApiError ? cause.message : 'Could not update your settings.'); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm('Delete your account and personal data? This cannot be undone.')) return;
    try { await api.deleteMe(); clearSession(); navigate('/', { replace: true }); }
    catch { setError('Account deletion could not be completed. Please try again.'); }
  };
  return <section className="settings-page"><PageTitle eyebrow="YOUR ACCOUNT" title="Settings" description="Small details, handled with care."/>
    <form className="settings-card stacked-form" onSubmit={(event) => void save(event)}><div className="settings-card-head"><div><span className="eyebrow">PROFILE</span><h2>How you show up</h2></div><span className="settings-avatar">{name.trim().slice(0, 1).toUpperCase() || 'Q'}</span></div><label>Display name<input value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={40} required/></label><label>Email address<input value={user?.email ?? ''} readOnly aria-readonly="true"/><span className="field-hint">Email changes are currently managed by account support.</span></label>{message && <p className="success-message">{message}</p>}{error && <p className="form-error" role="alert">{error}</p>}<Button disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</Button></form>
    <section className="settings-card privacy-card"><div><span className="eyebrow">PRIVACY</span><h2>Keep it yours</h2><p>Anonymous game players aren’t asked for account details. Your account is only used to manage quizzes and likes.</p></div><Icon name="lock" size={24}/></section>
    <section className="danger-zone"><div><span className="eyebrow">ACCOUNT REMOVAL</span><h2>Delete your account</h2><p>Your profile and authored quizzes will be removed. This cannot be undone.</p></div><Button variant="danger" onClick={() => void remove()}>Delete account <Icon name="trash"/></Button></section>
  </section>;
}
