import { useCallback, useState } from 'react';
import { arcadePoints, nextStreak } from './engine';

export function useScore() {
  const [state, setState] = useState({ score: 0, streak: 0 });
  const award = useCallback((correct: boolean, base = 1000, remainingRatio = 1) => {
    setState((current) => {
      const streak = nextStreak(correct, current.streak);
      return { score: current.score + arcadePoints(correct, base, current.streak, remainingRatio), streak };
    });
  }, []);
  const adjust = useCallback((amount: number) => {
    setState((current) => ({ ...current, score: Math.max(0, current.score + amount) }));
  }, []);
  const reset = useCallback(() => setState({ score: 0, streak: 0 }), []);
  return { ...state, award, adjust, reset };
}
