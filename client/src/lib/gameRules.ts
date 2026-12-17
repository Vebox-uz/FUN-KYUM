import type { AnswerValue, QuizQuestion } from '../types';

export function normalizeTypedAnswer(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

export function validateNickname(input: string): { value: string; error?: string } {
  const value = input.trim().normalize('NFC');
  const length = [...value].length;
  if (length < 2 || length > 20) return { value, error: 'Use a nickname between 2 and 20 characters.' };
  if (/^host$/i.test(value)) return { value, error: 'Choose a nickname other than “Host”.' };
  if (/\b(fuck|shit|bitch|asshole|bastard|cunt|nigger|faggot)\b/i.test(value)) return { value, error: 'Please choose a friendly nickname.' };
  if (/[\u0000-\u001f\u007f]/.test(value)) return { value, error: 'Nickname cannot include control characters.' };
  return { value };
}

export function isCorrectAnswer(question: QuizQuestion, answer: AnswerValue | null): boolean {
  if (answer === null) return false;
  if (question.type === 'type_answer') {
    const accepted = question.acceptedAnswers?.length ? question.acceptedAnswers : [String(question.answer ?? '')];
    return accepted.some((item) => normalizeTypedAnswer(item) === normalizeTypedAnswer(String(answer)));
  }
  if (question.type === 'number_guess') return typeof answer === 'number' && Number.isFinite(answer) && Math.abs(answer - Number(question.answer)) <= (question.tolerance ?? 0);
  if (question.type === 'multi_select') {
    if (!Array.isArray(answer) || !Array.isArray(question.answer)) return false;
    return [...answer].sort().join('\u0000') === [...question.answer].sort().join('\u0000');
  }
  return String(answer) === String(question.answer);
}

export function calculatePracticePoints(question: QuizQuestion, correct: boolean): number {
  if (!correct || question.points === 'none') return 0;
  return question.points === 'double' ? 2000 : 1000;
}

export function cleanPin(value: string): string {
  return value.replace(/\D/g, '').slice(0, 6);
}

export function prepareRoundQuestions<T>(questions: readonly T[], count: number, shuffle: boolean, rng: () => number = Math.random): T[] {
  const list = [...questions];
  if (!list.length) return [];
  if (shuffle && list.length > 1) {
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
  }
  const desired = Math.max(1, Math.min(list.length, Math.floor(count) || list.length));
  return list.slice(0, desired);
}

export function buildCountPresets(total: number): number[] {
  if (total <= 1) return total === 1 ? [1] : [];
  const base = [5, 10, 15, 20, 30].filter((n) => n < total);
  if (!base.includes(total)) base.push(total);
  return base;
}
