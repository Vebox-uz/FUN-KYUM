import type { ArcadeItem, TriviaItem, WordItem } from '../data/arcadeContent';
import { normalizeTypedAnswer } from '../lib/gameRules';

export interface MemoryCard {
  id: string;
  pairId: string;
  label: string;
}

export interface JeopardyTile {
  id: string;
  category: string;
  value: number;
  trap: boolean;
  status: 'hidden' | 'current' | 'done';
}

export function shuffle<T>(values: readonly T[], rng: () => number = Math.random): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const target = Math.floor(rng() * (index + 1));
    [result[index], result[target]] = [result[target], result[index]];
  }
  return result;
}

export function normalizeArcadeAnswer(value: unknown): string {
  return normalizeTypedAnswer(String(value ?? ''));
}

export function isArcadeAnswerCorrect(item: ArcadeItem | undefined, answer: unknown, trueFalse = false): boolean {
  if (!item || answer === null || answer === undefined || answer === '') return false;
  if ('isTrue' in item && trueFalse) return String(answer).toLowerCase() === String(item.isTrue);
  if ('word' in item) return normalizeArcadeAnswer(answer) === normalizeArcadeAnswer(item.word);
  return normalizeArcadeAnswer(answer) === normalizeArcadeAnswer(item.answer);
}

export function maskWord(word: string, guessed: ReadonlySet<string>): string {
  const letters = new Set([...guessed].map((letter) => letter.toLocaleUpperCase()));
  return [...word].map((character) => /[a-z]/i.test(character) && !letters.has(character.toLocaleUpperCase()) ? '_' : character).join(' ');
}

export function scrambleWord(word: string, rng: () => number = Math.random): string {
  if (word.length < 2) return word;
  const original = [...word];
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = shuffle(original, rng);
    if (candidate.join('') !== word) return candidate.join('');
  }
  return [...word.slice(1), word[0]].join('');
}

export function createMemoryDeck(words: readonly WordItem[], pairCount = 6, rng: () => number = Math.random): MemoryCard[] {
  const selected = shuffle(words, rng).slice(0, Math.max(1, Math.min(pairCount, words.length)));
  const cards = selected.flatMap((item): MemoryCard[] => [
    { id: `${item.id}-a`, pairId: item.id, label: item.word },
    { id: `${item.id}-b`, pairId: item.id, label: item.word }
  ]);
  return shuffle(cards, rng);
}

export function arcadePoints(correct: boolean, base = 1000, streak = 0, remainingRatio = 1): number {
  if (!correct) return 0;
  const ratio = Math.max(0, Math.min(1, remainingRatio));
  const speed = Math.round(base * (0.5 + ratio * 0.5));
  return speed + Math.min(5, Math.max(0, streak)) * 50;
}

export function nextStreak(correct: boolean, current: number): number {
  return correct ? current + 1 : 0;
}

export function buildJeopardyBoard(items: readonly TriviaItem[], categoryCount = 6, tilesPerCategory = 5, rng: () => number = Math.random): JeopardyTile[] {
  const eligibleCategories = [...new Set(items.map((item) => item.category))]
    .filter((category) => items.filter((item) => item.category === category).length >= tilesPerCategory);
  const categories = shuffle(eligibleCategories, rng).slice(0, categoryCount);
  const board = categories.flatMap((category): JeopardyTile[] => shuffle(items
    .filter((item) => item.category === category), rng)
    .slice(0, tilesPerCategory)
    .sort((left, right) => left.value - right.value)
    .map((item) => ({ id: item.id, category, value: item.value, trap: item.trap, status: 'hidden' })));

  // The first values are not necessarily interesting. Replace a non-special
  // tile when needed so every playable board can contain both a trap and a
  // bonus, without exposing either one in the public tile shape.
  const ensureSpecial = (
    wanted: (item: TriviaItem) => boolean,
    tileWanted: (tile: JeopardyTile) => boolean,
    protectedTile: (tile: JeopardyTile) => boolean,
  ) => {
    if (board.some(tileWanted)) return;
    const categorySet = new Set(categories);
    const candidates = items.filter((item) => wanted(item) && categorySet.has(item.category) && !board.some((tile) => tile.id === item.id));
    const candidate = candidates[Math.floor(rng() * candidates.length)];
    if (!candidate) return;
    const position = board.findIndex((tile) => tile.category === candidate.category && !tileWanted(tile) && !protectedTile(tile));
    if (position < 0) return;
    board[position] = { id: candidate.id, category: candidate.category, value: candidate.value, trap: candidate.trap, status: 'hidden' };
  };
  ensureSpecial((item) => item.trap, (tile) => tile.trap, (tile) => tile.value >= 500);
  ensureSpecial((item) => item.value >= 500, (tile) => tile.value >= 500, (tile) => tile.trap);
  return board;
}

export function findTriviaItem(items: readonly TriviaItem[], id: string): TriviaItem | undefined {
  return items.find((item) => item.id === id);
}

export function clampRatio(value: number, total: number): number {
  return total <= 0 ? 0 : Math.max(0, Math.min(1, value / total));
}
