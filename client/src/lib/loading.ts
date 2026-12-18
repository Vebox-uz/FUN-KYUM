import type { Quiz } from '../types';

export function warmSeedLibrary(): Promise<void> {
  return import('../data/seedLibrary').then((module) => module.loadSeedQuizzes()).then(() => undefined).catch(() => undefined);
}

/** Fire-and-forget prefetch used after the first paint so offline fallbacks feel instant. */
export function scheduleIdle(task: () => void, delay = 900): () => void {
  if (typeof window === 'undefined') return () => undefined;
  let timer = 0;
  let idleHandle = 0;
  const run = () => { timer = window.setTimeout(task, delay); };
  const idleWindow = window as Window & { requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number; cancelIdleCallback?: (handle: number) => void };
  if (idleWindow.requestIdleCallback && idleWindow.cancelIdleCallback) {
    idleHandle = idleWindow.requestIdleCallback(run, { timeout: 2500 });
    return () => { idleWindow.cancelIdleCallback?.(idleHandle); window.clearTimeout(timer); };
  }
  timer = window.setTimeout(task, delay + 400);
  return () => window.clearTimeout(timer);
}

export function preloadQuiz(quiz: Pick<Quiz, 'coverThumbUrl' | 'coverImageUrl' | 'background'> | null | undefined): void {
  if (!quiz || typeof document === 'undefined') return;
  const urls = new Set<string>();
  if (quiz.coverThumbUrl) urls.add(quiz.coverThumbUrl);
  if (quiz.coverImageUrl) urls.add(quiz.coverImageUrl);
  if (quiz.background) urls.add(`/images/theme-${quiz.background}.webp`);
  urls.forEach((url) => {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
  });
}
