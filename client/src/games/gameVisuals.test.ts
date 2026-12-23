import { describe, expect, it } from 'vitest';
import { ARCADE_TOPICS } from '../data/arcadeContent';
import { GAME_MASCOTS, TOPIC_MASCOTS, gameMascot, topicMascot } from './gameVisuals';

describe('arcade topic visuals', () => {
  it('has a distinct mascot variant for every word topic', () => {
    expect(Object.keys(TOPIC_MASCOTS).sort()).toEqual([...ARCADE_TOPICS].sort());
    expect(new Set(Object.values(TOPIC_MASCOTS)).size).toBe(ARCADE_TOPICS.length);
    for (const topic of ARCADE_TOPICS) expect(topicMascot(topic)).toBe(TOPIC_MASCOTS[topic]);
    expect(topicMascot('unknown')).toBe('cat');
  });

  it('uses the topic artwork in the catalog and for the current round', () => {
    for (const variant of Object.values(TOPIC_MASCOTS)) expect(Object.values(GAME_MASCOTS)).toContain(variant);
    expect(gameMascot('hangman')).toBe('animals');
    expect(gameMascot('word-scramble')).toBe('actions');
    expect(gameMascot('hangman', 'Food')).toBe('food');
    expect(gameMascot('hangman', 'unknown')).toBe('animals');
  });
});
