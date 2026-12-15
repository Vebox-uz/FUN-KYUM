type Effect = 'click' | 'tick' | 'correct' | 'wrong' | 'streak' | 'podium';
type MusicMood = 'lobby' | 'question';

class QuizBlastAudio {
  private context: AudioContext | null = null;
  private enabled = true;
  private sfxVolume = 0.55;
  private musicVolume = 0.16;
  private musicTimer: number | null = null;
  private musicStep = 0;
  private mood: MusicMood | null = null;
  private unlocked = false;

  constructor() {
    try {
      this.enabled = localStorage.getItem('quizblast:audio:on') !== 'false';
      this.sfxVolume = clamp(Number(localStorage.getItem('quizblast:audio:sfx') ?? 0.55));
      this.musicVolume = clamp(Number(localStorage.getItem('quizblast:audio:music') ?? 0.16));
    } catch { /* Audio remains available with in-memory defaults when storage is disabled. */ }
  }

  unlock = async () => {
    const Context = window.AudioContext;
    if (!Context) return;
    try {
      if (!this.context) this.context = new Context();
      if (this.context.state === 'suspended') await this.context.resume();
      this.unlocked = true;
    } catch { /* Browser audio can be unavailable in embedded or restricted contexts. */ }
  };

  settings() { return { enabled: this.enabled, sfxVolume: this.sfxVolume, musicVolume: this.musicVolume }; }

  setEnabled(value: boolean) {
    this.enabled = value;
    try { localStorage.setItem('quizblast:audio:on', String(value)); } catch { /* no-op */ }
    if (!value) this.stopMusic();
  }
  setSfxVolume(value: number) { this.sfxVolume = clamp(value); try { localStorage.setItem('quizblast:audio:sfx', String(this.sfxVolume)); } catch { /* no-op */ } }
  setMusicVolume(value: number) { this.musicVolume = clamp(value); try { localStorage.setItem('quizblast:audio:music', String(this.musicVolume)); } catch { /* no-op */ } if (this.musicVolume === 0) this.stopMusic(); }

  play(effect: Effect) {
    if (!this.enabled || !this.unlocked || !this.context || this.sfxVolume <= 0) return;
    const notes: Record<Effect, number[]> = {
      click: [640], tick: [840], correct: [523, 659, 784], wrong: [330, 247], streak: [659, 784, 988], podium: [523, 659, 784, 1047]
    };
    const duration = effect === 'click' || effect === 'tick' ? 0.075 : 0.18;
    const gap = effect === 'podium' ? 0.13 : 0.075;
    notes[effect].forEach((frequency, index) => this.tone(frequency, duration, this.sfxVolume * (effect === 'tick' ? 0.25 : 0.42), index * gap, effect === 'wrong' ? 'triangle' : 'sine'));
  }

  startMusic(mood: MusicMood) {
    if (!this.enabled || !this.unlocked || this.musicVolume <= 0 || !this.context) return;
    if (this.mood === mood && this.musicTimer !== null) return;
    this.stopMusic(); this.mood = mood; this.musicStep = 0;
    const patterns = mood === 'lobby' ? [261.63, 329.63, 392, 329.63, 293.66, 349.23, 440, 349.23] : [196, 246.94, 293.66, 246.94, 220, 261.63, 329.63, 261.63];
    const tick = () => {
      if (!this.enabled || document.hidden || !this.context || this.musicVolume <= 0) return;
      const frequency = patterns[this.musicStep % patterns.length];
      this.tone(frequency, 0.24, this.musicVolume * 0.14, 0, 'sine');
      this.tone(frequency * 1.5, 0.14, this.musicVolume * 0.07, 0.06, 'sine');
      this.musicStep += 1;
    };
    tick(); this.musicTimer = window.setInterval(tick, 520);
  }

  stopMusic() {
    if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
    this.musicTimer = null; this.mood = null;
  }

  private tone(frequency: number, duration: number, volume: number, delay: number, type: OscillatorType) {
    if (!this.context || this.context.state !== 'running') return;
    const start = this.context.currentTime + delay;
    const oscillator = this.context.createOscillator(); const gain = this.context.createGain();
    oscillator.type = type; oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start); gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + 0.012); gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain); gain.connect(this.context.destination); oscillator.start(start); oscillator.stop(start + duration + 0.02);
  }
}

function clamp(value: number) { return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.5; }
export const audio = new QuizBlastAudio();
