import { describe, expect, it } from 'vitest';
import { ARCADE_LEVELS, ARCADE_TOPICS, arcadeContent, getArcadeItems, getWordItems, isTriviaItem, isWordItem } from '../data/arcadeContent';
import { arcadePoints, buildJeopardyBoard, createMemoryDeck, maskWord, normalizeArcadeAnswer, scrambleWord } from './engine';

describe('arcade content bank', () => {
  it('has at least 100 unique quality cards for the word and trivia games', () => {
    expect(arcadeContent.words.length).toBeGreaterThanOrEqual(100);
    expect(arcadeContent.trivia.length).toBeGreaterThanOrEqual(100);
    expect(new Set(arcadeContent.words.map((item) => item.id)).size).toBe(arcadeContent.words.length);
    expect(new Set(arcadeContent.trivia.map((item) => item.id)).size).toBe(arcadeContent.trivia.length);
    expect(arcadeContent.words.every(isWordItem)).toBe(true);
    expect(arcadeContent.trivia.every(isTriviaItem)).toBe(true);
    expect(arcadeContent.trivia.filter((item) => item.isTrue).length).toBe(150);
    expect(arcadeContent.trivia.filter((item) => !item.isTrue).length).toBe(150);
    expect(arcadeContent.trivia.some((item) => item.trap)).toBe(true);
  });

  it('provides enough cards to every game definition', () => {
    for (const id of ['hangman', 'word-scramble', 'memory-match', 'draw-guess'] as const) expect(getArcadeItems(id).length).toBeGreaterThanOrEqual(100);
    for (const id of ['tug-of-war', 'true-false-rush', 'jeopardy'] as const) expect(getArcadeItems(id).length).toBeGreaterThanOrEqual(100);
  });

  it('classifies every word by level and topic with a conceptual hint', () => {
    for (const item of arcadeContent.words) {
      expect(ARCADE_LEVELS).toContain(item.level);
      expect(ARCADE_TOPICS).toContain(item.topic);
      expect(item.hint.length).toBeGreaterThanOrEqual(20);
      expect(item.hint).not.toMatch(/word ·|letters ·|starts with/i);
    }
    const filtered = getWordItems({ level: 'A1', topic: 'Animals' });
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.every((item) => item.level === 'A1' && item.topic === 'Animals')).toBe(true);
  });
});

describe('arcade pure engine', () => {
  it('normalizes typed answers without changing the source word', () => {
    expect(normalizeArcadeAnswer('  Café   au-lait! ')).toBe('cafeaulait');
    expect(maskWord('elephant', new Set(['e', 'L']))).toBe('e l e _ _ _ _ _');
  });

  it('scrambles letters without losing or duplicating characters', () => {
    const original = 'elephant';
    const scrambled = scrambleWord(original, () => 0.42);
    expect(scrambled).not.toBe(original);
    expect([...scrambled].sort()).toEqual([...original].sort());
  });

  it('builds a 12-card memory deck with six pairs', () => {
    const deck = createMemoryDeck(arcadeContent.words, 6, () => 0.25);
    expect(deck).toHaveLength(12);
    expect(new Set(deck.map((card) => card.pairId)).size).toBe(6);
    for (const pairId of new Set(deck.map((card) => card.pairId))) expect(deck.filter((card) => card.pairId === pairId)).toHaveLength(2);
  });

  it('builds a complete Jeopardy board and keeps trap metadata out of the public shape helper', () => {
    const trivia = arcadeContent.trivia.filter(isTriviaItem);
    const board = buildJeopardyBoard(trivia, 6, 3);
    expect(board).toHaveLength(18);
    expect(new Set(board.map((tile) => tile.category)).size).toBe(6);
    expect(board.every((tile) => tile.status === 'hidden')).toBe(true);
    expect(board.some((tile) => tile.trap)).toBe(true);
    expect(board.some((tile) => tile.value >= 500)).toBe(true);
    expect(new Set(board.map((tile) => tile.id)).size).toBe(board.length);
  });

  it('reshuffles Jeopardy boards without losing trap or bonus tiles', () => {
    const trivia = arcadeContent.trivia.filter(isTriviaItem);
    let seed = 123456789;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const boards = Array.from({ length: 40 }, () => buildJeopardyBoard(trivia, 6, 3, rng));
    expect(new Set(boards.map((board) => board.map((tile) => tile.id).join(','))).size).toBeGreaterThan(1);
    for (const board of boards) {
      expect(board).toHaveLength(18);
      expect(new Set(board.map((tile) => tile.category)).size).toBe(6);
      expect(board.some((tile) => tile.trap)).toBe(true);
      expect(board.some((tile) => tile.value >= 500)).toBe(true);
    }
  });

  it('awards speed and streak points only for correct answers', () => {
    expect(arcadePoints(false, 1000, 4, 1)).toBe(0);
    expect(arcadePoints(true, 1000, 2, 1)).toBe(1100);
    expect(arcadePoints(true, 1000, 0, 0)).toBe(500);
  });
});
