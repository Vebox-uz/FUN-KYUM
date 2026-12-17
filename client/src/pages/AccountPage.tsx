import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { ACCEPTED_IMAGE_ATTR, createPreviewUrl, formatBytes, revokePreviewUrl, uploadImage } from '../lib/images';
import { useAuth } from '../state/auth';
import { Icon } from '../components/Icon';
import { Avatar } from '../components/Media';
import { Button, PageTitle } from '../components/UI';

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
        setAvatarStatus(stage === 'preparing' ? 'Preparing photo…' : 'Optimizing on server…');
      });
      setAvatarStatus('Saving profile…');
      const updated = await api.patchMe({ avatarUrl: uploaded.url });
      updateUser(updated);
      setAvatarMessage(`Profile photo updated (${uploaded.width}×${uploaded.height} · ${formatBytes(uploaded.bytes)}).`);
    } catch (cause) {
      setAvatarError(cause instanceof Error ? cause.message : 'Could not upload profile photo.');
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
    setAvatarStatus('Removing photo…');
    try {
      const updated = await api.patchMe({ avatarUrl: null });
      updateUser(updated);
      setAvatarMessage('Profile photo removed.');
    } catch (cause) {
      setAvatarError(cause instanceof Error ? cause.message : 'Could not remove profile photo.');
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
      setProfileError('Display name must be between 2 and 40 characters.');
      return;
    }
    setProfileBusy(true);
    try {
      const updated = await api.patchMe({ displayName: trimmedName });
      updateUser(updated);
      setProfileMessage('Display name updated.');
    } catch (cause) {
      setProfileError(cause instanceof Error ? cause.message : 'Could not update display name.');
    } finally {
      setProfileBusy(false);
    }
  };

  const saveEmail = async (event: FormEvent) => {
    event.preventDefault();
    setEmailError('');
    setEmailMessage('');
    if (!emailChanged) {
      setEmailError('Enter a different email address to update.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setEmailError('Enter a valid email address.');
      return;
    }
    if (!emailPassword) {
      setEmailError('Enter your current password to confirm the email change.');
      return;
    }
    setEmailBusy(true);
    try {
      const updated = await api.patchMe({ email: normalizedEmail, currentPassword: emailPassword });
      updateUser(updated);
      setEmailPassword('');
      setEmailMessage('Email address updated.');
    } catch (cause) {
      setEmailError(cause instanceof Error ? cause.message : 'Could not update email address.');
    } finally {
      setEmailBusy(false);
    }
  };

  const savePassword = async (event: FormEvent) => {
    event.preventDefault();
    setPasswordError('');
    setPasswordMessage('');
    if (!currentPassword) {
      setPasswordError('Enter your current password.');
      return;
    }
    if (!passwordLongEnough || !passwordNotCommon) {
      setPasswordError('Choose a password with at least 10 characters that is not commonly used.');
      return;
    }
    if (!passwordDifferent) {
      setPasswordError('Your new password must be different from your current one.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }
    setPasswordBusy(true);
    try {
      const session = await api.changePassword({ currentPassword, newPassword });
      setSession(session.user, session.accessToken);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordMessage('Password updated. All other signed-in devices were signed out.');
    } catch (cause) {
      setPasswordError(cause instanceof Error ? cause.message : 'Could not update password.');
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
      setDangerError(cause instanceof Error ? cause.message : 'Could not sign out other sessions.');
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
      setDangerError(cause instanceof Error ? cause.message : 'Could not delete your account.');
      setDeleteOpen(false);
    } finally {
      setDangerBusy(false);
    }
  };

  return (
    <section className="settings-page account-page">
      <PageTitle
        eyebrow="YOUR ACCOUNT"
        title="Edit account."
        description="Update your profile name, email address, password, and active sessions."
        action={<Link to="/me"><Button variant="secondary">My quizzes</Button></Link>}
      />

      <nav className="settings-subnav" aria-label="Settings sections">
        <NavLink to="/settings" end>
          <Icon name="settings" size={16} /> App settings
        </NavLink>
        <NavLink to="/account">
          <Icon name="user" size={16} /> Edit account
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
            <span className="eyebrow">PROFILE PHOTO</span>
            <h2 id="avatar-heading">Avatar</h2>
            <p className="field-hint">Shown in the top bar, on quizzes you publish, and in your dashboard. Automatically cropped square and compressed on the server (max 384×384) for fast loading.</p>
            <div className="avatar-upload-actions">
              <input
                ref={avatarInputRef}
                id={avatarInputId}
                type="file"
                accept={ACCEPTED_IMAGE_ATTR}
                disabled={avatarBusy}
                className="sr-only-input"
                aria-label="Upload profile photo"
                onChange={(event) => void handleAvatarFile(event.target.files?.[0])}
              />
              <label htmlFor={avatarInputId} className={`button button-secondary ${avatarBusy ? 'is-disabled' : ''}`}>
                <Icon name="camera" size={16} />
                {avatarBusy ? (avatarStatus || 'Uploading…') : user?.avatarUrl ? 'Change photo' : 'Upload photo'}
              </label>
              {user?.avatarUrl && (
                <Button type="button" variant="quiet" disabled={avatarBusy} onClick={() => void removeAvatar()}>
                  <Icon name="trash" size={15} /> Remove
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
            <span className="eyebrow">PROFILE</span>
            <h2>Display name</h2>
          </div>
          <Avatar name={trimmedName || user?.displayName || 'Q'} src={user?.avatarUrl} className="settings-avatar settings-avatar-lg" />
        </div>
        <label>
          <span className="label-row">
            <span>Public display name</span>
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
          <span className="field-hint">Shown on quizzes you publish and on live game host screens.</span>
        </label>
        {profileError && <p className="form-error" role="alert">{profileError}</p>}
        {profileMessage && <p className="success-message" role="status">{profileMessage}</p>}
        <div className="form-actions-row">
          <Button disabled={profileBusy || !nameChanged}>
            {profileBusy ? 'Saving…' : 'Save display name'}
          </Button>
          {nameChanged && (
            <Button type="button" variant="quiet" onClick={() => { setDisplayName(user?.displayName ?? ''); setProfileError(''); setProfileMessage(''); }}>
              Reset
            </Button>
          )}
        </div>
      </form>

      {/* Email address */}
      <form className="settings-card stacked-form" onSubmit={(event) => void saveEmail(event)}>
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">SIGN-IN EMAIL</span>
            <h2>Email address</h2>
          </div>
          <Icon name="user" size={20} className="card-head-icon" />
        </div>
        <label>
          Email address
          <input
            type="email"
            value={email}
            onChange={(event) => { setEmail(event.target.value); setEmailMessage(''); }}
            maxLength={254}
            autoComplete="email"
            required
          />
          <span className="field-hint">Used to log in. Never shown publicly on your quizzes.</span>
        </label>
        <label>
          Current password (required to change email)
          <div className="password-input-wrap">
            <input
              type={showEmailPassword ? 'text' : 'password'}
              value={emailPassword}
              onChange={(event) => setEmailPassword(event.target.value)}
              autoComplete="current-password"
              placeholder={emailChanged ? 'Enter your current password' : 'Only needed when changing email'}
              disabled={!emailChanged}
            />
            <button
              type="button"
              className="password-reveal-btn"
              onClick={() => setShowEmailPassword((value) => !value)}
              aria-label={showEmailPassword ? 'Hide password' : 'Show password'}
              disabled={!emailChanged}
            >
              <Icon name={showEmailPassword ? 'eyeOff' : 'eye'} size={17} />
            </button>
          </div>
        </label>
        {emailError && <p className="form-error" role="alert">{emailError}</p>}
        {emailMessage && <p className="success-message" role="status">{emailMessage}</p>}
        <div className="form-actions-row">
          <Button disabled={emailBusy || !emailChanged}>
            {emailBusy ? 'Updating…' : 'Update email'}
          </Button>
          {emailChanged && (
            <Button type="button" variant="quiet" onClick={() => { setEmail(user?.email ?? ''); setEmailPassword(''); setEmailError(''); setEmailMessage(''); }}>
              Cancel
            </Button>
          )}
        </div>
      </form>

      {/* Change password */}
      <form className="settings-card stacked-form" onSubmit={(event) => void savePassword(event)}>
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">SECURITY</span>
            <h2>Change password</h2>
          </div>
          <button
            type="button"
            className="text-toggle-btn"
            onClick={() => setShowPasswords((value) => !value)}
          >
            <Icon name={showPasswords ? 'eyeOff' : 'eye'} size={15} />
            {showPasswords ? 'Hide' : 'Show'}
          </button>
        </div>
        <label>
          Current password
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
            New password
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
            Confirm new password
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
        <ul className="password-rules" aria-label="Password requirements">
          <li className={passwordLongEnough ? 'is-met' : ''}>
            <Icon name="check" size={14} /> 10–128 characters
          </li>
          <li className={newPassword.length > 0 && passwordNotCommon ? 'is-met' : ''}>
            <Icon name="check" size={14} /> Not a commonly used password
          </li>
          <li className={newPassword.length > 0 && currentPassword.length > 0 && passwordDifferent ? 'is-met' : ''}>
            <Icon name="check" size={14} /> Different from current password
          </li>
          <li className={passwordMatches ? 'is-met' : ''}>
            <Icon name="check" size={14} /> Matches confirmation
          </li>
        </ul>
        {passwordError && <p className="form-error" role="alert">{passwordError}</p>}
        {passwordMessage && <p className="success-message" role="status">{passwordMessage}</p>}
        <div className="form-actions-row">
          <Button disabled={passwordBusy || !currentPassword || !newPassword || !confirmPassword}>
            {passwordBusy ? 'Updating…' : 'Update password'}
          </Button>
          <span className="field-hint">This keeps you signed in here and signs out all other devices.</span>
        </div>
      </form>

      {/* Privacy & sessions */}
      <section className="settings-card privacy-card">
        <div>
          <span className="eyebrow">SESSIONS & PRIVACY</span>
          <h2>Sign out everywhere</h2>
          <p>We keep only your email, hashed password, display name, and quizzes you save. Players join live rounds with a temporary nickname — no account needed. If you used QuizBlast on a shared computer, end all active sessions right away.</p>
          {dangerError && <p className="form-error" role="alert" style={{ marginTop: 10 }}>{dangerError}</p>}
        </div>
        <Button type="button" variant="secondary" onClick={() => { setDangerError(''); setLogoutAllOpen(true); }} disabled={dangerBusy}>
          <Icon name="logout" size={16} /> Sign out all devices
        </Button>
      </section>

      {/* Danger zone */}
      <section className="danger-zone">
        <div>
          <span className="eyebrow">DANGER ZONE</span>
          <h2>Delete account</h2>
          <p>Permanently removes your account, likes, uploaded images, and personal quizzes. This cannot be undone.</p>
        </div>
        <Button type="button" variant="danger" onClick={() => { setDeleteConfirm(''); setDangerError(''); setDeleteOpen(true); }} disabled={dangerBusy}>
          Delete account
        </Button>
      </section>

      {logoutAllOpen && (
        <div className="modal-backdrop" role="presentation" onClick={() => !dangerBusy && setLogoutAllOpen(false)}>
          <section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="logout-all-title" onClick={(event) => event.stopPropagation()}>
            <span className="eyebrow">ACTIVE SESSIONS</span>
            <h2 id="logout-all-title">Sign out on every device?</h2>
            <p>All browsers and phones signed into <strong>{user?.email}</strong> — including this one — will need to log in again.</p>
            <div>
              <Button type="button" variant="secondary" onClick={() => setLogoutAllOpen(false)} disabled={dangerBusy}>Cancel</Button>
              <Button type="button" onClick={() => void confirmLogoutAll()} disabled={dangerBusy}>
                {dangerBusy ? 'Signing out…' : 'Sign out everywhere'}
              </Button>
            </div>
          </section>
        </div>
      )}

      {deleteOpen && (
        <div className="modal-backdrop" role="presentation" onClick={() => !dangerBusy && setDeleteOpen(false)}>
          <form className="confirm-modal stacked-form" role="dialog" aria-modal="true" aria-labelledby="delete-account-title" onClick={(event) => event.stopPropagation()} onSubmit={(event) => void confirmDeleteAccount(event)}>
            <div>
              <span className="eyebrow">PERMANENT ACTION</span>
              <h2 id="delete-account-title">Delete your account?</h2>
              <p>This permanently deletes <strong>{user?.email}</strong>, your likes, and all personal quizzes you created. Type <strong>DELETE</strong> below to confirm.</p>
            </div>
            <label>
              Type DELETE to confirm
              <input
                value={deleteConfirm}
                onChange={(event) => setDeleteConfirm(event.target.value)}
                placeholder="DELETE"
                autoFocus
                autoComplete="off"
              />
            </label>
            <div className="modal-actions">
              <Button type="button" variant="secondary" onClick={() => setDeleteOpen(false)} disabled={dangerBusy}>Keep account</Button>
              <Button type="submit" variant="danger" disabled={dangerBusy || deleteConfirm.trim().toUpperCase() !== 'DELETE'}>
                {dangerBusy ? 'Deleting…' : 'Delete permanently'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
