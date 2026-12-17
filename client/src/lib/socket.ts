import { io, type Socket } from 'socket.io-client';
import { useGame } from '../state/game';
import type { PlayerSummary, QuizQuestion } from '../types';

const API_ORIGIN = (import.meta.env.VITE_API_URL || window.location.origin).replace(/\/$/, '');
const SESSION_KEY = 'quizblast:live-session:v1';

export type LiveSession = { role: 'host' | 'player'; pin: string; roomId: string; token: string; hostToken?: string; nickname?: string };
type Ack<T = Record<string, unknown>> = { ok: true; data?: T } | { ok: false; error: { code: string; message: string } };

export function saveLiveSession(session: LiveSession) {
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch { /* Private browsing may disable storage; in-memory play still works. */ }
}
export function readLiveSession(): LiveSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as LiveSession;
    return value && (value.role === 'host' || value.role === 'player') && /^\d{6}$/.test(value.pin) && value.token ? value : null;
  } catch { return null; }
}
export function clearLiveSession() {
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* no-op */ }
}

export class SocketAckError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export function emitAck<T>(socket: Socket, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new SocketAckError('timeout', 'The server took too long to respond. Please try again.')), 12000);
    socket.timeout(10000).emit(event, payload, (err: Error | null, response: Ack<T>) => {
      window.clearTimeout(timeout);
      if (err) return reject(new SocketAckError('interrupted', 'The server is waking up or the connection was interrupted.'));
      if (!response?.ok) return reject(new SocketAckError(response?.error?.code ?? 'request_failed', response?.error?.message ?? 'The request could not be completed.'));
      resolve(response.data as T);
    });
  });
}

function connectSocket(): Socket {
  return io(API_ORIGIN, {
    path: '/socket.io', autoConnect: false, transports: ['polling', 'websocket'], upgrade: true, withCredentials: true,
    reconnection: true, reconnectionAttempts: Infinity, reconnectionDelay: 700, reconnectionDelayMax: 15000,
    randomizationFactor: 0.55, timeout: 15000
  });
}

