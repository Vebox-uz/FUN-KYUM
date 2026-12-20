import { io, type Socket } from 'socket.io-client';
import { useGame, type GamePhase } from '../state/game';
import type { PlayerSummary, QuizQuestion } from '../types';
import { usePreferences } from '../state/preferences';
import { translate } from '../i18n/useI18n';
import { serverErrorMessage } from '../i18n/serverErrors';

const tr = (text: string, vars?: Record<string, string | number>) => {
  try { return translate(usePreferences.getState().locale, text, vars); } catch { return text; }
};
const serverText = (code: string | undefined, fallback: string) => tr(serverErrorMessage(code, fallback) ?? fallback);

const API_ORIGIN = (import.meta.env.VITE_API_URL || window.location.origin).replace(/\/$/, '');
const SESSION_KEY = 'quizblast:live-session:v1';

export type LiveSession = { role: 'host' | 'player'; pin: string; roomId: string; token: string; hostToken?: string; nickname?: string; avatar?: string };
export type LiveSocketOptions = {
  resume?: boolean;
  role?: 'host' | 'player';
  pin?: string;
  allowReconnectResume?: boolean;
};
type Ack<T = Record<string, unknown>> = { ok: true; data?: T } | { ok: false; error: { code: string; message: string } };

const VALID_PHASES = new Set<GamePhase>(['idle', 'lobby', 'countdown', 'question', 'locked', 'results', 'podium', 'closed']);
const FATAL_RESUME_CODES = new Set(['not_found', 'room_not_found', 'unauthorized', 'forbidden']);

function toGamePhase(state?: string): GamePhase | null {
  if (!state) return null;
  return VALID_PHASES.has(state as GamePhase) ? (state as GamePhase) : null;
}

