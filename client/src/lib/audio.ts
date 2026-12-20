import { translate } from '../i18n/useI18n';
import { usePreferences } from '../state/preferences';

const t = (text: string) => translate(usePreferences.getState().locale, text);

export type Effect = 'click' | 'tick' | 'correct' | 'wrong' | 'streak' | 'podium';
export type MusicMood = 'lobby' | 'question';
export type AudioKey = Effect | MusicMood;

interface AudioAsset {
  key: AudioKey;
  kind: 'sfx' | 'music';
  url: string;
  gain: number;
  label: string;
  detail: string;
}

export const AUDIO_CACHE_NAME = 'quizblast-audio-v1';

export const AUDIO_ASSETS: Record<AudioKey, AudioAsset> = {
  click: { key: 'click', kind: 'sfx', url: '/audio/v1/click.mp3', gain: 0.72, label: t('Click'), detail: 'Button tap' },
  tick: { key: 'tick', kind: 'sfx', url: '/audio/v1/tick.mp3', gain: 0.48, label: t('Tick'), detail: 'Countdown' },
  correct: { key: 'correct', kind: 'sfx', url: '/audio/v1/correct.mp3', gain: 0.68, label: t('Correct'), detail: 'Right answer chime' },
  wrong: { key: 'wrong', kind: 'sfx', url: '/audio/v1/wrong.mp3', gain: 0.62, label: t('Wrong'), detail: 'Gentle miss tone' },
  streak: { key: 'streak', kind: 'sfx', url: '/audio/v1/streak.mp3', gain: 0.58, label: t('Streak'), detail: 'Combo bonus' },
  podium: { key: 'podium', kind: 'sfx', url: '/audio/v1/podium.mp3', gain: 0.64, label: t('Podium'), detail: 'Winner fanfare' },
  lobby: { key: 'lobby', kind: 'music', url: '/audio/v1/music-lobby.mp3', gain: 0.52, label: t('Lobby'), detail: 'Calm loop · waiting room' },
  question: { key: 'question', kind: 'music', url: '/audio/v1/music-question.mp3', gain: 0.42, label: t('Round'), detail: 'Upbeat loop · playing' }
};

export const SFX_KEYS: Effect[] = ['click', 'tick', 'correct', 'wrong', 'streak', 'podium'];
export const MUSIC_KEYS: MusicMood[] = ['lobby', 'question'];
const ALL_KEYS: AudioKey[] = [...SFX_KEYS, ...MUSIC_KEYS];

export interface AudioSettings {
  enabled: boolean;
  sfxEnabled: boolean;
  musicEnabled: boolean;
  sfxVolume: number;
  musicVolume: number;
  activeMusic: MusicMood | null;
  loadingMusic: MusicMood | null;
  preloading: boolean;
  cachedCount: number;
  totalCount: number;
}

type Listener = () => void;

const STORAGE = {
  enabled: 'quizblast:audio:on',
  sfxEnabled: 'quizblast:audio:sfx-on',
  musicEnabled: 'quizblast:audio:music-on',
  sfxVolume: 'quizblast:audio:sfx',
  musicVolume: 'quizblast:audio:music'
} as const;

class QuizBlastAudio {
  private context: AudioContext | null = null;
  private enabled = true;
  private sfxEnabled = true;
  private musicEnabled = true;
  private sfxVolume = 0.6;
  private musicVolume = 0.28;
  private unlocked = false;
  private sfxPreloadStarted = false;
  private preloading = false;

  private buffers = new Map<AudioKey, AudioBuffer>();
  private inflight = new Map<AudioKey, Promise<AudioBuffer | null>>();
  private failed = new Set<AudioKey>();
  private cachedKeys = new Set<AudioKey>();

  private desiredMood: MusicMood | null = null;
  private activeMusic: MusicMood | null = null;
  private loadingMusic: MusicMood | null = null;
  private musicSource: AudioBufferSourceNode | null = null;
  private musicGain: GainNode | null = null;
  private musicFallbackTimer: number | null = null;
  private musicStep = 0;
  private musicToken = 0;

