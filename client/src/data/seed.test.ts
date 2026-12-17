import { describe, expect, it } from 'vitest';
import { catalogTitles, getQuizArtwork, isDemoQuiz } from './demoArtwork';
import { seedQuizzes } from './seed';

describe('offline demo quiz library', () => {
  it('contains 52 unique demo quizzes with 780 questions and zeroed counters', () => {
    expect(seedQuizzes).toHaveLength(52);
    expect(seedQuizzes.reduce((total, quiz) => total + quiz.questions.length, 0)).toBe(780);
    expect(new Set(seedQuizzes.map((quiz) => quiz.title)).size).toBe(52);
    expect(new Set(seedQuizzes.map((quiz) => quiz.id)).size).toBe(52);
    for (const quiz of seedQuizzes) {
      expect(isDemoQuiz(quiz.id)).toBe(true);
      expect(quiz.owner.demo).toBeFalsy();
      expect(quiz.likeCount).toBe(0);
      expect(quiz.playCount).toBe(0);
    }
  });

  it('includes focused sets for common English grammar topics', () => {
    const titles = new Set(seedQuizzes.map((quiz) => quiz.title));
    for (const title of [
      'English Grammar: Present Simple',
      'English Grammar: Present Continuous',
      'English Grammar: Past Simple',
      'English Grammar: Future Forms',
      'English Grammar: Must, Have To, Should & Can',
      'English Grammar: Articles & Quantifiers',
      'English Grammar: Prepositions',
      'English Grammar: Present Perfect',
      'English Grammar: Pronouns & Possessives',
      'English Grammar: Comparatives & Superlatives',
      'English Grammar: Zero, First & Second Conditionals',
      'English Grammar: Passive & Reported Speech'
    ]) expect(titles.has(title)).toBe(true);

    const presentSimple = seedQuizzes.find((quiz) => quiz.title === 'English Grammar: Present Simple');
    const obligations = seedQuizzes.find((quiz) => quiz.title === 'English Grammar: Must, Have To, Should & Can');
    expect(presentSimple?.questions.map((question) => question.prompt).join(' ')).toMatch(/every evening|every Sunday|every Saturday/i);
    expect(obligations?.questions.flatMap((question) => question.options?.map((option) => option.text) ?? []).join(' ')).toMatch(/must not|have to/i);
  });

  it.each(seedQuizzes)('$id ($title) has fifteen valid multiple-choice questions', (quiz) => {
    expect(quiz.questions).toHaveLength(15);
    expect(new Set(quiz.questions.map((question) => question.prompt)).size).toBe(15);
    for (const question of quiz.questions) {
      const options = question.options ?? [];
      const optionIds = options.map((option) => option.id);
      const optionTexts = options.map((option) => option.text.trim().toLocaleLowerCase());
      expect(question.type).toBe('multiple_choice');
      expect(question.prompt.trim().length).toBeGreaterThan(3);
      expect(optionIds).toHaveLength(4);
      expect(new Set(optionIds).size).toBe(4);
      expect(new Set(optionTexts).size).toBe(4);
      expect(options.filter((option) => option.id === question.answer)).toHaveLength(1);
      expect(optionIds).toContain(question.answer);
      expect(question.timerSeconds).toBeGreaterThanOrEqual(5);
      expect(question.timerSeconds).toBeLessThanOrEqual(120);
    }
  });

  it.each(seedQuizzes)('$id ($category) has a local cover image', (quiz) => {
    expect(getQuizArtwork(quiz.id, quiz.category)).toMatch(/^\/images\/demo-[a-z]+\.jpg$/);
  });

  it('does not classify arbitrary IDs as local demos', () => {
    expect(isDemoQuiz('demo-53')).toBe(false);
    expect(isDemoQuiz('demo-space')).toBe(false);
    expect(getQuizArtwork('demo-53', 'Science')).toBe('/images/quiz-universal.jpg');
    expect(getQuizArtwork('not-a-demo', 'Science')).toBe('/images/quiz-universal.jpg');
    expect(getQuizArtwork('550e8400-e29b-41d4-a716-446655440000', 'Science', 'Custom User Quiz')).toBe('/images/quiz-universal.jpg');
  });

  it('keeps category artwork for server-backed seeded quizzes with UUID IDs', () => {
    expect([...catalogTitles]).toEqual(seedQuizzes.map((quiz) => quiz.title));
    const first = seedQuizzes[0];
    const uuid = '550e8400-e29b-41d4-a716-446655440000';
    expect(isDemoQuiz(uuid)).toBe(false);
    expect(getQuizArtwork(uuid, first.category, first.title)).toBe('/images/demo-space.jpg');
  });
});
