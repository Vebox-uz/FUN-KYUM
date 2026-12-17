import { describe, expect, it } from 'vitest';
import { catalogTitles, getQuizArtwork, isDemoQuiz } from './demoArtwork';
import { seedQuizzes } from './seed';

describe('offline demo quiz library', () => {
  it('contains 60 unique demo quizzes with 900 questions and zeroed counters', () => {
    expect(seedQuizzes).toHaveLength(60);
    expect(seedQuizzes.reduce((total, quiz) => total + quiz.questions.length, 0)).toBe(900);
    expect(new Set(seedQuizzes.map((quiz) => quiz.title)).size).toBe(60);
    expect(new Set(seedQuizzes.map((quiz) => quiz.id)).size).toBe(60);
    for (const quiz of seedQuizzes) {
      expect(isDemoQuiz(quiz.id)).toBe(true);
      expect(quiz.owner.demo).toBeFalsy();
      expect(quiz.likeCount).toBe(0);
      expect(quiz.playCount).toBe(0);
    }
  });

  it('includes focused sets for core and advanced longer-text English grammar topics', () => {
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
      'English Grammar: Passive & Reported Speech',
      'English Grammar: Must vs. Have To (In Context)',
      'English Grammar: Until, Till & Time Clauses',
      'English Grammar: Advanced Conditionals & Wishes',
      'English Grammar: Past Modals & Deduction',
      'English Grammar: Connectors & Complex Sentences',
      'English Grammar: Inversion, Emphasis & Clefts',
      'English Grammar: Verb Patterns & Subjunctive',
      'Reading & Context: Tricky English Sentences'
    ]) expect(titles.has(title)).toBe(true);

    const mustHaveTo = seedQuizzes.find((quiz) => quiz.title === 'English Grammar: Must vs. Have To (In Context)');
    const untilTill = seedQuizzes.find((quiz) => quiz.title === 'English Grammar: Until, Till & Time Clauses');
    expect(mustHaveTo?.difficulty).toBe('hard');
    expect(untilTill?.difficulty).toBe('hard');
    expect(mustHaveTo?.questions.every((q) => q.prompt.length >= 100 && q.prompt.length <= 240)).toBe(true);
    expect(untilTill?.questions.every((q) => q.prompt.length >= 100 && q.prompt.length <= 240)).toBe(true);
    expect(untilTill?.questions.flatMap((q) => q.options?.map((o) => o.text) ?? []).join(' ')).toMatch(/until|till/i);
    expect(seedQuizzes.filter((q) => q.difficulty === 'hard').length).toBeGreaterThanOrEqual(6);
    expect(seedQuizzes.filter((q) => q.difficulty === 'expert').length).toBeGreaterThanOrEqual(2);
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
      expect(question.prompt.length).toBeLessThanOrEqual(240);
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

  it('distributes all 8 generated demo images across the catalog instead of repeating one image', () => {
    const used = new Set(seedQuizzes.map((quiz) => getQuizArtwork(quiz.id, quiz.category, quiz.title)));
    expect(used.size).toBe(8);
    const grammarCovers = new Set(
      seedQuizzes
        .filter((quiz) => quiz.category === 'Language & Words')
        .map((quiz) => getQuizArtwork(quiz.id, quiz.category, quiz.title))
    );
    expect(grammarCovers.size).toBe(8);
  });

  it('does not classify arbitrary IDs as local demos, while still assigning deterministic demo artwork', () => {
    expect(isDemoQuiz('demo-61')).toBe(false);
    expect(isDemoQuiz('demo-space')).toBe(false);
    const artA = getQuizArtwork('550e8400-e29b-41d4-a716-446655440000', 'Science', 'Custom User Quiz');
    const artB = getQuizArtwork('550e8400-e29b-41d4-a716-446655440000', 'Science', 'Custom User Quiz');
    expect(artA).toMatch(/^\/images\/demo-[a-z]+\.jpg$/);
    expect(artA).toBe(artB);
  });

  it('keeps category artwork for server-backed seeded quizzes with UUID IDs', () => {
    expect([...catalogTitles]).toEqual(seedQuizzes.map((quiz) => quiz.title));
    const first = seedQuizzes[0];
    const uuid = '550e8400-e29b-41d4-a716-446655440000';
    expect(isDemoQuiz(uuid)).toBe(false);
    expect(getQuizArtwork(uuid, first.category, first.title)).toBe('/images/demo-space.jpg');
  });
});