  private listeners = new Set<Listener>();
  private snapshot: AudioSettings;

  constructor() {
    this.readStorage();
    this.snapshot = this.buildSnapshot();
    void this.syncPersistedCache();
  }

  private readStorage() {
    try {
      this.enabled = localStorage.getItem(STORAGE.enabled) !== 'false';
      this.sfxEnabled = localStorage.getItem(STORAGE.sfxEnabled) !== 'false';
      this.musicEnabled = localStorage.getItem(STORAGE.musicEnabled) !== 'false';
      const storedSfx = localStorage.getItem(STORAGE.sfxVolume);
      const storedMusic = localStorage.getItem(STORAGE.musicVolume);
      if (storedSfx !== null) this.sfxVolume = clamp(Number(storedSfx), 0.6);
      if (storedMusic !== null) this.musicVolume = clamp(Number(storedMusic), 0.28);
    } catch { /* Audio remains available with in-memory defaults when storage is disabled. */ }
  }

  private writeStorage(key: string, value: string) {
    try { localStorage.setItem(key, value); } catch { /* no-op */ }
  }

  private buildSnapshot(): AudioSettings {
    return {
      enabled: this.enabled,
      sfxEnabled: this.sfxEnabled,
      musicEnabled: this.musicEnabled,
      sfxVolume: this.sfxVolume,
      musicVolume: this.musicVolume,
      activeMusic: this.activeMusic,
      loadingMusic: this.loadingMusic,
      preloading: this.preloading,
      cachedCount: this.cachedKeys.size,
      totalCount: ALL_KEYS.length
    };
  }

  private emit() {
    this.snapshot = this.buildSnapshot();
    this.listeners.forEach((listener) => listener());
  }

  subscribe = (listener: Listener) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getSnapshot = (): AudioSettings => this.snapshot;

  settings(): AudioSettings { return this.snapshot; }

  private ensureContext(): AudioContext | null {
    const Context = typeof window !== 'undefined' ? window.AudioContext : undefined;
    if (!Context) return null;
    if (!this.context) this.context = new Context();
    return this.context;
  }

