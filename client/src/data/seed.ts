import type { Quiz, QuizQuestion } from '../types';
import quizCorpus from '../../../scripts/seed/quizzes.json';

const owner = { id: 'quizblast-team', name: 'QuizBlast Team', verified: true, demo: true };
type SeedEntry = {
  title: string;
  description: string;
  category: string;
  difficulty: Quiz['difficulty'];
  background: string;
  questions: Array<{
    type: QuizQuestion['type'];
    prompt: string;
    options: NonNullable<QuizQuestion['options']>;
    answer: NonNullable<QuizQuestion['answer']>;
    acceptedAnswers?: string[];
    tolerance?: number;
    timerSeconds: number;
    points: QuizQuestion['points'];
    explanation?: string;
    imageUrl?: string;
  }>;
};

const corpus = quizCorpus as unknown as SeedEntry[];

export const seedQuizzes: Quiz[] = corpus.map((source, index) => {
  const id = `demo-${String(index + 1).padStart(2, '0')}`;
  const questions: QuizQuestion[] = source.questions.map((question, questionIndex) => ({
    id: `${id}-q${String(questionIndex + 1).padStart(2, '0')}`,
    type: question.type,
    prompt: question.prompt,
    options: question.options.map((answerOption) => ({ ...answerOption })),
    answer: question.answer,
    acceptedAnswers: question.acceptedAnswers ?? [],
    tolerance: question.tolerance ?? 0,
    timerSeconds: question.timerSeconds,
    points: question.points,
    explanation: question.explanation ?? '',
    imageUrl: question.imageUrl
  }));
  return {
    id,
    title: source.title,
    description: source.description,
    category: source.category,
    difficulty: source.difficulty,
    visibility: 'public',
    questions,
    questionCount: questions.length,
    likeCount: 0,
    playCount: 0,
    owner,
    updatedAt: '2026-12-15T00:00:00Z',
    background: source.background
  };
});

export const categories = [
  'General Knowledge', 'Science', 'Nature & Animals', 'Geography', 'History', 'Technology & Coding', 'Math & Logic', 'Movies & Music', 'Sports', 'Food & Cooking', 'Language & Words', 'Riddles & Brain Teasers', 'Fun Facts', 'Space', 'Art & Culture', 'Internet & Memes'
];
