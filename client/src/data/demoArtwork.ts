const UNIVERSAL_ARTWORK = '/images/quiz-universal.jpg';
const artworkByCategory: Record<string, string> = {
  Space: '/images/demo-space.jpg',
  Science: '/images/demo-brain.jpg',
  'Math & Logic': '/images/demo-brain.jpg',
  'Riddles & Brain Teasers': '/images/demo-brain.jpg',
  'Nature & Animals': '/images/demo-nature.jpg',
  Geography: '/images/demo-world.jpg',
  History: '/images/demo-history.jpg',
  'Art & Culture': '/images/demo-history.jpg',
  'Technology & Coding': '/images/demo-code.jpg',
  'Internet & Memes': '/images/demo-code.jpg',
  'Food & Cooking': '/images/demo-food.jpg',
  'Language & Words': '/images/demo-word.jpg',
  'Movies & Music': '/images/demo-word.jpg',
  Sports: '/images/demo-world.jpg',
  'General Knowledge': '/images/demo-brain.jpg'
};
const fallbackArtwork = [
  '/images/demo-space.jpg', '/images/demo-brain.jpg', '/images/demo-nature.jpg', '/images/demo-world.jpg',
  '/images/demo-code.jpg', '/images/demo-food.jpg', '/images/demo-history.jpg', '/images/demo-word.jpg'
];
const DEMO_QUIZ_COUNT = 52;
const demoIdPattern = /^demo-(\d{2})$/;

export function isDemoQuiz(quizId: string): boolean {
  const number = Number(demoIdPattern.exec(quizId)?.[1]);
  return Number.isInteger(number) && number >= 1 && number <= DEMO_QUIZ_COUNT;
}

export function getQuizArtwork(quizId: string, category?: string): string {
  const match = demoIdPattern.exec(quizId);
  if (!match) return UNIVERSAL_ARTWORK;
  const number = Number(match[1]);
  if (number < 1 || number > DEMO_QUIZ_COUNT) return UNIVERSAL_ARTWORK;
  return (category && artworkByCategory[category]) || fallbackArtwork[(number - 1) % fallbackArtwork.length];
}