  unlock = async () => {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') await ctx.resume();
      this.unlocked = true;
      if (this.enabled && this.sfxEnabled && !this.sfxPreloadStarted) {
        this.sfxPreloadStarted = true;
        void this.preloadSfx();
      }
      if (this.desiredMood && !this.activeMusic && this.canPlayMusic()) {
        this.beginMusic(this.desiredMood);
      }
    } catch { /* Browser audio can be unavailable in embedded or restricted contexts. */ }
  };

  private canPlaySfx() { return this.enabled && this.sfxEnabled && this.sfxVolume > 0; }
  private canPlayMusic() { return this.enabled && this.musicEnabled && this.musicVolume > 0; }

  setEnabled(value: boolean) {
    this.enabled = value;
    this.writeStorage(STORAGE.enabled, String(value));
    if (!value) {
      this.haltMusicNodes(false);
    } else if (this.desiredMood && this.unlocked && this.canPlayMusic()) {
      this.beginMusic(this.desiredMood);
    }
    this.emit();
  }

  setSfxEnabled(value: boolean) {
    this.sfxEnabled = value;
    this.writeStorage(STORAGE.sfxEnabled, String(value));
    if (value && this.unlocked && this.enabled && !this.sfxPreloadStarted) {
      this.sfxPreloadStarted = true;
      void this.preloadSfx();
    }
    this.emit();
  }

  setMusicEnabled(value: boolean) {
    this.musicEnabled = value;
    this.writeStorage(STORAGE.musicEnabled, String(value));
    if (!value) {
      this.haltMusicNodes(false);
    } else if (this.desiredMood && this.unlocked && this.canPlayMusic()) {
      this.beginMusic(this.desiredMood);
    }
    this.emit();
  }

  setSfxVolume(value: number) {
    this.sfxVolume = clamp(value, 0.6);
    if (this.sfxVolume > 0 && !this.sfxEnabled) {
      this.sfxEnabled = true;
      this.writeStorage(STORAGE.sfxEnabled, 'true');
    }
    this.writeStorage(STORAGE.sfxVolume, String(this.sfxVolume));
    this.emit();
  }

  setMusicVolume(value: number) {
    this.musicVolume = clamp(value, 0.28);
    if (this.musicVolume > 0 && !this.musicEnabled) {
      this.musicEnabled = true;
      this.writeStorage(STORAGE.musicEnabled, 'true');
    }
    this.writeStorage(STORAGE.musicVolume, String(this.musicVolume));
    if (this.musicVolume === 0) {
      this.haltMusicNodes(false);
    } else if (this.musicGain && this.context && this.activeMusic) {
      const target = this.musicVolume * AUDIO_ASSETS[this.activeMusic].gain;
      const now = this.context.currentTime;
      this.musicGain.gain.cancelScheduledValues(now);
      this.musicGain.gain.setTargetAtTime(target, now, 0.06);
    } else if (this.desiredMood && this.unlocked && this.canPlayMusic()) {
      this.beginMusic(this.desiredMood);
    }
    this.emit();
  }

  private async syncPersistedCache() {
    if (typeof window === 'undefined' || !('caches' in window)) return;
    try {
      const cache = await window.caches.open(AUDIO_CACHE_NAME);
      let changed = false;
      await Promise.all(ALL_KEYS.map(async (key) => {
        const hit = await cache.match(AUDIO_ASSETS[key].url);
        if (hit && !this.cachedKeys.has(key)) {
          this.cachedKeys.add(key);
          changed = true;
        }
      }));
      if (changed) this.emit();
    } catch { /* Cache API can be blocked in opaque or private contexts. */ }
  }

  private async readAudioBytes(key: AudioKey): Promise<ArrayBuffer | null> {
    const { url } = AUDIO_ASSETS[key];
    let cache: Cache | null = null;
    if (typeof window !== 'undefined' && 'caches' in window) {
      try {
        cache = await window.caches.open(AUDIO_CACHE_NAME);
        const cached = await cache.match(url);
        if (cached && cached.ok) {
          this.markCached(key);
          return await cached.arrayBuffer();
        }
      } catch {
        cache = null;
      }
    }
    if (typeof fetch !== 'function') return null;
    const response = await fetch(url, { cache: 'force-cache', credentials: 'same-origin' });
    if (!response.ok) return null;
    if (cache) {
      try { await cache.put(url, response.clone()); } catch { /* Ignore quota errors. */ }
    }
    this.markCached(key);
    return await response.arrayBuffer();
  }

  private markCached(key: AudioKey) {
    if (!this.cachedKeys.has(key)) {
      this.cachedKeys.add(key);
      this.emit();
    }
  }

  /**
   * Fetches and decodes an audio asset at most once per session.
   * Concurrent calls share the same in-flight promise, and the response
   * is stored in Cache Storage + HTTP immutable cache across reloads.
   */
  loadBuffer(key: AudioKey): Promise<AudioBuffer | null> {
    const existing = this.buffers.get(key);
    if (existing) return Promise.resolve(existing);
    if (this.failed.has(key)) return Promise.resolve(null);
    const pending = this.inflight.get(key);
    if (pending) return pending;

    const task = (async () => {
      try {
        const ctx = this.ensureContext();
        if (!ctx || typeof ctx.decodeAudioData !== 'function') return null;
        const bytes = await this.readAudioBytes(key);
        if (!bytes) {
          this.failed.add(key);
          return null;
        }
        const decoded = await ctx.decodeAudioData(bytes.slice(0));
        this.buffers.set(key, decoded);
        return decoded;
      } catch {
        this.failed.add(key);
        return null;
      } finally {
        this.inflight.delete(key);
      }
    })();

    this.inflight.set(key, task);
    return task;
  }

  async preloadSfx() {
    await Promise.allSettled(SFX_KEYS.map((key) => this.loadBuffer(key)));
  }

  async preloadAll() {
    if (this.preloading) return;
    this.preloading = true;
    this.failed.clear();
    this.emit();
    try {
      await Promise.allSettled(ALL_KEYS.map(async (key) => {
        if (this.buffers.has(key)) return;
        if (this.ensureContext() && typeof this.context?.decodeAudioData === 'function') {
          await this.loadBuffer(key);
        } else {
          await this.readAudioBytes(key);
        }
      }));
    } finally {
      this.preloading = false;
      this.emit();
    }
  }

  play(effect: Effect) {
    if (!this.canPlaySfx()) return;
    if (!this.unlocked || !this.context) return;
    const buffer = this.buffers.get(effect);
    if (buffer) {
      this.playBuffer(buffer, this.sfxVolume * AUDIO_ASSETS[effect].gain);
      return;
    }
    if (!this.failed.has(effect)) {
      void this.loadBuffer(effect);
    }
    this.playSynthEffect(effect);
  }

  async previewEffect(effect: Effect) {
    await this.unlock();
    if (!this.enabled) this.setEnabled(true);
    if (!this.sfxEnabled) this.setSfxEnabled(true);
    if (this.sfxVolume <= 0) this.setSfxVolume(0.6);
    const buffer = this.buffers.get(effect) ?? await this.loadBuffer(effect);
    if (buffer) {
      this.playBuffer(buffer, this.sfxVolume * AUDIO_ASSETS[effect].gain);
    } else {
      this.playSynthEffect(effect);
    }
  }

  private playBuffer(buffer: AudioBuffer, volume: number) {
    if (!this.context || this.context.state !== 'running') return;
    try {
      const source = this.context.createBufferSource();
      const gain = this.context.createGain();
      source.buffer = buffer;
      gain.gain.setValueAtTime(Math.max(0.0001, volume), this.context.currentTime);
      source.connect(gain);
      gain.connect(this.context.destination);
      source.start(0);
    } catch { /* Ignore scheduling errors on teardown. */ }
  }

  startMusic(mood: MusicMood) {
    this.desiredMood = mood;
    if (!this.unlocked || !this.canPlayMusic()) return;
    if (this.activeMusic === mood || this.loadingMusic === mood) return;
    this.beginMusic(mood);
  }

  async toggleMusicPreview(mood: MusicMood) {
    if (this.activeMusic === mood || this.loadingMusic === mood) {
      this.stopMusic();
      return;
    }
    await this.unlock();
    if (!this.enabled) this.setEnabled(true);
    if (!this.musicEnabled) this.setMusicEnabled(true);
    if (this.musicVolume <= 0) this.setMusicVolume(0.28);
    this.startMusic(mood);
  }

  private beginMusic(mood: MusicMood) {
    this.haltMusicNodes(false);
    const token = ++this.musicToken;
    const cached = this.buffers.get(mood);
    if (cached) {
      this.startMusicBuffer(mood, cached);
      return;
    }
    this.loadingMusic = mood;
    this.emit();
    void this.loadBuffer(mood).then((buffer) => {
      if (token !== this.musicToken) return;
      this.loadingMusic = null;
      if (!this.canPlayMusic() || !this.unlocked || (typeof document !== 'undefined' && document.hidden)) {
        this.emit();
        return;
      }
      if (buffer) {
        this.startMusicBuffer(mood, buffer);
      } else {
        this.startSynthMusic(mood);
      }
    });
  }

  private startMusicBuffer(mood: MusicMood, buffer: AudioBuffer) {
    if (!this.context || this.context.state !== 'running') {
      this.loadingMusic = null;
      this.emit();
      return;
    }
    try {
      const source = this.context.createBufferSource();
      const gain = this.context.createGain();
      const now = this.context.currentTime;
      const target = Math.max(0.0002, this.musicVolume * AUDIO_ASSETS[mood].gain);
      source.buffer = buffer;
      source.loop = true;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(target, now + 0.35);
      source.connect(gain);
      gain.connect(this.context.destination);
      source.start(0);
      this.musicSource = source;
      this.musicGain = gain;
      this.activeMusic = mood;
      this.loadingMusic = null;
      this.emit();
    } catch {
      this.startSynthMusic(mood);
    }
  }

  private startSynthMusic(mood: MusicMood) {
    if (!this.context) return;
    this.activeMusic = mood;
    this.loadingMusic = null;
    this.musicStep = 0;
    const patterns = mood === 'lobby'
      ? [261.63, 329.63, 392, 329.63, 293.66, 349.23, 440, 349.23]
      : [196, 246.94, 293.66, 246.94, 220, 261.63, 329.63, 261.63];
    const step = () => {
      if (!this.canPlayMusic() || (typeof document !== 'undefined' && document.hidden) || !this.context) return;
      const frequency = patterns[this.musicStep % patterns.length];
      this.tone(frequency, 0.24, this.musicVolume * 0.14, 0, 'sine');
      this.tone(frequency * 1.5, 0.14, this.musicVolume * 0.07, 0.06, 'sine');
      this.musicStep += 1;
    };
    step();
    this.musicFallbackTimer = window.setInterval(step, 520);
    this.emit();
  }

  stopMusic() {
    this.desiredMood = null;
    this.haltMusicNodes(true);
  }

  handleVisibilityChange(hidden: boolean) {
    if (hidden) {
      this.haltMusicNodes(true);
    } else if (this.desiredMood && this.unlocked && this.canPlayMusic() && !this.activeMusic) {
      this.beginMusic(this.desiredMood);
    }
  }

  private haltMusicNodes(notify: boolean) {
    this.musicToken += 1;
    const wasActive = this.activeMusic !== null || this.loadingMusic !== null;
    if (this.musicFallbackTimer !== null) {
      window.clearInterval(this.musicFallbackTimer);
      this.musicFallbackTimer = null;
    }
    if (this.musicSource) {
      const source = this.musicSource;
      const gain = this.musicGain;
      this.musicSource = null;
      this.musicGain = null;
      try {
        if (gain && this.context && this.context.state === 'running') {
          const now = this.context.currentTime;
          gain.gain.cancelScheduledValues(now);
          gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
          source.stop(now + 0.18);
        } else {
          source.stop();
        }
      } catch { /* Source already stopped. */ }
    }
    this.activeMusic = null;
    this.loadingMusic = null;
    if (notify && wasActive) this.emit();
  }

  private playSynthEffect(effect: Effect) {
    const notes: Record<Effect, number[]> = {
      click: [640],
      tick: [840],
      correct: [523, 659, 784],
      wrong: [330, 247],
      streak: [659, 784, 988],
      podium: [523, 659, 784, 1047]
    };
    const duration = effect === 'click' || effect === 'tick' ? 0.075 : 0.18;
    const gap = effect === 'podium' ? 0.13 : 0.075;
    notes[effect].forEach((frequency, index) => {
      this.tone(frequency, duration, this.sfxVolume * (effect === 'tick' ? 0.25 : 0.42), index * gap, effect === 'wrong' ? 'triangle' : 'sine');
    });
  }

  private tone(frequency: number, duration: number, volume: number, delay: number, type: OscillatorType) {
    if (!this.context || this.context.state !== 'running') return;
    const start = this.context.currentTime + delay;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain);
    gain.connect(this.context.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }
}

function clamp(value: number, fallback = 0.5) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
}

export const audio = new QuizBlastAudio();