function matchesTarget(session: LiveSession, options: LiveSocketOptions): boolean {
  if (options.role && session.role !== options.role) return false;
  if (options.pin && options.pin !== 'new' && session.pin !== options.pin && session.roomId !== options.pin) return false;
  return true;
}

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
    const timeout = window.setTimeout(() => reject(new SocketAckError('timeout', tr('The server took too long to respond. Please try again.'))), 12000);
    socket.timeout(10000).emit(event, payload, (err: Error | null, response: Ack<T>) => {
      window.clearTimeout(timeout);
      if (err) return reject(new SocketAckError('interrupted', tr('The server is waking up or the connection was interrupted.')));
      if (!response?.ok) {
        const code = response?.error?.code;
        return reject(new SocketAckError(code ?? 'request_failed', serverText(code, response?.error?.message ?? tr('The request could not be completed.'))));
      }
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

export function attachGameEvents(socket: Socket, options: LiveSocketOptions = {}): () => void {
  let disposed = false;
  let seenConnect = false;
  let resumeInFlight = false;
  let resumeSeq = 0;

  const onLobby = (data: {
    pin?: string;
    roomId?: string;
    title?: string;
    questionCount?: number;
    coverImageUrl?: string | null;
    coverThumbUrl?: string | null;
    players?: PlayerSummary[];
    liveCount?: number;
    state?: string;
    autoMode?: boolean;
    autoAt?: number | null;
  }) => {
    const current = useGame.getState();
    // Never revert an active round, podium, or closed screen back to the lobby when
    // the server broadcasts player roster / answer-count updates.
    if (current.phase === 'closed' || current.phase === 'podium') return;
    if (data.state === 'closed') {
      clearLiveSession();
      useGame.getState().set({ phase: 'closed', error: current.error ?? tr('This game has ended.') });
      return;
    }
    const nextPhase: GamePhase = current.phase === 'idle' && (!data.state || data.state === 'lobby')
      ? 'lobby'
      : current.phase;
    useGame.getState().set({
      phase: nextPhase,
      pin: data.pin ?? current.pin,
      roomId: data.roomId ?? current.roomId,
      title: data.title ?? current.title,
      questionCount: typeof data.questionCount === 'number' ? data.questionCount : current.questionCount,
      coverImageUrl: data.coverImageUrl !== undefined ? data.coverImageUrl : current.coverImageUrl,
      coverThumbUrl: data.coverThumbUrl !== undefined ? data.coverThumbUrl : current.coverThumbUrl,
      players: data.players ?? current.players,
      autoMode: typeof data.autoMode === 'boolean' ? data.autoMode : current.autoMode,
      autoAt: data.autoAt !== undefined ? data.autoAt : current.autoAt
    });
  };
  const onCountdown = (data: { endsAt: number; serverNow: number; questionIndex?: number; questionCount?: number; autoMode?: boolean; autoAt?: number | null }) => {
    const current = useGame.getState();
    if (current.phase === 'closed') return;
    useGame.getState().set({
      phase: 'countdown',
      endsAt: data.endsAt,
      serverOffset: data.serverNow - Date.now(),
      ...(typeof data.questionIndex === 'number' ? { questionIndex: data.questionIndex } : {}),
      ...(typeof data.questionCount === 'number' ? { questionCount: data.questionCount } : {}),
      ...(typeof data.autoMode === 'boolean' ? { autoMode: data.autoMode } : {}),
      autoAt: null,
      answered: false,
      myAnswer: null,
      explanation: null,
      wasCorrect: false,
      correctAnswer: null,
      error: null
    });
  };
  const onQuestion = (data: { question: QuizQuestion; questionIndex: number; questionCount: number; endsAt: number; serverNow: number; answered?: boolean }) => {
    const current = useGame.getState();
    if (current.phase === 'closed') return;
    useGame.getState().set({
      phase: 'question', question: data.question, questionIndex: data.questionIndex, questionCount: data.questionCount,
      endsAt: data.endsAt, serverOffset: data.serverNow - Date.now(), answered: data.answered ?? false, myAnswer: null, explanation: null, wasCorrect: false, correctAnswer: null, error: null
    });
  };
  const onLocked = (data: { explanation?: string }) => {
    const current = useGame.getState();
    if (current.phase === 'closed' || current.phase === 'podium') return;
    useGame.getState().set({ phase: 'locked', explanation: data.explanation ?? null });
  };
  const onResults = (data: { explanation?: string; leaderboard?: PlayerSummary[]; score?: number; rank?: number; streak?: number; wasCorrect?: boolean; correctAnswer?: string | string[] | number; autoMode?: boolean; autoAt?: number | null }) => {
    const current = useGame.getState();
    if (current.phase === 'closed' || current.phase === 'podium') return;
    useGame.getState().set({ phase: 'results', explanation: data.explanation ?? null, leaderboard: data.leaderboard ?? current.leaderboard, score: data.score ?? current.score, rank: data.rank ?? current.rank, streak: data.streak ?? current.streak, wasCorrect: data.wasCorrect ?? false, correctAnswer: data.correctAnswer ?? current.correctAnswer, autoMode: typeof data.autoMode === 'boolean' ? data.autoMode : current.autoMode, autoAt: data.autoAt !== undefined ? data.autoAt : current.autoAt });
  };
  const onLeaderboard = (data: { leaderboard: PlayerSummary[] }) => {
    const current = useGame.getState();
    const mine = data.leaderboard.find((player) => player.id === current.playerId);
    useGame.getState().set({ leaderboard: data.leaderboard, ...(mine ? { score: mine.score, rank: mine.rank } : {}) });
  };
  const onPodium = (data: { leaderboard: PlayerSummary[] }) => {
    clearLiveSession();
    const current = useGame.getState();
    const mine = data.leaderboard.find((player) => player.id === current.playerId);
    useGame.getState().set({ phase: 'podium', leaderboard: data.leaderboard, error: null, ...(mine ? { score: mine.score, rank: mine.rank } : {}) });
  };
  const onResumed = (data: { endsAt?: number | null; serverNow?: number; autoMode?: boolean; autoAt?: number | null }) => {
    const current = useGame.getState();
    if (current.phase === 'closed' || current.phase === 'podium') return;
    if (typeof data.endsAt === 'number') {
      useGame.getState().set({ endsAt: data.endsAt, serverOffset: (data.serverNow ?? Date.now()) - Date.now() });
    }
    if (typeof data.autoMode === 'boolean' || data.autoAt !== undefined) {
      useGame.getState().set({
        ...(typeof data.autoMode === 'boolean' ? { autoMode: data.autoMode } : {}),
        ...(data.autoAt !== undefined ? { autoAt: data.autoAt } : {})
      });
    }
  };
  const onAuto = (data: { autoMode?: boolean; autoAt?: number | null }) => {
    const current = useGame.getState();
    if (current.phase === 'closed' || current.phase === 'podium') return;
    useGame.getState().set({
      autoMode: typeof data.autoMode === 'boolean' ? data.autoMode : current.autoMode,
      autoAt: data.autoAt !== undefined ? data.autoAt : current.autoAt
    });
  };
  const onClosed = (data: { reason?: string; code?: string }) => {
    clearLiveSession();
    const message = data.code ? serverText(data.code, data.reason ?? 'The game ended.') : tr(data.reason ?? 'This game has ended.');
    useGame.getState().set({ phase: 'closed', error: message });
  };
  const onError = (data: { message?: string; code?: string }) => useGame.getState().set({ error: data.code ? serverText(data.code, data.message ?? 'Something went wrong.') : tr(data.message ?? 'Something went wrong.') });
  const onReplaced = () => {
    clearLiveSession();
    useGame.getState().set({ phase: 'closed', error: tr('This session was resumed in another tab.') });
  };

  socket.on('lobby:update', onLobby);
  socket.on('game:countdown', onCountdown);
  socket.on('question:show', onQuestion);
  socket.on('question:locked', onLocked);
  socket.on('question:results', onResults);
  socket.on('leaderboard:update', onLeaderboard);
  socket.on('game:podium', onPodium);
  socket.on('game:resumed', onResumed);
  socket.on('game:auto', onAuto);
  socket.on('room:closed', onClosed);
  socket.on('error:event', onError);
  socket.on('session:replaced', onReplaced);

  const attemptResume = (isReconnect: boolean) => {
    if (disposed || resumeInFlight) return;
    if (!isReconnect && options.resume === false) return;
    if (isReconnect && options.allowReconnectResume === false) return;
    const current = useGame.getState();
    if (current.phase === 'closed' || current.phase === 'podium') return;
    const session = readLiveSession();
    if (!session || !matchesTarget(session, options)) return;

    resumeInFlight = true;
    const seq = ++resumeSeq;
    void emitAck<{
      playerId?: string;
      title?: string;
      pin?: string;
      state?: string;
      questionCount?: number;
      score?: number;
      rank?: number;
      streak?: number;
      coverImageUrl?: string | null;
      coverThumbUrl?: string | null;
      autoMode?: boolean;
      autoAt?: number | null;
    }>(socket, 'session:resume', { roomId: session.roomId, token: session.token, role: session.role })
      .then((restored) => {
        if (seq !== resumeSeq) return;
        resumeInFlight = false;
        if (disposed) return;
        const latestSession = readLiveSession();
        const latest = useGame.getState();
        // Ignore stale resume responses if the user already ended or left the room.
        if (!latestSession || latestSession.roomId !== session.roomId || latestSession.token !== session.token) return;
        if (latest.phase === 'closed') return;
        const serverPhase = toGamePhase(restored.state);
        const nextPhase: GamePhase = serverPhase
          ? (serverPhase === 'podium' || serverPhase === 'closed' ? serverPhase : (latest.phase === 'idle' || latest.phase === 'lobby' ? serverPhase : latest.phase))
          : (latest.phase === 'idle' ? 'lobby' : latest.phase);
        if (nextPhase === 'podium' || nextPhase === 'closed') clearLiveSession();
        useGame.getState().set({
          phase: nextPhase,
          roomId: session.roomId,
          pin: restored.pin ?? session.pin,
          playerId: restored.playerId ?? latest.playerId,
          nickname: session.nickname ?? latest.nickname,
          title: restored.title ?? latest.title,
          questionCount: typeof restored.questionCount === 'number' ? restored.questionCount : latest.questionCount,
          coverImageUrl: restored.coverImageUrl !== undefined ? restored.coverImageUrl : latest.coverImageUrl,
          coverThumbUrl: restored.coverThumbUrl !== undefined ? restored.coverThumbUrl : latest.coverThumbUrl,
          myAvatar: session.avatar ?? latest.myAvatar,
          autoMode: typeof restored.autoMode === 'boolean' ? restored.autoMode : latest.autoMode,
          autoAt: restored.autoAt !== undefined ? restored.autoAt : latest.autoAt,
          score: restored.score ?? latest.score,
          rank: restored.rank ?? latest.rank,
          streak: restored.streak ?? latest.streak,
          error: null
        });
      })
      .catch((error: Error) => {
        if (seq !== resumeSeq) return;
        resumeInFlight = false;
        if (disposed) return;
        const code = error instanceof SocketAckError ? error.code : '';
        if (FATAL_RESUME_CODES.has(code)) {
          clearLiveSession();
          useGame.getState().set({ phase: 'closed', error: error.message });
        } else {
          useGame.getState().set({ error: error.message });
        }
      });
  };

  const onConnect = () => {
    const isReconnect = seenConnect;
    seenConnect = true;
    attemptResume(isReconnect);
  };
  const onDisconnect = () => {
    // Allow the next connection to resume immediately even if the previous
    // session:resume ack never completed before the transport dropped.
    resumeSeq += 1;
    resumeInFlight = false;
  };
  socket.on('connect', onConnect);
  socket.on('disconnect', onDisconnect);

  return () => {
    disposed = true;
    resumeSeq += 1;
    socket.off('connect', onConnect);
    socket.off('disconnect', onDisconnect);
    socket.off('lobby:update', onLobby); socket.off('game:countdown', onCountdown); socket.off('question:show', onQuestion);
    socket.off('question:locked', onLocked); socket.off('question:results', onResults); socket.off('leaderboard:update', onLeaderboard);
    socket.off('game:podium', onPodium); socket.off('game:resumed', onResumed); socket.off('game:auto', onAuto); socket.off('room:closed', onClosed);
    socket.off('error:event', onError); socket.off('session:replaced', onReplaced);
  };
}

export function createLiveSocket(options: LiveSocketOptions = {}) {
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
