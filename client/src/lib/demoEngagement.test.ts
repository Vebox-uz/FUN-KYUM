import { beforeEach, describe, expect, it } from 'vitest';
import { seedQuizzes } from '../data/seed';
import { applyDemoEngagement, recordDemoQuizPlay, setDemoQuizLiked } from './demoEngagement';

describe('demo quiz engagement', () => {
  beforeEach(() => localStorage.clear());

  it('starts demo quizzes at zero and records only explicit likes and plays', () => {
    const quiz = seedQuizzes[0];
    expect(applyDemoEngagement(quiz)).toMatchObject({ likeCount: 0, playCount: 0, liked: false });

    expect(setDemoQuizLiked(quiz.id, true)).toBe(1);
    expect(applyDemoEngagement(quiz)).toMatchObject({ likeCount: 1, playCount: 0, liked: true });

    expect(recordDemoQuizPlay(quiz.id)).toBe(1);
    expect(applyDemoEngagement(quiz)).toMatchObject({ likeCount: 1, playCount: 1, liked: true });
  });

  it('supports unlike and does not change unrelated quizzes', () => {
    const [quiz, otherQuiz] = seedQuizzes;
    setDemoQuizLiked(quiz.id, true);
    expect(setDemoQuizLiked(quiz.id, false)).toBe(0);
    expect(applyDemoEngagement(quiz)).toMatchObject({ likeCount: 0, liked: false });
    expect(applyDemoEngagement(otherQuiz)).toMatchObject({ likeCount: 0, playCount: 0, liked: false });
    expect(recordDemoQuizPlay('not-a-demo-quiz')).toBeNull();
  });
});
