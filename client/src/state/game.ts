import { create } from 'zustand';
import type { PlayerSummary, QuizQuestion } from '../types';

export type GamePhase = 'idle' | 'lobby' | 'countdown' | 'question' | 'locked' | 'results' | 'podium' | 'closed';
type GameState = {
  phase: GamePhase;
  pin: string | null;
  roomId: string | null;
  title: string;
  coverImageUrl: string | null;
  coverThumbUrl: string | null;
  nickname: string;
  playerId: string | null;
  players: PlayerSummary[];
  question: QuizQuestion | null;
  questionIndex: number;
  questionCount: number;
  endsAt: number | null;
  serverOffset: number;
  answered: boolean;
  myAnswer: string | string[] | number | null;
  explanation: string | null;
  leaderboard: PlayerSummary[];
  error: string | null;
  score: number;
  rank: number;
  streak: number;
  wasCorrect: boolean;
  correctAnswer: string | string[] | number | null;
  autoMode: boolean;
  autoAt: number | null;
  myAvatar: string | null;
  set: (values: Partial<Omit<GameState, 'set' | 'reset'>>) => void;
  reset: () => void;
};

const initial = {
  phase: 'idle' as GamePhase, pin: null, roomId: null, title: '', coverImageUrl: null, coverThumbUrl: null, nickname: '', playerId: null,
  players: [], question: null, questionIndex: 0, questionCount: 0, endsAt: null,
  serverOffset: 0, answered: false, myAnswer: null, explanation: null, leaderboard: [], error: null,
  score: 0, rank: 0, streak: 0, wasCorrect: false, correctAnswer: null,
  autoMode: false, autoAt: null, myAvatar: null
};

export const useGame = create<GameState>((set) => ({
  ...initial,
  set: (values) => set(values),
  reset: () => set(initial)
}));
