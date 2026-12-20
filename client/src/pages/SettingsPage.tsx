import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../state/auth';
import { TEXT_SIZE_OPTIONS, usePreferences, type ThemePreference } from '../state/preferences';
import { LOCALES } from '../i18n/locales';
import { useI18n, type Translate } from '../i18n/useI18n';
import { getLocalePackState, loadLocalePackList, refreshLocalePack, subscribeLocalePack } from '../i18n/localePack';
import { audio, AUDIO_ASSETS, MUSIC_KEYS, SFX_KEYS, type MusicMood } from '../lib/audio';
import { Icon } from '../components/Icon';
import { Avatar } from '../components/Media';
import { Button, PageTitle } from '../components/UI';

function buildThemeChoices(t: Translate): ReadonlyArray<{ id: ThemePreference; label: string; hint: string }> {
  return [
    { id: 'light', label: t('Light paper'), hint: t('Warm editorial cream') },
    { id: 'dark', label: t('Dark slate'), hint: t('Easy on the eyes at night') },
    { id: 'system', label: t('Match device'), hint: t('Follows your OS setting') }
  ];
}

export default function SettingsPage() {
  const user = useAuth((state) => state.user);
  const theme = usePreferences((state) => state.theme);
  const resolvedTheme = usePreferences((state) => state.resolvedTheme);
  const textSize = usePreferences((state) => state.textSize);
  const setTheme = usePreferences((state) => state.setTheme);
  const setTextSize = usePreferences((state) => state.setTextSize);
  const stepTextSize = usePreferences((state) => state.stepTextSize);
  const locale = usePreferences((state) => state.locale);
  const setLocale = usePreferences((state) => state.setLocale);
  const { t } = useI18n();
  const themeChoices = buildThemeChoices(t);
  const sound = useSyncExternalStore(audio.subscribe, audio.getSnapshot, audio.getSnapshot);
  const packState = useSyncExternalStore(subscribeLocalePack, getLocalePackState, getLocalePackState);
  const previewingHere = useRef(false);

  useEffect(() => {
    if (!packState.availableLoaded) void loadLocalePackList();
  }, [packState.availableLoaded]);

  useEffect(() => () => {
    if (previewingHere.current) {
      audio.stopMusic();
    }
  }, []);

  const currentSize = TEXT_SIZE_OPTIONS.find((item) => item.id === textSize) ?? TEXT_SIZE_OPTIONS[1];
  const allCached = sound.cachedCount >= sound.totalCount;

  const toggleMusic = async (mood: MusicMood) => {
    const stopping = sound.activeMusic === mood || sound.loadingMusic === mood;
    previewingHere.current = !stopping;
    await audio.toggleMusicPreview(mood);
  };

  return (
    <section className="settings-page">
      <PageTitle
        eyebrow={t('settings.eyebrow')}
        title={t('settings.title')}
        description={t('settings.description')}
      />

      <nav className="settings-subnav" aria-label={t('Settings sections')}>
        <NavLink to="/settings" end>
          <Icon name="settings" size={16} /> {t('App settings')}
        </NavLink>
        {user ? (
          <NavLink to="/account">
            <Icon name="user" size={16} /> {t('Edit account')}
          </NavLink>
        ) : (
          <Link to="/login">
            <Icon name="user" size={16} /> {t('Account (log in)')}
          </Link>
        )}
      </nav>

      {/* Account shortcut card */}
      <section className="settings-card settings-account-banner" aria-labelledby="settings-account-heading">
        {user ? (
          <>
            <div className="settings-account-info">
              <Avatar name={user.displayName} src={user.avatarUrl} className="settings-avatar" />
              <div>
                <span className="eyebrow">{t('SIGNED IN')}</span>
                <h2 id="settings-account-heading">{user.displayName}</h2>
                <p>{user.email}</p>
              </div>
            </div>
            <div className="settings-account-actions">
              <Link to="/me"><Button variant="secondary">{t('My quizzes')}</Button></Link>
              <Link to="/account"><Button><Icon name="edit" size={16} /> {t('Edit account')}</Button></Link>
            </div>
          </>
        ) : (
          <>
            <div className="settings-account-info">
              <div className="settings-avatar"><Icon name="user" size={20} /></div>
              <div>
                <span className="eyebrow">{t('ACCOUNT')}</span>
                <h2 id="settings-account-heading">{t('Not signed in yet')}</h2>
                <p>{t('Appearance, text size, and sound work right away without an account. Sign in to create quizzes and edit your profile.')}</p>
              </div>
            </div>
            <div className="settings-account-actions">
              <Link to="/login"><Button variant="secondary">{t('Log in')}</Button></Link>
              <Link to="/register"><Button>{t('Create account')} <Icon name="arrow" size={16} /></Button></Link>
            </div>
          </>
        )}
      </section>

      {/* Appearance */}
      <section className="settings-card" aria-labelledby="appearance-heading">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">{t('APPEARANCE')}</span>
            <h2 id="appearance-heading">{t('Color theme')}</h2>
          </div>
          <span className="settings-pill">
            <Icon name={resolvedTheme === 'dark' ? 'moon' : 'sun'} size={14} />
            {resolvedTheme === 'dark' ? t('Dark active') : t('Light active')}
          </span>
        </div>
        <div className="theme-choice-grid" role="radiogroup" aria-labelledby="appearance-heading">
          {themeChoices.map((choice) => {
            const active = theme === choice.id;
            return (
              <button
                key={choice.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`theme-choice-card ${active ? 'is-selected' : ''}`}
                onClick={() => { setTheme(choice.id); audio.play('click'); }}
              >
                <span className={`theme-window-preview theme-window-${choice.id}`} aria-hidden="true">
                  <span className="tw-bar"><i /><i /><i /></span>
                  <span className="tw-body">
                    <span className="tw-line tw-line-lg" />
                    <span className="tw-line tw-line-sm" />
                    <span className="tw-accent" />
                  </span>
                </span>
                <strong>{choice.label}</strong>
                <span>{choice.hint}</span>
                {active && <span className="choice-check" aria-hidden="true"><Icon name="check" size={14} strokeWidth={2.5} /></span>}
              </button>
            );
          })}
        </div>
      </section>

      {/* Language */}
      <section className="settings-card" aria-labelledby="language-heading">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">{t('settings.languageEyebrow')}</span>
            <h2 id="language-heading">{t('settings.languageTitle')}</h2>
          </div>
          <span className="settings-pill">
            <Icon name="globe" size={14} />
            {LOCALES.find((item) => item.id === locale)?.label ?? 'English'}
          </span>
        </div>
        <p className="settings-card-lede">{t('settings.languageHint')}</p>
        <p className="field-hint language-pack-note">
          <Icon name="globe" size={14} /> {t('English is built in. Every other language is downloaded once from the server and cached on this device, so the app starts lighter.')}
        </p>
        <div className="language-choice-grid" role="radiogroup" aria-labelledby="language-heading">
          {LOCALES.map((option) => {
            const active = locale === option.id;
            const packStatus = option.id === 'en' ? 'ready' : packState.status[option.id] ?? 'idle';
            const loadingThis = packStatus === 'loading' || (active && packState.loading);
            const failed = packStatus === 'error' && active;
            const note = option.id === 'en'
              ? t('Built into the app')
              : loadingThis
                ? t('Downloading language…')
                : packStatus === 'cached'
                  ? t('Saved on this device')
                  : packStatus === 'ready'
                    ? t('Downloaded and saved on this device')
                    : failed
                      ? t('Could not download. Check your connection.')
                      : t('Downloaded on demand from the server');
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
                aria-busy={loadingThis}
                className={`language-choice ${active ? 'is-selected' : ''} ${loadingThis ? 'is-loading' : ''} ${failed ? 'is-error' : ''}`}
                onClick={() => { setLocale(option.id); audio.play('click'); }}
              >
                <span className="language-code" aria-hidden="true">{option.short}</span>
                <span className="language-copy">
                  <strong>{t(option.label)}</strong>
                  <span>{option.english} · {option.region}</span>
                  <span className="language-pack-status">{note}</span>
                </span>
                {loadingThis
                  ? <span className="language-pack-spinner" aria-hidden="true" />
                  : active && <span className="choice-check" aria-hidden="true"><Icon name="check" size={14} strokeWidth={2.5} /></span>}
              </button>
            );
          })}
        </div>
        {packState.error && (
          <p className="form-error language-pack-error" role="alert">
            {t('That language could not be downloaded right now. English is shown until it arrives.')}{' '}
            <button type="button" className="link-button" onClick={() => { void refreshLocalePack(locale).then((ok) => { if (!ok) void loadLocalePackList(); }); }}>
              {t('Try again')}
            </button>
          </p>
        )}
      </section>

      {/* Text size */}
      <section className="settings-card" aria-labelledby="text-size-heading">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">{t('READABILITY')}</span>
            <h2 id="text-size-heading">{t('Text size')}</h2>
          </div>
          <div className="text-size-stepper">
            <button
              type="button"
              className="stepper-btn"
              onClick={() => { stepTextSize(-1); audio.play('click'); }}
              disabled={textSize === 'sm'}
              aria-label={t('Decrease text size')}
            >
              {t('A−')}
            </button>
            <span className="stepper-value" aria-live="polite">{currentSize.percent}</span>
            <button
              type="button"
              className="stepper-btn"
              onClick={() => { stepTextSize(1); audio.play('click'); }}
              disabled={textSize === 'xl'}
              aria-label={t('Increase text size')}
            >
              {t('A+')}
            </button>
          </div>
        </div>
        <div className="size-choice-grid" role="radiogroup" aria-labelledby="text-size-heading">
          {TEXT_SIZE_OPTIONS.map((option) => {
            const active = textSize === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`size-choice-btn ${active ? 'is-selected' : ''}`}
                onClick={() => { setTextSize(option.id); audio.play('click'); }}
              >
                <span className="size-choice-glyph" style={{ fontSize: `${Math.round(16 * option.scale)}px` }} aria-hidden="true">{t('Aa')}</span>
                <strong>{t(option.label)}</strong>
                <span>{option.percent}</span>
              </button>
            );
          })}
        </div>
        <div className="text-size-preview" aria-label={t('Live text size preview')}>
          <span className="eyebrow">{t('LIVE PREVIEW ·')} {t(currentSize.label).toUpperCase()}</span>
          <strong>{t('Which planet has the brightest ring system in our solar system?')}</strong>
          <p>{t('Buttons, labels, quiz cards, and the quiz creator all scale together smoothly using this setting.')}</p>
        </div>
      </section>

      {/* Sound & music */}
      <section className="settings-card" aria-labelledby="sound-heading">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">{t('AUDIO')}</span>
            <h2 id="sound-heading">{t('Sounds & background music')}</h2>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={sound.enabled}
            className={`toggle-switch ${sound.enabled ? 'is-on' : ''}`}
            onClick={async () => {
              await audio.unlock();
              audio.setEnabled(!sound.enabled);
              if (!sound.enabled) audio.play('click');
            }}
          >
            <span className="toggle-track"><span className="toggle-thumb" /></span>
            <span>{sound.enabled ? t('Sound on') : t('Muted')}</span>
          </button>
        </div>

        <div className={`sound-settings-group ${!sound.enabled ? 'is-muted' : ''}`}>
          <div className="sound-control-block">
            <div className="sound-control-head">
              <div>
                <strong>{t('Sound effects')}</strong>
                <span>{t('Clicks, countdown ticks, right/wrong chimes, streaks, and podium fanfare.')}</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={sound.sfxEnabled}
                aria-label={t('Toggle sound effects')}
                className={`toggle-switch toggle-switch-sm ${sound.sfxEnabled ? 'is-on' : ''}`}
                onClick={() => audio.setSfxEnabled(!sound.sfxEnabled)}
              >
                <span className="toggle-track"><span className="toggle-thumb" /></span>
              </button>
            </div>
            <label className="sound-range-label">
              <span>{t('Effects volume')}</span>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={sound.sfxVolume}
                onChange={(event) => audio.setSfxVolume(Number(event.target.value))}
              />
              <strong>{Math.round(sound.sfxVolume * 100)}%</strong>
            </label>
            <div className="sound-sample-grid">
              {SFX_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  className="sound-sample-btn"
                  onClick={() => void audio.previewEffect(key)}
                >
                  <Icon name="play" size={14} />
                  <span>{AUDIO_ASSETS[key].label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="sound-control-block">
            <div className="sound-control-head">
              <div>
                <strong>{t('Background music')}</strong>
                <span>{t('Gentle looping tracks in the waiting lobby and lively rounds.')}</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={sound.musicEnabled}
                aria-label={t('Toggle background music')}
                className={`toggle-switch toggle-switch-sm ${sound.musicEnabled ? 'is-on' : ''}`}
                onClick={() => audio.setMusicEnabled(!sound.musicEnabled)}
              >
                <span className="toggle-track"><span className="toggle-thumb" /></span>
              </button>
            </div>
            <label className="sound-range-label">
              <span>{t('Music volume')}</span>
              <input
                type="range"
                min="0"
                max="1"
                step="0.02"
                value={sound.musicVolume}
                onChange={(event) => audio.setMusicVolume(Number(event.target.value))}
              />
              <strong>{Math.round(sound.musicVolume * 100)}%</strong>
            </label>
            <div className="music-track-list">
              {MUSIC_KEYS.map((mood) => {
                const asset = AUDIO_ASSETS[mood];
                const playing = sound.activeMusic === mood;
                const loading = sound.loadingMusic === mood;
                return (
                  <button
                    key={mood}
                    type="button"
                    className={`music-track-btn ${playing ? 'is-playing' : ''}`}
                    onClick={() => void toggleMusic(mood)}
                  >
                    <span className="music-track-icon">
                      <Icon name={playing ? 'pause' : 'play'} size={15} />
                    </span>
                    <span className="music-track-copy">
                      <strong>{asset.label} {t('music')}</strong>
                      <span>{loading ? t('Loading once…') : asset.detail}</span>
                    </span>
                    <span className="music-track-status">{playing ? t('Playing') : t('Preview')}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="sound-cache-bar">
            <div className="sound-cache-info">
              <Icon name="info" size={16} />
              <span>
                <strong>{sound.cachedCount} {t('of')} {sound.totalCount}</strong> {t('audio files cached on this device. Each file is downloaded once and reused across games.')}
              </span>
            </div>
            <Button
              type="button"
              variant="secondary"
              disabled={sound.preloading || allCached}
              onClick={() => void audio.preloadAll()}
            >
              <Icon name={allCached ? 'check' : 'download'} size={16} />
              {allCached ? t('All cached') : sound.preloading ? t('Caching…') : t('Cache all audio')}
            </Button>
          </div>
          <p className="field-hint sound-credits">
            {t('Public-domain (CC0 1.0) sound effects by Kenney (kenney.nl) and looping tracks by Juhani Junkala &amp; BenjaTheMaker via OpenGameArt.')}
          </p>
        </div>
      </section>
    </section>
  );
}
