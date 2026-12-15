import { describe, expect, it } from 'vitest';
import { calculatePracticePoints, cleanPin, isCorrectAnswer, normalizeTypedAnswer, validateNickname } from './gameRules';
import type { QuizQuestion } from '../types';

const question = (patch: Partial<QuizQuestion> = {}): QuizQuestion => ({
  id: 'q', type: 'multiple_choice', prompt: 'Choose', options: [], answer: 'a', timerSeconds: 20, points: 'standard', ...patch
});

describe('game rules', () => {
  it('normalizes case, spacing and diacritics in typed answers', () => {
    expect(normalizeTypedAnswer('Café au lait')).toBe('cafeaulait');
    expect(isCorrectAnswer(question({ type: 'type_answer', answer: '', acceptedAnswers: ['New York City', 'NYC'] }), 'new-york city')).toBe(true);
  });

  it('requires the exact set for multi-select', () => {
    const item = question({ type: 'multi_select', answer: ['a', 'c'] });
    expect(isCorrectAnswer(item, ['c', 'a'])).toBe(true);
    expect(isCorrectAnswer(item, ['a'])).toBe(false);
  });

  it('honors number tolerance and point settings', () => {
    expect(isCorrectAnswer(question({ type: 'number_guess', answer: 42, tolerance: 2 }), 44)).toBe(true);
    expect(isCorrectAnswer(question({ type: 'number_guess', answer: 42, tolerance: 2 }), 45)).toBe(false);
    expect(calculatePracticePoints(question({ points: 'double' }), true)).toBe(2000);
    expect(calculatePracticePoints(question({ points: 'none' }), true)).toBe(0);
  });

  it('validates unicode nicknames and blocks host impersonation', () => {
    expect(validateNickname('  Zoë  ').value).toBe('Zoë');
    expect(validateNickname('Host').error).toMatch(/Host/);
    expect(validateNickname('x').error).toBeTruthy();
    expect(validateNickname('a'.repeat(21)).error).toBeTruthy();
  });

  it('keeps PINs numeric and bounded to six digits', () => {
    expect(cleanPin('ab 123-4567')).toBe('123456');
  });
});
