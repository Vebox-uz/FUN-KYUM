import { io, type Socket } from 'socket.io-client';
import type { ArcadeGameId } from '../data/arcadeContent';
import { emitAck } from './socket';

const API_ORIGIN = (import.meta.env.VITE_API_URL || window.location.origin).replace(/\/$/, '');
const SESSION_KEY = 'quizblast:arcade-session:v1';

export type ArcadeRole = 'host' | 'player';
export type ArcadePhase = 'lobby' | 'board' | 'question' | 'results' | 'podium' | 'paused' | 'closed';
export type ArcadeTeam = 'coral' | 'teal';

export interface ArcadePlayer {
  id: string;
  nickname: string;
  avatar?: string | null;
  connected: boolean;
  score: number;
  answered: boolean;
  rank: number;
  team: ArcadeTeam;
}
export interface ArcadeTile {
  id: string;
  category: string;
  value: number;
  status: 'hidden' | 'done';
}
export interface ArcadeRound {
  index: number;
  total: number;
  category?: string;
  level?: string;
  topic?: string;
  hint?: string;
  wordLength?: number;
  scrambled?: string;
  prompt?: string;
  statement?: string;
  masked?: string;
  guessed?: string[];
  chances?: number;
  correctAnswer?: string | boolean;
  trap?: boolean;
  explanation?: string;
  timedOut?: boolean;
  answeredBy?: string | null;
  value?: number;
}
export interface ArcadeYou {
  playerId: string;
  nickname: string;
  avatar?: string | null;
  team: ArcadeTeam;
  score: number;
  rank: number;
  streak: number;
  answered: boolean;
  lastCorrect?: boolean | null;
  lastReveal?: { correct: boolean; answer: boolean } | null;
}
export interface ArcadeSnapshot {
  gameId: ArcadeGameId;
  pin: string;
  roomId: string;
  title: string;
  state: ArcadePhase;
  players: ArcadePlayer[];
  liveCount: number;
  locked: boolean;
  roundIndex: number;
  roundCount: number;
  endsAt: number | null;
  serverNow: number;
  teamScores: [number, number];
  ropePosition: number;
  canStart: boolean;
  board: ArcadeTile[] | null;
  activeTile: string | null;
  results: null | {
    correctAnswer?: string | boolean;
    trap?: boolean;
    explanation?: string;
    timedOut?: boolean;
    answeredBy?: string | null;
  };
  round: ArcadeRound;
  you?: ArcadeYou;
}
export interface ArcadeSession {
  role: ArcadeRole;
  gameId: ArcadeGameId;
  pin: string;
  roomId: string;
  token: string;
  hostToken?: string;
  nickname?: string;
  avatar?: string;
}
export interface ArcadeCreateResult {
  roomId: string;
  pin: string;
  hostToken: string;
  rejoinToken: string;
  gameId: ArcadeGameId;
  title: string;
  questionCount: number;
  snapshot: ArcadeSnapshot;
}
export interface ArcadeJoinResult {
  roomId: string;
  playerId: string;
  rejoinToken: string;
  gameId: ArcadeGameId;
  title: string;
  snapshot: ArcadeSnapshot;
}
export interface ArcadeResumeResult {
  playerId?: string;
  pin: string;
  roomId: string;
  gameId: ArcadeGameId;
  title: string;
  state: ArcadePhase;
  snapshot: ArcadeSnapshot;
}

export function readArcadeSession(): ArcadeSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as ArcadeSession;
    return value && (value.role === 'host' || value.role === 'player') && /^\d{6}$/.test(value.pin) && value.roomId && value.token && value.gameId ? value : null;
  } catch { return null; }
}
export function saveArcadeSession(session: ArcadeSession) {
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch { /* In-memory play still works. */ }
}
export function clearArcadeSession() {
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* no-op */ }
}
export function createArcadeSocket() {
  return io(`${API_ORIGIN}/arcade`, {
    path: '/socket.io', autoConnect: false, transports: ['polling', 'websocket'], upgrade: true, withCredentials: true,
    reconnection: true, reconnectionAttempts: Infinity, reconnectionDelay: 700, reconnectionDelayMax: 15000,
    randomizationFactor: 0.55, timeout: 15000,
  });
}
export function arcadeEmit<T>(socket: Socket, event: string, payload: unknown): Promise<T> {
  return emitAck<T>(socket, event, payload);
}
