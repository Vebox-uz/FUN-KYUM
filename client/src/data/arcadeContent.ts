import rawContent from '../../../shared/arcade-content.json';

export const ARCADE_GAME_IDS = ['hangman', 'word-scramble', 'memory-match', 'tug-of-war', 'true-false-rush', 'draw-guess', 'jeopardy'] as const;
export type ArcadeGameId = (typeof ARCADE_GAME_IDS)[number];

/** CEFR-inspired learning bands: basic, familiar, advanced, specialized. */
export const ARCADE_LEVELS = ['A1', 'A2', 'B1', 'B2'] as const;
export type ArcadeLevel = (typeof ARCADE_LEVELS)[number];
export const ARCADE_TOPICS = ['Animals', 'Food', 'Objects', 'Nature', 'Places', 'Actions'] as const;
export type ArcadeTopic = (typeof ARCADE_TOPICS)[number];

export interface WordItem {
  id: string;
  word: string;
  level: ArcadeLevel;
  topic: ArcadeTopic;
  hint: string;
}

export interface TriviaItem {
  id: string;
  category: string;
  prompt: string;
  answer: string;
  statement: string;
  isTrue: boolean;
  explanation: string;
  value: number;
  trap: boolean;
}

export type ArcadeItem = WordItem | TriviaItem;

export interface ArcadeContent {
  words: WordItem[];
  trivia: TriviaItem[];
}

export type ArcadeIcon = 'spark' | 'type' | 'users' | 'flag' | 'timer' | 'image' | 'trophy' | 'book';

export interface GameDefinition {
  id: ArcadeGameId;
  title: string;
  eyebrow: string;
  description: string;
  rules: string;
  live: boolean;
  party: boolean;
  content: 'words' | 'trivia';
  icon: ArcadeIcon;
  accent: 'coral' | 'teal' | 'gold' | 'blue' | 'purple' | 'green' | 'orange';
}

export const GAME_DEFINITIONS: Record<ArcadeGameId, GameDefinition> = {
  hangman: {
    id: 'hangman', title: 'Hangman', eyebrow: 'WORD RESCUE', live: true, party: false, content: 'words', icon: 'book', accent: 'coral',
    description: 'Guess the hidden word one letter at a time before the six chances run out.',
    rules: 'Pick a category, reveal letters, and submit the whole word. Correct letters stay on the board; wrong letters use one chance.'
  },
  'word-scramble': {
    id: 'word-scramble', title: 'Word Scramble', eyebrow: 'UNSCRAMBLE', live: true, party: false, content: 'words', icon: 'type', accent: 'teal',
    description: 'Put the jumbled letters back in order and build a combo.',
    rules: 'Read the scrambled letters, type the original word, and beat the clock. Each correct answer grows your streak.'
  },
  'memory-match': {
    id: 'memory-match', title: 'Memory Match', eyebrow: 'PAIR UP', live: false, party: true, content: 'words', icon: 'users', accent: 'gold',
    description: 'Flip cards, find matching pairs, and take turns with two to four players.',
    rules: 'Choose two cards. A matching pair stays face up and earns a point; otherwise the turn passes to the next player.'
  },
  'tug-of-war': {
    id: 'tug-of-war', title: 'Tug of War', eyebrow: 'TEAM PULL', live: true, party: true, content: 'trivia', icon: 'flag', accent: 'blue',
    description: 'Answer questions for your team and pull the rope toward victory.',
    rules: 'Join Team Coral or Team Teal. A correct answer pulls your team forward; the team with the most points wins.'
  },
  'true-false-rush': {
    id: 'true-false-rush', title: 'True or False Rush', eyebrow: '60 SECOND RUSH', live: true, party: false, content: 'trivia', icon: 'timer', accent: 'purple',
    description: 'Race through statements, choose true or false, and protect your streak.',
    rules: 'Read the statement quickly and tap True or False. Correct answers build a combo; wrong answers reset it.'
  },
  'draw-guess': {
    id: 'draw-guess', title: 'Draw & Guess', eyebrow: 'DRAW & GUESS', live: false, party: true, content: 'words', icon: 'image', accent: 'green',
    description: 'Draw a word while another player tries to guess it.',
    rules: 'Pass the device to the drawer. The drawer sees the prompt and sketches; the guesser types the answer before time runs out.'
  },
  jeopardy: {
    id: 'jeopardy', title: 'Jeopardy', eyebrow: 'BONUS BOARD', live: true, party: true, content: 'trivia', icon: 'trophy', accent: 'orange',
    description: 'Choose a category and value, answer the clue, and avoid the hidden traps.',
    rules: 'Pick a tile and type the answer. Correct answers add points; incorrect answers on a trap tile cost points.'
  }
};

export const arcadeContent = rawContent as unknown as ArcadeContent;

export function isArcadeGameId(value: string | undefined): value is ArcadeGameId {
  return Boolean(value && (ARCADE_GAME_IDS as readonly string[]).includes(value));
}

export function getArcadeDefinition(id: ArcadeGameId): GameDefinition {
  return GAME_DEFINITIONS[id];
}

export function getArcadeItems(id: ArcadeGameId): readonly ArcadeItem[] {
  return GAME_DEFINITIONS[id].content === 'words' ? arcadeContent.words : arcadeContent.trivia;
}

export function getWordItems(filters: { level?: ArcadeLevel; topic?: ArcadeTopic } = {}): readonly WordItem[] {
  return arcadeContent.words.filter((item) =>
    (!filters.level || item.level === filters.level) && (!filters.topic || item.topic === filters.topic));
}

export function getTriviaItems(): readonly TriviaItem[] {
  return arcadeContent.trivia;
}

export function arcadeQuizId(id: ArcadeGameId): string {
  return `arcade:${id}`;
}

/** The server prefixes arcade question prompts with the stable content id. */
export function parseArcadeItemId(prompt: string): string | null {
  return /^arcade:([^|]+)\|/.exec(prompt)?.[1] ?? null;
}

export function getArcadeItemForQuestion(id: ArcadeGameId, prompt: string): ArcadeItem | undefined {
  const itemId = parseArcadeItemId(prompt);
  return itemId ? getArcadeItems(id).find((item) => item.id === itemId) : undefined;
}

export function isWordItem(item: ArcadeItem | undefined): item is WordItem {
  return Boolean(item && 'word' in item);
}

export function isTriviaItem(item: ArcadeItem | undefined): item is TriviaItem {
  return Boolean(item && 'prompt' in item);
}
