const DEMO_ARTWORK = [
  '/images/demo-space.jpg',
  '/images/demo-brain.jpg',
  '/images/demo-nature.jpg',
  '/images/demo-world.jpg',
  '/images/demo-code.jpg',
  '/images/demo-food.jpg',
  '/images/demo-history.jpg',
  '/images/demo-word.jpg'
] as const;

const UNIVERSAL_ARTWORK = '/images/quiz-universal.jpg';

const categoryArtworkPools: Record<string, readonly string[]> = {
  Space: ['/images/demo-space.jpg', '/images/demo-world.jpg', '/images/demo-brain.jpg'],
  Science: ['/images/demo-brain.jpg', '/images/demo-space.jpg', '/images/demo-nature.jpg', '/images/demo-code.jpg', '/images/demo-food.jpg', '/images/demo-world.jpg'],
  'Math & Logic': ['/images/demo-brain.jpg', '/images/demo-code.jpg', '/images/demo-space.jpg'],
  'Riddles & Brain Teasers': ['/images/demo-brain.jpg', '/images/demo-word.jpg', '/images/demo-history.jpg', '/images/demo-space.jpg'],
  'Nature & Animals': ['/images/demo-nature.jpg', '/images/demo-world.jpg', '/images/demo-space.jpg', '/images/demo-food.jpg', '/images/demo-brain.jpg'],
  Geography: ['/images/demo-world.jpg', '/images/demo-nature.jpg', '/images/demo-history.jpg', '/images/demo-space.jpg'],
  History: ['/images/demo-history.jpg', '/images/demo-world.jpg', '/images/demo-word.jpg'],
  'Art & Culture': ['/images/demo-history.jpg', '/images/demo-word.jpg', '/images/demo-world.jpg', '/images/demo-food.jpg'],
  'Technology & Coding': ['/images/demo-code.jpg', '/images/demo-brain.jpg', '/images/demo-space.jpg', '/images/demo-world.jpg'],
  'Internet & Memes': ['/images/demo-code.jpg', '/images/demo-word.jpg', '/images/demo-brain.jpg'],
  'Food & Cooking': ['/images/demo-food.jpg', '/images/demo-nature.jpg', '/images/demo-world.jpg'],
  'Language & Words': [
    '/images/demo-word.jpg',
    '/images/demo-history.jpg',
    '/images/demo-brain.jpg',
    '/images/demo-world.jpg',
    '/images/demo-space.jpg',
    '/images/demo-nature.jpg',
    '/images/demo-code.jpg',
    '/images/demo-food.jpg'
  ],
  'Movies & Music': ['/images/demo-word.jpg', '/images/demo-history.jpg', '/images/demo-space.jpg'],
  Sports: ['/images/demo-world.jpg', '/images/demo-nature.jpg', '/images/demo-brain.jpg'],
  'Fun Facts': ['/images/demo-space.jpg', '/images/demo-world.jpg', '/images/demo-food.jpg', '/images/demo-nature.jpg'],
  'General Knowledge': DEMO_ARTWORK
};

export const catalogTitles = [
  'Solar System, Up Close',
  'Planet Earth: A Moving World',
  'Human Body: The Working Parts',
  'Cells: Tiny Worlds Within Us',
  'Everyday Chemistry',
  'Physics in Motion',
  'Energy, Circuits, and Signals',
  'Wild Mammals',
  'Birds: Feathers and Flight',
  'Ocean Life: Blue Planet',
  'Plants, Fungi, and Forests',
  'Ecosystems and the Living Planet',
  'World Geography: Land and Water',
  'Capitals Around the Map',
  'Map Skills and Coordinates',
  'Ancient Worlds and Ideas',
  'Modern History: Turning Points',
  'Coding Foundations',
  'How the Web Works',
  'Smart and Safer Online',
  'AI and Data: Clear Thinking',
  'Numbers, Patterns, and Percents',
  'Reasoning Gym',
  'Puzzles and Word Logic',
  'The Kitchen Lab',
  'Ingredients Around the World',
  'Nutrition, Taste, and the Senses',
  'Stories, Books, and Big Ideas',
  'Word Roots and Grammar',
  'Art Materials and Movements',
  'Architecture and Design Basics',
  'Sound Check: Music and Instruments',
  'Filmcraft: From Script to Screen',
  'Sports Rules: A Quick Playbook',
  'Football and the Olympic Stage',
  'Internet Culture and Memes',
  'World Flags and Symbols',
  'Materials and How We Use Them',
  'Weather and Climate Patterns',
  'Bright General Knowledge',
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
] as const;

const DEMO_QUIZ_COUNT = catalogTitles.length;
const demoIdPattern = /^demo-(\d{2})$/;
const catalogIndexByTitle = new Map<string, number>(catalogTitles.map((title, index) => [title, index]));

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function isDemoQuiz(quizId: string): boolean {
  const number = Number(demoIdPattern.exec(quizId)?.[1]);
  return Number.isInteger(number) && number >= 1 && number <= DEMO_QUIZ_COUNT;
}

export function getQuizArtwork(quizId: string, category?: string, title?: string): string {
  const pool = (category && categoryArtworkPools[category]) || DEMO_ARTWORK;
  if (!pool.length) return UNIVERSAL_ARTWORK;

  const match = demoIdPattern.exec(quizId);
  let catalogIndex: number | undefined;
  if (match) {
    const number = Number(match[1]);
    if (Number.isInteger(number) && number >= 1 && number <= DEMO_QUIZ_COUNT) catalogIndex = number - 1;
  } else if (title) {
    catalogIndex = catalogIndexByTitle.get(title);
  }

  if (catalogIndex !== undefined) {
    if (catalogIndex === 0) return pool[0];
    return pool[catalogIndex % pool.length];
  }

  const key = (title?.trim() || quizId.trim()).toLocaleLowerCase();
  if (!key) return UNIVERSAL_ARTWORK;
  return pool[hashSeed(key) % pool.length];
}
