import type { Quiz } from '../types';

let library: Promise<Quiz[]> | null = null;

/**
 * Lazily loads the bundled offline library so the 450 kB corpus JSON lands in its
 * own chunk instead of the shared entry bundle.
 */
export function loadSeedQuizzes(): Promise<Quiz[]> {
  if (!library) {
    library = import('./seed').then((module) => module.seedQuizzes).catch(() => []);
  }
  return library;
}
