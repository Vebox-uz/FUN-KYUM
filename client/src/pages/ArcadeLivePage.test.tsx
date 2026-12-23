import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Socket } from 'socket.io-client';
import type { ArcadeSnapshot } from '../lib/arcadeSocket';

function snapshot(state: ArcadeSnapshot['state'] = 'lobby'): ArcadeSnapshot {
  return {
    gameId: 'hangman', pin: '123456', roomId: 'room-1', title: 'Hangman', state,
    players: [{ id: 'p1', nickname: 'Aziz', connected: true, score: 500, answered: false, rank: 1, team: 'coral' }],
    liveCount: 1, locked: false, roundIndex: 0, roundCount: 8, endsAt: state === 'question' ? Date.now() + 30000 : null,
    serverNow: Date.now(), teamScores: [0, 0], ropePosition: 50, canStart: true, board: null, activeTile: null, results: null,
    round: { index: 0, total: 8, category: 'Animals', topic: 'Animals', level: 'A2', hint: 'A huge land mammal with a long trunk and tusks.', wordLength: 8, masked: 'e _ _ _ _ _ _ _', guessed: ['e'], chances: 6 },
    you: { playerId: 'p1', nickname: 'Aziz', team: 'coral', score: 500, rank: 1, streak: 2, answered: false, lastCorrect: null, lastReveal: null },
  };
}

function fakeSocket() {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const emit = vi.fn();
  const raw = {
    connected: false,
    connect: vi.fn(), disconnect: vi.fn(),
    on: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set()); listeners.get(event)!.add(fn); return raw;
    }),
    off: vi.fn((event: string, fn: (...args: unknown[]) => void) => { listeners.get(event)?.delete(fn); return raw; }),
    timeout: vi.fn(() => ({ emit })),
  };
  const trigger = (event: string, ...args: unknown[]) => {
    raw.connected = event === 'connect' ? true : event === 'disconnect' ? false : raw.connected;
    for (const fn of [...(listeners.get(event) ?? [])]) fn(...args);
  };
  return { socket: raw as unknown as Socket, raw, emit, trigger };
}

afterEach(() => {
  cleanup(); sessionStorage.clear(); vi.unstubAllGlobals(); vi.resetModules(); vi.doUnmock('socket.io-client');
});

