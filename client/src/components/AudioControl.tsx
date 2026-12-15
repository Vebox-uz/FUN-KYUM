import { useEffect, useState } from 'react';
import { audio } from '../lib/audio';
import { Icon } from './Icon';

export function AudioControl() {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState(() => audio.settings());
  useEffect(() => {
    const unlock = () => { void audio.unlock(); };
    const visibility = () => { if (document.hidden) audio.stopMusic(); };
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true });
    document.addEventListener('visibilitychange', visibility);
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); document.removeEventListener('visibilitychange', visibility); };
  }, []);
  const toggle = async () => { await audio.unlock(); const enabled = !settings.enabled; audio.setEnabled(enabled); setSettings(audio.settings()); if (enabled) audio.play('click'); };
  return <div className="audio-control-wrap"><button className={`icon-button audio-toggle ${settings.enabled ? '' : 'audio-muted'}`} onClick={() => { void toggle(); }} aria-label={settings.enabled ? 'Mute audio' : 'Enable audio'} aria-pressed={settings.enabled}><Icon name={settings.enabled && settings.sfxVolume > 0 ? 'volume' : 'volume'} size={18}/>{!settings.enabled && <span className="mute-slash"/>}</button>
    <button className="audio-settings-link" onClick={() => setOpen((value) => !value)} aria-label="Audio settings" aria-expanded={open}><span>Sound</span></button>
    {open && <section className="audio-popover" aria-label="Sound settings"><div className="audio-popover-head"><div><span className="eyebrow">SOUND CHECK</span><strong>Make it feel right.</strong></div><button className="icon-button" onClick={() => setOpen(false)} aria-label="Close audio settings"><Icon name="close" size={17}/></button></div><label><span>Effects <strong>{Math.round(settings.sfxVolume * 100)}%</strong></span><input type="range" min="0" max="1" step="0.05" value={settings.sfxVolume} onChange={(event) => { audio.setSfxVolume(Number(event.target.value)); setSettings(audio.settings()); }}/></label><label><span>Music <strong>{Math.round(settings.musicVolume * 100)}%</strong></span><input type="range" min="0" max="1" step="0.02" value={settings.musicVolume} onChange={(event) => { audio.setMusicVolume(Number(event.target.value)); setSettings(audio.settings()); }}/></label><button className="audio-popover-toggle" onClick={() => void toggle()}>{settings.enabled ? 'Mute all sound' : 'Turn sound on'}</button><small>Made from tiny Web Audio tones. No downloads, no autoplay.</small></section>}
  </div>;
}
