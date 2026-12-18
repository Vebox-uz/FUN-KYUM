import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Socket } from 'socket.io-client';
import { attachGameEvents, readLiveSession, saveLiveSession } from './socket';
import { useGame } from '../state/game';

function createFakeSocket() {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const emit = vi.fn();
  const socket = {
    connected: false,
    connect: vi.fn(),
    disconnect: vi.fn(),
    on: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
      return socket;
    }),
    once: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
      const wrapped = (...args: unknown[]) => {
        listeners.get(event)?.delete(wrapped);
        fn(...args);
      };
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(wrapped);
      return socket;
    }),
    off: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
      listeners.get(event)?.delete(fn);
      return socket;
    }),
    timeout: vi.fn(() => ({ emit }))
  };
  const trigger = (event: string, ...args: unknown[]) => {
    if (event === 'connect') socket.connected = true;
    if (event === 'disconnect') socket.connected = false;
    for (const fn of [...(listeners.get(event) ?? [])]) fn(...args);
  };
  return { socket: socket as unknown as Socket, raw: socket, emit, trigger };
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  useGame.getState().reset();
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.doUnmock('socket.io-client');
});

describe('live socket lifecycle fixes', () => {
  it('never reverts an active question, countdown, results, podium, or closed phase back to lobby on lobby:update', () => {
    const { socket, trigger } = createFakeSocket();
    const detach = attachGameEvents(socket, { resume: false });

    trigger('lobby:update', { pin: '123456', roomId: 'r1', title: 'Space', players: [{ id: 'p1', nickname: 'Ali', connected: true, score: 0, answered: false, rank: 1 }], state: 'lobby' });
    expect(useGame.getState().phase).toBe('lobby');

    trigger('game:countdown', { endsAt: Date.now() + 3000, serverNow: Date.now(), questionIndex: 0, questionCount: 2 });
    expect(useGame.getState().phase).toBe('countdown');
    trigger('lobby:update', { pin: '123456', players: [{ id: 'p1', nickname: 'Ali', connected: true, score: 0, answered: false, rank: 1 }], state: 'countdown' });
    expect(useGame.getState().phase).toBe('countdown');

    // Server emits lobby:update right after question:show and after player:answer.
    trigger('question:show', {
      question: { id: 'q1', type: 'multiple_choice', prompt: 'Largest planet?', options: [{ id: 'a', text: 'Jupiter' }, { id: 'b', text: 'Mars' }], timerSeconds: 20, points: 'standard' },
      questionIndex: 0,
      questionCount: 2,
      endsAt: Date.now() + 20000,
      serverNow: Date.now()
    });
    expect(useGame.getState().phase).toBe('question');
    trigger('lobby:update', { pin: '123456', players: [{ id: 'p1', nickname: 'Ali', connected: true, score: 0, answered: true, rank: 1 }], state: 'question' });
    expect(useGame.getState().phase).toBe('question');
    expect(useGame.getState().players[0].answered).toBe(true);

    trigger('question:results', { explanation: 'Jupiter is largest.', correctAnswer: 'a', leaderboard: [] });
    expect(useGame.getState().phase).toBe('results');
    trigger('lobby:update', { pin: '123456', state: 'results' });
    expect(useGame.getState().phase).toBe('results');

    saveLiveSession({ role: 'player', pin: '123456', roomId: 'r1', token: 'tok', nickname: 'Ali' });
    trigger('game:podium', { leaderboard: [{ id: 'p1', nickname: 'Ali', connected: true, score: 1000, answered: true, rank: 1 }] });
    expect(useGame.getState().phase).toBe('podium');
    expect(readLiveSession()).toBeNull();
    // Disconnect broadcast after podium must not pull user back into lobby.
    trigger('lobby:update', { pin: '123456', players: [], state: 'lobby' });
    expect(useGame.getState().phase).toBe('podium');

    detach();
  });

  it('does not resume a mismatched PIN or role, and resumes automatically on subsequent reconnects', async () => {
    saveLiveSession({ role: 'host', pin: '111111', roomId: 'r-old', token: 'tok-old', hostToken: 'ht' });
    const { socket, emit, trigger } = createFakeSocket();
    emit.mockImplementation((event: string, _payload: unknown, ack?: (err: null, res: unknown) => void) => {
      if (event === 'session:resume' && ack) {
        ack(null, { ok: true, data: { playerId: 'p2', pin: '222222', title: 'Quiz', state: 'question', questionCount: 5, score: 500, rank: 1, streak: 1 } });
      }
    });

    const detach = attachGameEvents(socket, { resume: true, role: 'player', pin: '222222' });
    trigger('connect');
    expect(emit).not.toHaveBeenCalled();

    // Now the player joins room 222222, then disconnects and reconnects.
    saveLiveSession({ role: 'player', pin: '222222', roomId: 'r-new', token: 'tok-new', nickname: 'Sara' });
    useGame.getState().set({ phase: 'lobby', pin: '222222', roomId: 'r-new', playerId: 'p2' });
    trigger('disconnect');
    trigger('connect');

    await waitFor(() => expect(emit).toHaveBeenCalledWith(
      'session:resume',
      { roomId: 'r-new', token: 'tok-new', role: 'player' },
      expect.any(Function)
    ));
    expect(useGame.getState().phase).toBe('question');
    detach();
  });

  it('HostPage ends an active game cleanly, clears sessionStorage, and allows starting when room is locked', async () => {
    const fake = createFakeSocket();
    let endAck: ((err: null, res: unknown) => void) | undefined;
    fake.emit.mockImplementation((event: string, _payload: unknown, ack?: (err: null, res: unknown) => void) => {
      if (event === 'session:resume' && ack) {
        ack(null, { ok: true, data: { pin: '654321', title: 'Math', state: 'lobby', questionCount: 3 } });
      } else if (event === 'host:lock' && ack) {
        ack(null, { ok: true, data: { accepted: true } });
      } else if (event === 'host:end' && ack) {
        endAck = ack;
      }
    });

    vi.doMock('socket.io-client', () => ({ io: () => fake.raw }));
    saveLiveSession({ role: 'host', pin: '654321', roomId: 'room-654', token: 'rt', hostToken: 'ht-secret' });

    const { default: HostPage } = await import('../pages/HostPage');
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/host/654321']}>
        <Routes><Route path="/host/:roomId" element={<HostPage />} /></Routes>
      </MemoryRouter>
    );

    act(() => {
      fake.trigger('connect');
      fake.trigger('lobby:update', {
        pin: '654321',
        roomId: 'room-654',
        title: 'Math',
        players: [{ id: 'p1', nickname: 'Ali', connected: true, score: 0, answered: false, rank: 1 }],
        state: 'lobby'
      });
    });

    await screen.findByText('Ali');
    await user.click(screen.getByRole('button', { name: /Lock room/i }));
    expect(screen.getByRole('button', { name: /Start game/i })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: /End game/i }));
    const confirmButtons = screen.getAllByRole('button', { name: /End game/i });
    await user.click(confirmButtons[confirmButtons.length - 1]);

    expect(readLiveSession()).toBeNull();
    expect(fake.emit).toHaveBeenCalledWith('host:end', { hostToken: 'ht-secret' }, expect.any(Function));
    act(() => {
      fake.trigger('room:closed', { reason: 'The host ended this game.' });
      endAck?.(null, { ok: true, data: { accepted: true } });
      // Stray lobby update after close must not reopen the room.
      fake.trigger('lobby:update', { pin: '654321', players: [], state: 'lobby' });
    });

    expect(await screen.findByRole('heading', { name: /This game has ended/i })).toBeInTheDocument();
  });

  it('PlayerPage stays on the closed screen after room:closed clears sessionStorage and does not drop back to the join form', async () => {
    const fake = createFakeSocket();
    fake.emit.mockImplementation((event: string, _payload: unknown, ack?: (err: null, res: unknown) => void) => {
      if (event === 'player:join' && ack) {
        ack(null, { ok: true, data: { roomId: 'room-9', playerId: 'p9', rejoinToken: 'tok-9', title: 'History' } });
      }
    });
    vi.doMock('socket.io-client', () => ({ io: () => fake.raw }));

    const { default: PlayerPage } = await import('../pages/PlayerPage');
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/play/777888']}>
        <Routes>
          <Route path="/play/:pin" element={<PlayerPage />} />
          <Route path="/" element={<div>Home page</div>} />
        </Routes>
      </MemoryRouter>
    );

    act(() => { fake.trigger('connect'); });
    await user.type(screen.getByLabelText(/YOUR NICKNAME/i), 'Aziz');
    await user.click(screen.getByRole('button', { name: /Join the room/i }));
    expect(await screen.findByText(/Aziz\./i)).toBeInTheDocument();
    expect(readLiveSession()?.pin).toBe('777888');

    act(() => {
      fake.trigger('room:closed', { reason: 'The host ended this game.' });
    });

    expect(readLiveSession()).toBeNull();
    expect(await screen.findByRole('heading', { name: /This round has wrapped up/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/YOUR NICKNAME/i)).not.toBeInTheDocument();
  });

  it('PlayerPage Leave clears sessionStorage and resets game state', async () => {
    const fake = createFakeSocket();
    fake.emit.mockImplementation((event: string, _payload: unknown, ack?: (err: null, res: unknown) => void) => {
      if (event === 'player:join' && ack) {
        ack(null, { ok: true, data: { roomId: 'room-5', playerId: 'p5', rejoinToken: 'tok-5', title: 'Geo' } });
      } else if (event === 'player:leave' && ack) {
        ack(null, { ok: true, data: { left: true } });
      }
    });
    vi.doMock('socket.io-client', () => ({ io: () => fake.raw }));

    const { default: PlayerPage } = await import('../pages/PlayerPage');
    const { useGame: activeGame } = await import('../state/game');
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/play/333444']}>
        <Routes>
          <Route path="/play/:pin" element={<PlayerPage />} />
          <Route path="/" element={<div>Home page</div>} />
        </Routes>
      </MemoryRouter>
    );

    act(() => { fake.trigger('connect'); });
    await user.type(screen.getByLabelText(/YOUR NICKNAME/i), 'Madina');
    await user.click(screen.getByRole('button', { name: /Join the room/i }));
    await screen.findByText(/Madina\./i);

    await user.click(screen.getByRole('button', { name: /Leave/i }));
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(readLiveSession()).toBeNull();
    expect(activeGame.getState().phase).toBe('idle');
    expect(fake.emit).toHaveBeenCalledWith('player:leave', {}, expect.any(Function));
  });

  it('ignores a stale in-flight session:resume that resolves after End game clears sessionStorage', async () => {
    saveLiveSession({ role: 'host', pin: '445566', roomId: 'r-445', token: 'tok-445', hostToken: 'ht-445' });
    let resumeAck: ((err: null, res: unknown) => void) | undefined;
    const { socket, emit, trigger } = createFakeSocket();
    emit.mockImplementation((event: string, _payload: unknown, ack?: (err: null, res: unknown) => void) => {
      if (event === 'session:resume' && ack) resumeAck = ack;
    });

    const detach = attachGameEvents(socket, { resume: true, role: 'host', pin: '445566' });
    trigger('connect');
    expect(resumeAck).toBeDefined();

    // Host clicks End game before the resume ack comes back.
    sessionStorage.clear();
    useGame.getState().set({ phase: 'closed', error: 'You ended this game.' });
    resumeAck?.(null, { ok: true, data: { pin: '445566', title: 'Stale', state: 'lobby', questionCount: 5 } });
    await Promise.resolve();
    await Promise.resolve();

    expect(useGame.getState().phase).toBe('closed');
    expect(readLiveSession()).toBeNull();
    detach();
  });

  it('retries session:resume immediately after disconnecting mid-resume and ignores the superseded ack', async () => {
    saveLiveSession({ role: 'player', pin: '778899', roomId: 'r-778', token: 'tok-778', nickname: 'Lola' });
    const acks: Array<(err: Error | null, res?: unknown) => void> = [];
    const { socket, emit, trigger } = createFakeSocket();
    emit.mockImplementation((event: string, _payload: unknown, ack?: (err: Error | null, res?: unknown) => void) => {
      if (event === 'session:resume' && ack) acks.push(ack);
    });

    const detach = attachGameEvents(socket, { resume: true, role: 'player', pin: '778899' });
    trigger('connect');
    expect(acks).toHaveLength(1);

    // Drop before the first ack returns and reconnect immediately.
    trigger('disconnect');
    trigger('connect');
    expect(acks).toHaveLength(2);

    // Stale failure from the dropped connection must not overwrite the restored session.
    acks[0](null, { ok: false, error: { code: 'room_not_found', message: 'Stale error' } });
    await Promise.resolve();
    expect(useGame.getState().phase).not.toBe('closed');
    expect(readLiveSession()?.pin).toBe('778899');

    acks[1](null, { ok: true, data: { playerId: 'p9', pin: '778899', title: 'Science', state: 'results', questionCount: 4, score: 1200, rank: 1, streak: 2 } });
    await waitFor(() => expect(useGame.getState().phase).toBe('results'));
    expect(useGame.getState().score).toBe(1200);
    detach();
  });
});
