import { afterEach, describe, expect, it, vi } from 'vitest';

describe('QuizBlastAudio single-load caching', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
    localStorage.clear();
  });

  it('fetches and decodes each audio file only once across concurrent and repeated calls', async () => {
    const fakeBuffer = { duration: 0.5 } as AudioBuffer;
    const decodeAudioData = vi.fn(async () => fakeBuffer);
    class MockAudioContext {
      state = 'running';
      currentTime = 0;
      destination = {};
      decodeAudioData = decodeAudioData;
      resume = vi.fn(async () => {});
      createGain = () => ({ gain: { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} }, connect() {} });
      createBufferSource = () => ({ buffer: null, loop: false, connect() {}, start() {}, stop() {} });
      createOscillator = () => ({ type: 'sine', frequency: { setValueAtTime() {} }, connect() {}, start() {}, stop() {} });
    }
    vi.stubGlobal('AudioContext', MockAudioContext);

    const fetchSpy = vi.fn(async () => new Response(new Uint8Array([0x49, 0x44, 0x33, 0x04]), { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);

    const { audio } = await import('./audio');
    const [first, second, third] = await Promise.all([
      audio.loadBuffer('correct'),
      audio.loadBuffer('correct'),
      audio.loadBuffer('correct')
    ]);
    const fourth = await audio.loadBuffer('correct');

    expect(first).toBe(fakeBuffer);
    expect(second).toBe(fakeBuffer);
    expect(third).toBe(fakeBuffer);
    expect(fourth).toBe(fakeBuffer);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith('/audio/v1/correct.mp3', expect.objectContaining({ cache: 'force-cache' }));
    expect(decodeAudioData).toHaveBeenCalledTimes(1);
    expect(audio.settings().cachedCount).toBeGreaterThanOrEqual(1);
  });

  it('persists volume and toggle changes and notifies subscribers', async () => {
    const { audio } = await import('./audio');
    const listener = vi.fn();
    const unsubscribe = audio.subscribe(listener);

    audio.setSfxEnabled(false);
    audio.setMusicVolume(0.42);
    expect(localStorage.getItem('quizblast:audio:sfx-on')).toBe('false');
    expect(localStorage.getItem('quizblast:audio:music')).toBe('0.42');
    expect(audio.settings().sfxEnabled).toBe(false);
    expect(audio.settings().musicVolume).toBe(0.42);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });
});
