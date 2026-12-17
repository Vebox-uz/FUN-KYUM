import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { audio, MUSIC_KEYS, AUDIO_ASSETS } from '../lib/audio';
import { Icon } from './Icon';

export function AudioControl() {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const settings = useSyncExternalStore(audio.subscribe, audio.getSnapshot, audio.getSnapshot);

  useEffect(() => {
    const unlock = () => { void audio.unlock(); };
    const visibility = () => { audio.handleVisibilityChange(document.hidden); };
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true });
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrapRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const toggleMaster = async () => {
    await audio.unlock();
    const enabled = !settings.enabled;
    audio.setEnabled(enabled);
    if (enabled) audio.play('click');
  };

  return (
    <div className="audio-control-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`icon-button audio-toggle ${settings.enabled ? '' : 'audio-muted'}`}
        onClick={() => { void toggleMaster(); }}
        aria-label={settings.enabled ? 'Mute audio' : 'Enable audio'}
        aria-pressed={settings.enabled}
      >
        <Icon name="volume" size={18} />
        {!settings.enabled && <span className="mute-slash" />}
      </button>
      <button
        type="button"
        className="audio-settings-link"
        onClick={() => setOpen((value) => !value)}
        aria-label="Audio settings"
        aria-expanded={open}
      >
        <span>Sound</span>
      </button>
      {open && (
        <section className="audio-popover" aria-label="Sound settings">
          <div className="audio-popover-head">
            <div>
              <span className="eyebrow">SOUND CHECK</span>
              <strong>Make it feel right.</strong>
            </div>
            <button type="button" className="icon-button" onClick={() => setOpen(false)} aria-label="Close audio settings">
              <Icon name="close" size={17} />
            </button>
          </div>

          <div className="audio-popover-channel">
            <div className="audio-channel-top">
              <span>Effects</span>
              <div className="audio-channel-actions">
                <button type="button" className="audio-chip-btn" onClick={() => void audio.previewEffect('correct')}>Test</button>
                <button
                  type="button"
                  className={`audio-chip-btn ${settings.sfxEnabled && settings.enabled ? 'is-on' : ''}`}
                  aria-pressed={settings.sfxEnabled}
                  onClick={() => audio.setSfxEnabled(!settings.sfxEnabled)}
                >
                  {settings.sfxEnabled ? 'On' : 'Off'}
                </button>
              </div>
            </div>
            <label className="audio-slider-row">
              <input
                type="range"
                aria-label="Effects volume"
                min="0"
                max="1"
                step="0.05"
                value={settings.sfxVolume}
                onChange={(event) => audio.setSfxVolume(Number(event.target.value))}
              />
              <strong>{Math.round(settings.sfxVolume * 100)}%</strong>
            </label>
          </div>

          <div className="audio-popover-channel">
            <div className="audio-channel-top">
              <span>Music</span>
              <button
                type="button"
                className={`audio-chip-btn ${settings.musicEnabled && settings.enabled ? 'is-on' : ''}`}
                aria-pressed={settings.musicEnabled}
                onClick={() => audio.setMusicEnabled(!settings.musicEnabled)}
              >
                {settings.musicEnabled ? 'On' : 'Off'}
              </button>
            </div>
            <label className="audio-slider-row">
              <input
                type="range"
                aria-label="Music volume"
                min="0"
                max="1"
                step="0.02"
                value={settings.musicVolume}
                onChange={(event) => audio.setMusicVolume(Number(event.target.value))}
              />
              <strong>{Math.round(settings.musicVolume * 100)}%</strong>
            </label>
            <div className="audio-preview-pills">
              {MUSIC_KEYS.map((mood) => {
                const playing = settings.activeMusic === mood;
                const loading = settings.loadingMusic === mood;
                return (
                  <button
                    key={mood}
                    type="button"
                    className={`audio-pill-btn ${playing ? 'is-playing' : ''}`}
                    onClick={() => void audio.toggleMusicPreview(mood)}
                  >
                    <Icon name={playing ? 'pause' : 'play'} size={13} />
                    <span>{loading ? 'Loading…' : AUDIO_ASSETS[mood].label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <button type="button" className="audio-popover-toggle" onClick={() => void toggleMaster()}>
            {settings.enabled ? 'Mute all sound' : 'Turn sound on'}
          </button>

          <div className="audio-popover-foot">
            <small>Loaded once & cached ({settings.cachedCount}/{settings.totalCount}).</small>
            <Link to="/settings" onClick={() => setOpen(false)}>All settings →</Link>
          </div>
        </section>
      )}
    </div>
  );
}
