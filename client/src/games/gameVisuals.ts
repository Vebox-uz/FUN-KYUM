import type { ArcadeMascotVariant } from '../components/ArcadeMascot';
import type { ArcadeGameId, ArcadeTopic } from '../data/arcadeContent';

/** Each game gets a character and a distinct, one-shot reaction rhythm. */
export const GAME_MASCOTS: Record<ArcadeGameId, ArcadeMascotVariant> = {
  hangman: 'animals',
  'word-scramble': 'actions',
  'memory-match': 'objects',
  'tug-of-war': 'nature',
  'true-false-rush': 'food',
  'draw-guess': 'places',
  jeopardy: 'cat',
};

export function gameMascot(gameId: ArcadeGameId, topic?: string): ArcadeMascotVariant {
  const topicVariant = topic ? TOPIC_MASCOTS[topic as ArcadeTopic] : undefined;
  return topicVariant ?? GAME_MASCOTS[gameId];
}

/** Word rounds use artwork that matches the card's actual topic. */
export const TOPIC_MASCOTS: Record<ArcadeTopic, ArcadeMascotVariant> = {
  Animals: 'animals',
  Food: 'food',
  Objects: 'objects',
  Nature: 'nature',
  Places: 'places',
  Actions: 'actions',
};

export function topicMascot(topic: string | undefined): ArcadeMascotVariant {
  return (topic && TOPIC_MASCOTS[topic as ArcadeTopic]) || 'cat';
}

/** Message keys keep the humorous copy in the normal locale-pack system. */
export const MISTAKE_KEYS: Record<ArcadeGameId, string> = {
  hangman: 'mistake.hangman',
  'word-scramble': 'mistake.wordScramble',
  'memory-match': 'mistake.memoryMatch',
  'tug-of-war': 'mistake.tugOfWar',
  'true-false-rush': 'mistake.trueFalseRush',
  'draw-guess': 'mistake.drawGuess',
  jeopardy: 'mistake.jeopardy',
};
