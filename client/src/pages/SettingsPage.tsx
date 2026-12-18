import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../state/auth';
import { TEXT_SIZE_OPTIONS, usePreferences, type ThemePreference } from '../state/preferences';
import { LOCALES } from '../i18n/locales';
import { useI18n } from '../i18n/useI18n';
import { audio, AUDIO_ASSETS, MUSIC_KEYS, SFX_KEYS, type MusicMood } from '../lib/audio';
import { Icon } from '../components/Icon';
import { Avatar } from '../components/Media';
import { Button, PageTitle } from '../components/UI';

const themeChoices: ReadonlyArray<{ id: ThemePreference; label: string; hint: string }> = [
  { id: 'light', label: 'Light paper', hint: 'Warm editorial cream' },
  { id: 'dark', label: 'Dark slate', hint: 'Easy on the eyes at night' },
  { id: 'system', label: 'Match device', hint: 'Follows your OS setting' }
];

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
  const sound = useSyncExternalStore(audio.subscribe, audio.getSnapshot, audio.getSnapshot);
  const previewingHere = useRef(false);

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

      <nav className="settings-subnav" aria-label="Settings sections">
        <NavLink to="/settings" end>
          <Icon name="settings" size={16} /> App settings
        </NavLink>
        {user ? (
          <NavLink to="/account">
            <Icon name="user" size={16} /> Edit account
          </NavLink>
        ) : (
          <Link to="/login">
            <Icon name="user" size={16} /> Account (log in)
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
                <span className="eyebrow">SIGNED IN</span>
                <h2 id="settings-account-heading">{user.displayName}</h2>
                <p>{user.email}</p>
              </div>
            </div>
            <div className="settings-account-actions">
              <Link to="/me"><Button variant="secondary">My quizzes</Button></Link>
              <Link to="/account"><Button><Icon name="edit" size={16} /> Edit account</Button></Link>
            </div>
          </>
        ) : (
          <>
            <div className="settings-account-info">
              <div className="settings-avatar"><Icon name="user" size={20} /></div>
              <div>
                <span className="eyebrow">ACCOUNT</span>
                <h2 id="settings-account-heading">Not signed in yet</h2>
                <p>Appearance, text size, and sound work right away without an account. Sign in to create quizzes and edit your profile.</p>
              </div>
            </div>
            <div className="settings-account-actions">
              <Link to="/login"><Button variant="secondary">Log in</Button></Link>
              <Link to="/register"><Button>Create account <Icon name="arrow" size={16} /></Button></Link>
            </div>
          </>
        )}
      </section>

      {/* Appearance */}
      <section className="settings-card" aria-labelledby="appearance-heading">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">APPEARANCE</span>
            <h2 id="appearance-heading">Color theme</h2>
          </div>
          <span className="settings-pill">
            <Icon name={resolvedTheme === 'dark' ? 'moon' : 'sun'} size={14} />
            {resolvedTheme === 'dark' ? 'Dark active' : 'Light active'}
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
        <div className="language-choice-grid" role="radiogroup" aria-labelledby="language-heading">
          {LOCALES.map((option) => {
            const active = locale === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`language-choice ${active ? 'is-selected' : ''}`}
                onClick={() => { setLocale(option.id); audio.play('click'); }}
              >
                <span className="language-code" aria-hidden="true">{option.short}</span>
                <span className="language-copy">
                  <strong>{option.label}</strong>
                  <span>{option.english} · {option.region}</span>
                </span>
                {active && <span className="choice-check" aria-hidden="true"><Icon name="check" size={14} strokeWidth={2.5} /></span>}
              </button>
            );
          })}
        </div>
      </section>

      {/* Text size */}
      <section className="settings-card" aria-labelledby="text-size-heading">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">READABILITY</span>
            <h2 id="text-size-heading">Text size</h2>
          </div>
          <div className="text-size-stepper">
            <button
              type="button"
              className="stepper-btn"
              onClick={() => { stepTextSize(-1); audio.play('click'); }}
              disabled={textSize === 'sm'}
              aria-label="Decrease text size"
            >
              A−
            </button>
            <span className="stepper-value" aria-live="polite">{currentSize.percent}</span>
            <button
              type="button"
              className="stepper-btn"
              onClick={() => { stepTextSize(1); audio.play('click'); }}
              disabled={textSize === 'xl'}
              aria-label="Increase text size"
            >
              A+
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
                <span className="size-choice-glyph" style={{ fontSize: `${Math.round(16 * option.scale)}px` }} aria-hidden="true">Aa</span>
                <strong>{option.label}</strong>
                <span>{option.percent}</span>
              </button>
            );
          })}
        </div>
        <div className="text-size-preview" aria-label="Live text size preview">
          <span className="eyebrow">LIVE PREVIEW · {currentSize.label.toUpperCase()}</span>
          <strong>Which planet has the brightest ring system in our solar system?</strong>
          <p>Buttons, labels, quiz cards, and the quiz creator all scale together smoothly using this setting.</p>
        </div>
      </section>

      {/* Sound & music */}
      <section className="settings-card" aria-labelledby="sound-heading">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">AUDIO</span>
            <h2 id="sound-heading">Sounds & background music</h2>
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
            <span>{sound.enabled ? 'Sound on' : 'Muted'}</span>
          </button>
        </div>

        <div className={`sound-settings-group ${!sound.enabled ? 'is-muted' : ''}`}>
          <div className="sound-control-block">
            <div className="sound-control-head">
              <div>
                <strong>Sound effects</strong>
                <span>Clicks, countdown ticks, right/wrong chimes, streaks, and podium fanfare.</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={sound.sfxEnabled}
                aria-label="Toggle sound effects"
                className={`toggle-switch toggle-switch-sm ${sound.sfxEnabled ? 'is-on' : ''}`}
                onClick={() => audio.setSfxEnabled(!sound.sfxEnabled)}
              >
                <span className="toggle-track"><span className="toggle-thumb" /></span>
              </button>
            </div>
            <label className="sound-range-label">
              <span>Effects volume</span>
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
                <strong>Background music</strong>
                <span>Gentle looping tracks in the waiting lobby and lively rounds.</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={sound.musicEnabled}
                aria-label="Toggle background music"
                className={`toggle-switch toggle-switch-sm ${sound.musicEnabled ? 'is-on' : ''}`}
                onClick={() => audio.setMusicEnabled(!sound.musicEnabled)}
              >
                <span className="toggle-track"><span className="toggle-thumb" /></span>
              </button>
            </div>
            <label className="sound-range-label">
              <span>Music volume</span>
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
                      <strong>{asset.label} music</strong>
                      <span>{loading ? 'Loading once…' : asset.detail}</span>
                    </span>
                    <span className="music-track-status">{playing ? 'Playing' : 'Preview'}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="sound-cache-bar">
            <div className="sound-cache-info">
              <Icon name="info" size={16} />
              <span>
                <strong>{sound.cachedCount} of {sound.totalCount}</strong> audio files cached on this device. Each file is downloaded once and reused across games.
              </span>
            </div>
            <Button
              type="button"
              variant="secondary"
              disabled={sound.preloading || allCached}
              onClick={() => void audio.preloadAll()}
            >
              <Icon name={allCached ? 'check' : 'download'} size={16} />
              {allCached ? 'All cached' : sound.preloading ? 'Caching…' : 'Cache all audio'}
            </Button>
          </div>
          <p className="field-hint sound-credits">
            Public-domain (CC0 1.0) sound effects by Kenney (kenney.nl) and looping tracks by Juhani Junkala &amp; BenjaTheMaker via OpenGameArt.
          </p>
        </div>
      </section>
    </section>
  );
}