export function attachGameEvents(socket: Socket, options: { resume?: boolean } = {}): () => void {
  const onLobby = (data: { pin?: string; roomId?: string; title?: string; coverImageUrl?: string | null; coverThumbUrl?: string | null; players?: PlayerSummary[]; liveCount?: number }) => {
    const current = useGame.getState();
    useGame.getState().set({
      phase: 'lobby',
      pin: data.pin ?? current.pin,
      roomId: data.roomId ?? current.roomId,
      title: data.title ?? current.title,
      coverImageUrl: data.coverImageUrl !== undefined ? data.coverImageUrl : current.coverImageUrl,
      coverThumbUrl: data.coverThumbUrl !== undefined ? data.coverThumbUrl : current.coverThumbUrl,
      players: data.players ?? current.players
    });
  };
  const onCountdown = (data: { endsAt: number; serverNow: number }) => useGame.getState().set({ phase: 'countdown', endsAt: data.endsAt, serverOffset: data.serverNow - Date.now() });
  const onQuestion = (data: { question: QuizQuestion; questionIndex: number; questionCount: number; endsAt: number; serverNow: number; answered?: boolean }) => useGame.getState().set({
    phase: 'question', question: data.question, questionIndex: data.questionIndex, questionCount: data.questionCount,
    endsAt: data.endsAt, serverOffset: data.serverNow - Date.now(), answered: data.answered ?? false, myAnswer: null, explanation: null, wasCorrect: false, correctAnswer: null
  });
  const onLocked = (data: { explanation?: string }) => useGame.getState().set({ phase: 'locked', explanation: data.explanation ?? null });
  const onResults = (data: { explanation?: string; leaderboard?: PlayerSummary[]; score?: number; rank?: number; streak?: number; wasCorrect?: boolean; correctAnswer?: string | string[] | number }) => {
    const current = useGame.getState();
    useGame.getState().set({ phase: 'results', explanation: data.explanation ?? null, leaderboard: data.leaderboard ?? current.leaderboard, score: data.score ?? current.score, rank: data.rank ?? current.rank, streak: data.streak ?? current.streak, wasCorrect: data.wasCorrect ?? false, correctAnswer: data.correctAnswer ?? current.correctAnswer });
  };
  const onLeaderboard = (data: { leaderboard: PlayerSummary[] }) => {
    const current = useGame.getState();
    const mine = data.leaderboard.find((player) => player.id === current.playerId);
    useGame.getState().set({ leaderboard: data.leaderboard, ...(mine ? { score: mine.score, rank: mine.rank } : {}) });
  };
  const onPodium = (data: { leaderboard: PlayerSummary[] }) => {
    const current = useGame.getState();
    const mine = data.leaderboard.find((player) => player.id === current.playerId);
    useGame.getState().set({ phase: 'podium', leaderboard: data.leaderboard, ...(mine ? { score: mine.score, rank: mine.rank } : {}) });
  };
  const onClosed = (data: { reason?: string }) => { clearLiveSession(); useGame.getState().set({ phase: 'closed', error: data.reason ?? 'This game has ended.' }); };
  const onError = (data: { message?: string }) => useGame.getState().set({ error: data.message ?? 'Something went wrong.' });
  const onReplaced = () => { clearLiveSession(); useGame.getState().set({ error: 'This session was resumed in another tab.' }); };
  socket.on('lobby:update', onLobby);
  socket.on('game:countdown', onCountdown);
  socket.on('question:show', onQuestion);
  socket.on('question:locked', onLocked);
  socket.on('question:results', onResults);
  socket.on('leaderboard:update', onLeaderboard);
  socket.on('game:podium', onPodium);
  socket.on('room:closed', onClosed);
  socket.on('error:event', onError);
  socket.on('session:replaced', onReplaced);

  const shouldResume = options.resume !== false;
  const session = shouldResume ? readLiveSession() : null;
  let onResumeConnect: (() => void) | null = null;
  if (session) {
    onResumeConnect = () => {
      void emitAck<{ playerId?: string; title?: string; pin?: string; score?: number; rank?: number; streak?: number; coverImageUrl?: string | null; coverThumbUrl?: string | null }>(socket, 'session:resume', { roomId: session.roomId, token: session.token, role: session.role }).then((restored) => {
        const current = useGame.getState();
        useGame.getState().set({ phase: current.phase === 'idle' ? 'lobby' : current.phase, roomId: session.roomId, pin: restored.pin ?? session.pin, playerId: restored.playerId ?? current.playerId, nickname: session.nickname ?? current.nickname, title: restored.title ?? current.title, coverImageUrl: restored.coverImageUrl !== undefined ? restored.coverImageUrl : current.coverImageUrl, coverThumbUrl: restored.coverThumbUrl !== undefined ? restored.coverThumbUrl : current.coverThumbUrl, score: restored.score ?? current.score, rank: restored.rank ?? current.rank, streak: restored.streak ?? current.streak, error: null });
      }).catch((error: Error) => {
        const code = error instanceof SocketAckError ? error.code : '';
        if (code === 'not_found' || code === 'room_not_found' || code === 'unauthorized' || code === 'forbidden') clearLiveSession();
        useGame.getState().set({ error: error.message });
      });
    };
    socket.once('connect', onResumeConnect);
  }
  return () => {
    if (onResumeConnect) socket.off('connect', onResumeConnect);
    socket.off('lobby:update', onLobby); socket.off('game:countdown', onCountdown); socket.off('question:show', onQuestion);
    socket.off('question:locked', onLocked); socket.off('question:results', onResults); socket.off('leaderboard:update', onLeaderboard);
    socket.off('game:podium', onPodium); socket.off('room:closed', onClosed); socket.off('error:event', onError); socket.off('session:replaced', onReplaced);
  };
}

export function createLiveSocket(options: { resume?: boolean } = {}) {
  const socket = connectSocket();
  const cleanupEvents = attachGameEvents(socket, options);
  socket.connect();
  const connectionHandlers: Array<[string, (...args: unknown[]) => void]> = [];
  return {
    socket,
    disconnect: () => { cleanupEvents(); connectionHandlers.forEach(([event, handler]) => socket.off(event, handler)); socket.disconnect(); },
    onConnection: (handler: (connected: boolean, errorMessage?: string | null) => void) => {
      const onConnect = () => handler(true, null);
      const onDisconnect = () => handler(false, null);
      const onError = (err: unknown) => {
        const detail = err instanceof Error ? err.message : '';
        handler(false, detail || 'Unable to reach the live game server.');
      };
      socket.on('connect', onConnect); socket.on('disconnect', onDisconnect); socket.on('connect_error', onError);
      connectionHandlers.push(['connect', onConnect], ['disconnect', onDisconnect], ['connect_error', onError]);
      handler(socket.connected, null);
    }
  };
}