describe('ArcadeLivePage client protocol', () => {
  it('uses the isolated arcade namespace instead of replacing quiz socket handlers', async () => {
    const fake = fakeSocket();
    const io = vi.fn((_uri: string, _options?: unknown) => fake.raw);
    vi.doMock('socket.io-client', () => ({ io }));
    const { createArcadeSocket } = await import('../lib/arcadeSocket');
    createArcadeSocket();
    expect(String(io.mock.calls[0][0]).endsWith('/arcade')).toBe(true);
    expect(io).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ path: '/socket.io' }));
  });

  it('joins with the arcade event and renders the server snapshot without using quiz session state', async () => {
    const fake = fakeSocket();
    fake.emit.mockImplementation((event: string, _payload: unknown, ack?: (error: null, response: unknown) => void) => {
      if (event === 'arcade:ping:sync' && ack) ack(null, { ok: true, data: { serverNow: Date.now() } });
      if (event === 'arcade:player:join' && ack) ack(null, { ok: true, data: { roomId: 'room-1', playerId: 'p1', rejoinToken: 'token', gameId: 'hangman', title: 'Hangman', snapshot: snapshot() } });
      if (event === 'arcade:player:answer' && ack) ack(null, { ok: true, data: { accepted: true } });
    });
    vi.doMock('socket.io-client', () => ({ io: () => fake.raw }));
    const { default: Page } = await import('./ArcadeLivePage');
    const { readArcadeSession } = await import('../lib/arcadeSocket');
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={['/games/hangman/play/123456']}><Routes><Route path="/games/:gameId/play/:pin" element={<Page mode="player"/>}/></Routes></MemoryRouter>);
    act(() => fake.trigger('connect'));
    await user.type(screen.getByLabelText(/YOUR NICKNAME/i), 'Aziz');
    await user.click(screen.getByRole('button', { name: /Join the room/i }));
    expect(await screen.findByText(/Good to go/i)).toBeInTheDocument();
    expect(readArcadeSession()?.gameId).toBe('hangman');
    expect(fake.emit).toHaveBeenCalledWith('arcade:player:join', { pin: '123456', nickname: 'Aziz', avatar: expect.any(String), gameId: 'hangman' }, expect.any(Function));

    act(() => fake.trigger('arcade:snapshot', snapshot('question')));
    expect(await screen.findByText('e _ _ _ _ _ _ _')).toBeInTheDocument();
    expect(await screen.findByText('Animals · A2')).toBeInTheDocument();
    expect(screen.getByText('A huge land mammal with a long trunk and tusks.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'A' }));
    await waitFor(() => expect(fake.emit).toHaveBeenCalledWith('arcade:player:answer', { answer: 'A' }, expect.any(Function)));
    await waitFor(() => expect(fake.emit).toHaveBeenCalledWith('arcade:ping:sync', { clientSent: expect.any(Number) }, expect.any(Function)));
  });

  it('sends the opaque public tile ID when a Jeopardy tile is chosen', async () => {
    const fake = fakeSocket();
    const boardSnapshot: ArcadeSnapshot = {
      ...snapshot('board'), gameId: 'jeopardy', title: 'Jeopardy',
      board: [{ id: 'opaque-tile-1', category: 'Science', value: 100, status: 'hidden' }],
      round: { index: 0, total: 1 }, activeTile: null,
    };
    fake.emit.mockImplementation((event: string, _payload: unknown, ack?: (error: null, response: unknown) => void) => {
      if (event === 'arcade:ping:sync' && ack) ack(null, { ok: true, data: { serverNow: Date.now() } });
      if (event === 'arcade:session:resume' && ack) ack(null, { ok: true, data: { playerId: 'p1', pin: '123456', roomId: 'room-1', gameId: 'jeopardy', title: 'Jeopardy', state: 'board', snapshot: boardSnapshot } });
      if (event === 'arcade:player:choose' && ack) ack(null, { ok: true, data: { accepted: true } });
    });
    vi.doMock('socket.io-client', () => ({ io: () => fake.raw }));
    const { saveArcadeSession } = await import('../lib/arcadeSocket');
    saveArcadeSession({ role: 'player', gameId: 'jeopardy', pin: '123456', roomId: 'room-1', token: 'saved-token', nickname: 'Aziz' });
    const { default: Page } = await import('./ArcadeLivePage');
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={['/games/jeopardy/play/123456']}><Routes><Route path="/games/:gameId/play/:pin" element={<Page mode="player"/>}/></Routes></MemoryRouter>);
    act(() => fake.trigger('connect'));
    const tile = await screen.findByRole('button', { name: 'Science 100' });
    await user.click(tile);
    await waitFor(() => expect(fake.emit).toHaveBeenCalledWith('arcade:player:choose', { tileId: 'opaque-tile-1' }, expect.any(Function)));
  });

  it('uses the player statement position for True or False Rush progress', async () => {
    const fake = fakeSocket();
    const base = snapshot('question');
    const rushSnapshot: ArcadeSnapshot = {
      ...base, gameId: 'true-false-rush', title: 'True or False Rush', roundCount: 1,
      round: { index: 4, total: 120, category: 'Science', statement: 'Water boils at 100°C at sea level.' },
      you: { ...base.you!, lastReveal: null },
    };
    fake.emit.mockImplementation((event: string, _payload: unknown, ack?: (error: null, response: unknown) => void) => {
      if (event === 'arcade:ping:sync' && ack) ack(null, { ok: true, data: { serverNow: Date.now() } });
      if (event === 'arcade:session:resume' && ack) ack(null, { ok: true, data: { playerId: 'p1', pin: '123456', roomId: 'room-1', gameId: 'true-false-rush', title: 'True or False Rush', state: 'question', snapshot: rushSnapshot } });
    });
    vi.doMock('socket.io-client', () => ({ io: () => fake.raw }));
    const { saveArcadeSession } = await import('../lib/arcadeSocket');
    saveArcadeSession({ role: 'player', gameId: 'true-false-rush', pin: '123456', roomId: 'room-1', token: 'saved-token', nickname: 'Aziz' });
    const { default: Page } = await import('./ArcadeLivePage');
    render(<MemoryRouter initialEntries={['/games/true-false-rush/play/123456']}><Routes><Route path="/games/:gameId/play/:pin" element={<Page mode="player"/>}/></Routes></MemoryRouter>);
    act(() => fake.trigger('connect'));
    expect(await screen.findByText('Water boils at 100°C at sea level.')).toBeInTheDocument();
    expect(screen.getByText('5 / 120')).toBeInTheDocument();
  });

  it('resumes with gameId, roomId and the saved rejoin token', async () => {
    const fake = fakeSocket();
    fake.emit.mockImplementation((event: string, _payload: unknown, ack?: (error: null, response: unknown) => void) => {
      if (event === 'arcade:ping:sync' && ack) ack(null, { ok: true, data: { serverNow: Date.now() } });
      if (event === 'arcade:session:resume' && ack) ack(null, { ok: true, data: { playerId: 'p1', pin: '123456', roomId: 'room-1', gameId: 'hangman', title: 'Hangman', state: 'question', snapshot: snapshot('question') } });
    });
    vi.doMock('socket.io-client', () => ({ io: () => fake.raw }));
    const { saveArcadeSession } = await import('../lib/arcadeSocket');
    saveArcadeSession({ role: 'player', gameId: 'hangman', pin: '123456', roomId: 'room-1', token: 'saved-token', nickname: 'Aziz' });
    const { default: Page } = await import('./ArcadeLivePage');
    render(<MemoryRouter initialEntries={['/games/hangman/play/123456']}><Routes><Route path="/games/:gameId/play/:pin" element={<Page mode="player"/>}/></Routes></MemoryRouter>);
    act(() => fake.trigger('connect'));
    await waitFor(() => expect(fake.emit).toHaveBeenCalledWith('arcade:session:resume', { roomId: 'room-1', token: 'saved-token', role: 'player', gameId: 'hangman' }, expect.any(Function)));
    expect(await screen.findByText('e _ _ _ _ _ _ _')).toBeInTheDocument();
  });

  it('matches the host header and podium mascot to the round topic', async () => {
    const fake = fakeSocket();
    fake.emit.mockImplementation((event: string, _payload: unknown, ack?: (error: null, response: unknown) => void) => {
      if (event === 'arcade:ping:sync' && ack) ack(null, { ok: true, data: { serverNow: Date.now() } });
      if (event === 'arcade:session:resume' && ack) ack(null, { ok: true, data: { pin: '123456', roomId: 'room-1', gameId: 'hangman', title: 'Hangman', state: 'question', snapshot: snapshot('question') } });
    });
    vi.doMock('socket.io-client', () => ({ io: () => fake.raw }));
    const { saveArcadeSession } = await import('../lib/arcadeSocket');
    saveArcadeSession({ role: 'host', gameId: 'hangman', pin: '123456', roomId: 'room-1', token: 'saved-token' });
    const { default: Page } = await import('./ArcadeLivePage');
    render(<MemoryRouter initialEntries={['/games/hangman/host/room-1']}><Routes><Route path="/games/:gameId/host/:roomId" element={<Page mode="host"/>}/></Routes></MemoryRouter>);
    act(() => fake.trigger('connect'));
    expect(await screen.findByText('Animals · A2')).toBeInTheDocument();
    expect(document.querySelector('.arcade-live-mascot')).toHaveClass('arcade-mascot-animals');

    act(() => fake.trigger('arcade:snapshot', snapshot('podium')));
    expect(await screen.findByText('What a finish.')).toBeInTheDocument();
    expect(document.querySelector('.arcade-podium-mascot')).toHaveClass('arcade-mascot-animals');
    expect(document.querySelector('.arcade-live-mascot')).toHaveClass('arcade-mascot-animals');
  });
});
