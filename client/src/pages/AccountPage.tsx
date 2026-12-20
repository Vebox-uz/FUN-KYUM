import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { ACCEPTED_IMAGE_ATTR, createPreviewUrl, formatBytes, revokePreviewUrl, uploadImage } from '../lib/images';
import { useAuth } from '../state/auth';
import { Icon } from '../components/Icon';
import { Avatar } from '../components/Media';
import { Button, PageTitle } from '../components/UI';
import { DevicesPanel, NotificationsPanel } from '../components/DevicesPanel';
import { useI18n } from '../i18n/useI18n';

const COMMON_PASSWORDS = new Set([
  'password123',
  '1234567890',
  'qwerty12345',
  'letmein123',
  'iloveyou123',
  'admin12345',
  'welcome1234'
]);

export default function AccountPage() {
  const { t } = useI18n();
  const { user, setSession, updateUser, clearSession } = useAuth();
  const navigate = useNavigate();

  // Avatar upload state
  const avatarInputId = useId();
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarStatus, setAvatarStatus] = useState('');
  const [avatarMessage, setAvatarMessage] = useState('');
  const [avatarError, setAvatarError] = useState('');
  const [avatarDragging, setAvatarDragging] = useState(false);

  // Display name state
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMessage, setProfileMessage] = useState('');
  const [profileError, setProfileError] = useState('');

  // Email change state
  const [email, setEmail] = useState(user?.email ?? '');
  const [emailPassword, setEmailPassword] = useState('');
  const [showEmailPassword, setShowEmailPassword] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailMessage, setEmailMessage] = useState('');
  const [emailError, setEmailError] = useState('');

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState('');
  const [passwordError, setPasswordError] = useState('');

  // Sessions & danger modals
  const [logoutAllOpen, setLogoutAllOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [dangerBusy, setDangerBusy] = useState(false);
  const [dangerError, setDangerError] = useState('');

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setEmail(user.email);
    }
  }, [user?.displayName, user?.email]);

  useEffect(() => () => { revokePreviewUrl(avatarPreview); }, [avatarPreview]);

  const handleAvatarFile = async (file: File | undefined) => {
    if (!file || avatarBusy) return;
    setAvatarError('');
    setAvatarMessage('');
    const preview = createPreviewUrl(file);
    revokePreviewUrl(avatarPreview);
    setAvatarPreview(preview);
    setAvatarBusy(true);
    try {
      const uploaded = await uploadImage(file, 'avatar', (stage) => {
        setAvatarStatus(stage === 'preparing' ? t('Preparing photo…') : t('Optimizing on server…'));
      });
      setAvatarStatus(t('Saving profile…'));
      const updated = await api.patchMe({ avatarUrl: uploaded.url });
      updateUser(updated);
      setAvatarMessage(`Profile photo updated (${uploaded.width}×${uploaded.height} · ${formatBytes(uploaded.bytes)}).`);
    } catch (cause) {
      setAvatarError(cause instanceof Error ? cause.message : t('Could not upload profile photo.'));
    } finally {
      revokePreviewUrl(preview);
      setAvatarPreview(null);
      setAvatarBusy(false);
      setAvatarStatus('');
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };

  const removeAvatar = async () => {
    if (!user?.avatarUrl || avatarBusy) return;
    setAvatarError('');
    setAvatarMessage('');
    setAvatarBusy(true);
    setAvatarStatus(t('Removing photo…'));
    try {
      const updated = await api.patchMe({ avatarUrl: null });
      updateUser(updated);
      setAvatarMessage(t('Profile photo removed.'));
    } catch (cause) {
      setAvatarError(cause instanceof Error ? cause.message : t('Could not remove profile photo.'));
    } finally {
      setAvatarBusy(false);
      setAvatarStatus('');
    }
  };

  const trimmedName = displayName.trim();
  const nameChanged = trimmedName !== (user?.displayName ?? '');
  const normalizedEmail = email.trim().toLowerCase();
  const emailChanged = normalizedEmail !== (user?.email ?? '').trim().toLowerCase();

  const passwordLongEnough = newPassword.length >= 10 && newPassword.length <= 128;
  const passwordNotCommon = newPassword.length === 0 || !COMMON_PASSWORDS.has(newPassword.toLowerCase());
  const passwordDifferent = newPassword.length === 0 || newPassword !== currentPassword;
  const passwordMatches = confirmPassword.length > 0 && confirmPassword === newPassword;

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    setProfileError('');
    setProfileMessage('');
    if (trimmedName.length < 2 || trimmedName.length > 40) {
      setProfileError(t('Display name must be between 2 and 40 characters.'));
      return;
    }
    setProfileBusy(true);
    try {
      const updated = await api.patchMe({ displayName: trimmedName });
      updateUser(updated);
      setProfileMessage(t('Display name updated.'));
    } catch (cause) {
      setProfileError(cause instanceof Error ? cause.message : t('Could not update display name.'));
    } finally {
      setProfileBusy(false);
    }
  };

  const saveEmail = async (event: FormEvent) => {
    event.preventDefault();
    setEmailError('');
    setEmailMessage('');
    if (!emailChanged) {
      setEmailError(t('Enter a different email address to update.'));
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setEmailError(t('Enter a valid email address.'));
      return;
    }
    if (!emailPassword) {
      setEmailError(t('Enter your current password to confirm the email change.'));
      return;
    }
    setEmailBusy(true);
    try {
      const updated = await api.patchMe({ email: normalizedEmail, currentPassword: emailPassword });
      updateUser(updated);
      setEmailPassword('');
      setEmailMessage(t('Email address updated.'));
    } catch (cause) {
      setEmailError(cause instanceof Error ? cause.message : t('Could not update email address.'));
    } finally {
      setEmailBusy(false);
    }
  };

  const savePassword = async (event: FormEvent) => {
    event.preventDefault();
    setPasswordError('');
    setPasswordMessage('');
    if (!currentPassword) {
      setPasswordError(t('Enter your current password.'));
      return;
    }
    if (!passwordLongEnough || !passwordNotCommon) {
      setPasswordError(t('Choose a password with at least 10 characters that is not commonly used.'));
      return;
    }
    if (!passwordDifferent) {
      setPasswordError(t('Your new password must be different from your current one.'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(t('New password and confirmation do not match.'));
      return;
    }
    setPasswordBusy(true);
    try {
      const session = await api.changePassword({ currentPassword, newPassword });
      setSession(session.user, session.accessToken);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordMessage(t('Password updated. All other signed-in devices were signed out.'));
    } catch (cause) {
      setPasswordError(cause instanceof Error ? cause.message : t('Could not update password.'));
    } finally {
      setPasswordBusy(false);
    }
  };

  const confirmLogoutAll = async () => {
    setDangerBusy(true);
    setDangerError('');
    try {
      await api.logoutAll();
      clearSession();
      navigate('/login');
    } catch (cause) {
      setDangerError(cause instanceof Error ? cause.message : t('Could not sign out other sessions.'));
      setLogoutAllOpen(false);
    } finally {
      setDangerBusy(false);
    }
  };

  const confirmDeleteAccount = async (event: FormEvent) => {
    event.preventDefault();
    if (deleteConfirm.trim().toUpperCase() !== 'DELETE') return;
    setDangerBusy(true);
    setDangerError('');
    try {
      await api.deleteMe();
      clearSession();
      navigate('/');
    } catch (cause) {
      setDangerError(cause instanceof Error ? cause.message : t('Could not delete your account.'));
      setDeleteOpen(false);
    } finally {
      setDangerBusy(false);
    }
  };

  return (
    <section className="settings-page account-page">
      <PageTitle
        eyebrow="YOUR ACCOUNT"
        title={t('Edit account.')}
        description={t('Update your profile name, email address, password, and active sessions.')}
        action={<Link to="/me"><Button variant="secondary">{t('My quizzes')}</Button></Link>}
      />

      <nav className="settings-subnav" aria-label={t('Settings sections')}>
        <NavLink to="/settings" end>
          <Icon name="settings" size={16} /> {t('App settings')}
        </NavLink>
        <NavLink to="/account">
          <Icon name="user" size={16} /> {t('Edit account')}
        </NavLink>
      </nav>

      {/* Profile photo */}
      <section
        className={`settings-card avatar-upload-card ${avatarDragging ? 'is-dragging' : ''}`}
        aria-labelledby="avatar-heading"
        onDragOver={(event) => { event.preventDefault(); if (!avatarBusy) setAvatarDragging(true); }}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setAvatarDragging(false); }}
        onDrop={(event) => { event.preventDefault(); setAvatarDragging(false); void handleAvatarFile(event.dataTransfer.files?.[0]); }}
      >
        <div className="avatar-upload-row">
          <div className="avatar-upload-preview">
            <Avatar
              name={trimmedName || user?.displayName || 'Q'}
              src={avatarPreview ?? user?.avatarUrl}
              className="settings-avatar settings-avatar-xl"
              decorative={false}
            />
          </div>
          <div className="avatar-upload-copy">
            <span className="eyebrow">{t('PROFILE PHOTO')}</span>
            <h2 id="avatar-heading">{t('Avatar')}</h2>
            <p className="field-hint">{t('Shown in the top bar, on quizzes you publish, and in your dashboard. Automatically cropped square and compressed on the server (max 384×384) for fast loading.')}</p>
            <div className="avatar-upload-actions">
              <input
                ref={avatarInputRef}
                id={avatarInputId}
                type="file"
                accept={ACCEPTED_IMAGE_ATTR}
                disabled={avatarBusy}
                className="sr-only-input"
                aria-label={t('Upload profile photo')}
                onChange={(event) => void handleAvatarFile(event.target.files?.[0])}
              />
              <label htmlFor={avatarInputId} className={`button button-secondary ${avatarBusy ? 'is-disabled' : ''}`}>
                <Icon name="camera" size={16} />
                {avatarBusy ? (avatarStatus || 'Uploading…') : user?.avatarUrl ? t('Change photo') : t('Upload photo')}
              </label>
              {user?.avatarUrl && (
                <Button type="button" variant="quiet" disabled={avatarBusy} onClick={() => void removeAvatar()}>
                  <Icon name="trash" size={15} /> {t('Remove')}
                </Button>
              )}
            </div>
            {avatarError && <p className="form-error" role="alert">{avatarError}</p>}
            {avatarMessage && <p className="success-message" role="status">{avatarMessage}</p>}
          </div>
        </div>
      </section>

      {/* Profile / display name */}
      <form className="settings-card stacked-form" onSubmit={(event) => void saveProfile(event)}>
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">{t('PROFILE')}</span>
            <h2>{t('Display name')}</h2>
          </div>
          <Avatar name={trimmedName || user?.displayName || 'Q'} src={user?.avatarUrl} className="settings-avatar settings-avatar-lg" />
        </div>
        <label>
          <span className="label-row">
            <span>{t('Public display name')}</span>
            <span className="char-counter">{trimmedName.length} / 40</span>
          </span>
          <input
            value={displayName}
            onChange={(event) => { setDisplayName(event.target.value); setProfileMessage(''); }}
            minLength={2}
            maxLength={40}
            autoComplete="name"
            required
          />
          <span className="field-hint">{t('Shown on quizzes you publish and on live game host screens.')}</span>
        </label>
        {profileError && <p className="form-error" role="alert">{profileError}</p>}
        {profileMessage && <p className="success-message" role="status">{profileMessage}</p>}
        <div className="form-actions-row">
          <Button disabled={profileBusy || !nameChanged}>
            {profileBusy ? t('Saving…') : t('Save display name')}
          </Button>
          {nameChanged && (
            <Button type="button" variant="quiet" onClick={() => { setDisplayName(user?.displayName ?? ''); setProfileError(''); setProfileMessage(''); }}>
              {t('Reset')}
            </Button>
          )}
        </div>
      </form>

      {/* Email address */}
      <form className="settings-card stacked-form" onSubmit={(event) => void saveEmail(event)}>
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">{t('SIGN-IN EMAIL')}</span>
            <h2>{t('Email address')}</h2>
          </div>
          <Icon name="user" size={20} className="card-head-icon" />
        </div>
        <label>
          {t('Email address')}
          <input
            type="email"
            value={email}
            onChange={(event) => { setEmail(event.target.value); setEmailMessage(''); }}
            maxLength={254}
            autoComplete="email"
            required
          />
          <span className="field-hint">{t('Used to log in. Never shown publicly on your quizzes.')}</span>
        </label>
        <label>
          {t('Current password (required to change email)')}
          <div className="password-input-wrap">
            <input
              type={showEmailPassword ? 'text' : 'password'}
              value={emailPassword}
              onChange={(event) => setEmailPassword(event.target.value)}
              autoComplete="current-password"
              placeholder={emailChanged ? t('Enter your current password') : t('Only needed when changing email')}
              disabled={!emailChanged}
            />
            <button
              type="button"
              className="password-reveal-btn"
              onClick={() => setShowEmailPassword((value) => !value)}
              aria-label={showEmailPassword ? t('Hide password') : t('Show password')}
              disabled={!emailChanged}
            >
              <Icon name={showEmailPassword ? t('eyeOff') : 'eye'} size={17} />
            </button>
          </div>
        </label>
        {emailError && <p className="form-error" role="alert">{emailError}</p>}
        {emailMessage && <p className="success-message" role="status">{emailMessage}</p>}
        <div className="form-actions-row">
          <Button disabled={emailBusy || !emailChanged}>
            {emailBusy ? t('Updating…') : t('Update email')}
          </Button>
          {emailChanged && (
            <Button type="button" variant="quiet" onClick={() => { setEmail(user?.email ?? ''); setEmailPassword(''); setEmailError(''); setEmailMessage(''); }}>
              {t('Cancel')}
            </Button>
          )}
        </div>
      </form>

      {/* Change password */}
      <form className="settings-card stacked-form" onSubmit={(event) => void savePassword(event)}>
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">{t('SECURITY')}</span>
            <h2>{t('Change password')}</h2>
          </div>
          <button
            type="button"
            className="text-toggle-btn"
            onClick={() => setShowPasswords((value) => !value)}
          >
            <Icon name={showPasswords ? t('eyeOff') : 'eye'} size={15} />
            {showPasswords ? t('Hide') : t('Show')}
          </button>
        </div>
        <label>
          {t('Current password')}
          <input
            type={showPasswords ? 'text' : 'password'}
            value={currentPassword}
            onChange={(event) => { setCurrentPassword(event.target.value); setPasswordMessage(''); }}
            autoComplete="current-password"
            required
          />
        </label>
        <div className="two-col-fields">
          <label>
            {t('New password')}
            <input
              type={showPasswords ? 'text' : 'password'}
              value={newPassword}
              onChange={(event) => { setNewPassword(event.target.value); setPasswordMessage(''); }}
              autoComplete="new-password"
              minLength={10}
              maxLength={128}
              required
            />
          </label>
          <label>
            {t('Confirm new password')}
            <input
              type={showPasswords ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(event) => { setConfirmPassword(event.target.value); setPasswordMessage(''); }}
              autoComplete="new-password"
              minLength={10}
              maxLength={128}
              required
            />
          </label>
        </div>
        <ul className="password-rules" aria-label={t('Password requirements')}>
          <li className={passwordLongEnough ? 'is-met' : ''}>
            <Icon name="check" size={14} /> {t('10–128 characters')}
          </li>
          <li className={newPassword.length > 0 && passwordNotCommon ? 'is-met' : ''}>
            <Icon name="check" size={14} /> {t('Not a commonly used password')}
          </li>
          <li className={newPassword.length > 0 && currentPassword.length > 0 && passwordDifferent ? 'is-met' : ''}>
            <Icon name="check" size={14} /> {t('Different from current password')}
          </li>
          <li className={passwordMatches ? 'is-met' : ''}>
            <Icon name="check" size={14} /> {t('Matches confirmation')}
          </li>
        </ul>
        {passwordError && <p className="form-error" role="alert">{passwordError}</p>}
        {passwordMessage && <p className="success-message" role="status">{passwordMessage}</p>}
        <div className="form-actions-row">
          <Button disabled={passwordBusy || !currentPassword || !newPassword || !confirmPassword}>
            {passwordBusy ? t('Updating…') : t('Update password')}
          </Button>
          <span className="field-hint">{t('This keeps you signed in here and signs out all other devices.')}</span>
        </div>
      </form>

      <DevicesPanel />
      <NotificationsPanel />

      {/* Privacy & sessions */}
      <section className="settings-card privacy-card">
        <div>
          <span className="eyebrow">{t('SESSIONS & PRIVACY')}</span>
          <h2>{t('Sign out everywhere')}</h2>
          <p>{t('We keep only your email, hashed password, display name, and quizzes you save. Players join live rounds with a temporary nickname, no account needed. If you used QuizBlast on a shared computer, end all active sessions right away.')}</p>
          {dangerError && <p className="form-error" role="alert" style={{ marginTop: 10 }}>{dangerError}</p>}
        </div>
        <Button type="button" variant="secondary" onClick={() => { setDangerError(''); setLogoutAllOpen(true); }} disabled={dangerBusy}>
          <Icon name="logout" size={16} /> {t('Sign out all devices')}
        </Button>
      </section>

      {/* Danger zone */}
      <section className="danger-zone">
        <div>
          <span className="eyebrow">{t('DANGER ZONE')}</span>
          <h2>{t('Delete account')}</h2>
          <p>{t('Permanently removes your account, likes, uploaded images, and personal quizzes. This cannot be undone.')}</p>
        </div>
        <Button type="button" variant="danger" onClick={() => { setDeleteConfirm(''); setDangerError(''); setDeleteOpen(true); }} disabled={dangerBusy}>
          {t('Delete account')}
        </Button>
      </section>

      {logoutAllOpen && (
        <div className="modal-backdrop" role="presentation" onClick={() => !dangerBusy && setLogoutAllOpen(false)}>
          <section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="logout-all-title" onClick={(event) => event.stopPropagation()}>
            <span className="eyebrow">{t('ACTIVE SESSIONS')}</span>
            <h2 id="logout-all-title">{t('Sign out on every device?')}</h2>
            <p>{t('All browsers and phones signed into')} <strong>{user?.email}</strong> {t('(including this one) will need to log in again.')}</p>
            <div>
              <Button type="button" variant="secondary" onClick={() => setLogoutAllOpen(false)} disabled={dangerBusy}>{t('Cancel')}</Button>
              <Button type="button" onClick={() => void confirmLogoutAll()} disabled={dangerBusy}>
                {dangerBusy ? t('Signing out…') : t('Sign out everywhere')}
              </Button>
            </div>
          </section>
        </div>
      )}

      {deleteOpen && (
        <div className="modal-backdrop" role="presentation" onClick={() => !dangerBusy && setDeleteOpen(false)}>
          <form className="confirm-modal stacked-form" role="dialog" aria-modal="true" aria-labelledby="delete-account-title" onClick={(event) => event.stopPropagation()} onSubmit={(event) => void confirmDeleteAccount(event)}>
            <div>
              <span className="eyebrow">{t('PERMANENT ACTION')}</span>
              <h2 id="delete-account-title">{t('Delete your account?')}</h2>
              <p>{t('This permanently deletes')} <strong>{user?.email}</strong>{t(', your likes, and all personal quizzes you created. Type')} <strong>{t('DELETE')}</strong> {t('below to confirm.')}</p>
            </div>
            <label>
              {t('Type DELETE to confirm')}
              <input
                value={deleteConfirm}
                onChange={(event) => setDeleteConfirm(event.target.value)}
                placeholder={t('DELETE')}
                autoFocus
                autoComplete="off"
              />
            </label>
            <div className="modal-actions">
              <Button type="button" variant="secondary" onClick={() => setDeleteOpen(false)} disabled={dangerBusy}>{t('Keep account')}</Button>
              <Button type="submit" variant="danger" disabled={dangerBusy || deleteConfirm.trim().toUpperCase() !== 'DELETE'}>
                {dangerBusy ? t('Deleting…') : t('Delete permanently')}
              </Button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
