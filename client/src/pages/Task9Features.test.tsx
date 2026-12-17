import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OptionBadge, RoundSettings } from '../components/UI';
import { prepareRoundQuestions } from '../lib/gameRules';
import SoloPage from './SoloPage';
import { seedQuizzes } from '../data/seed';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe('Task 9 enhancements', () => {
  it('renders crisp SVG OptionBadges with an upright B inside the diamond shape', () => {
    const { container } = render(
      <>
        <OptionBadge index={0} shape="circle" />
        <OptionBadge index={1} shape="diamond" />
        <OptionBadge index={2} shape="triangle" />
        <OptionBadge index={3} shape="square" />
      </>
    );
    const letters = [...container.querySelectorAll('.option-badge-letter')].map((el) => el.textContent);
    expect(letters).toEqual(['A', 'B', 'C', 'D']);
    expect(container.querySelectorAll('.option-badge-svg')).toHaveLength(4);
    const diamond = container.querySelector('.option-badge-diamond');
    expect(diamond?.querySelector('.option-badge-letter')?.textContent).toBe('B');
    expect(container.querySelector('.shape-diamond')).toBeNull();
  });

  it('prepareRoundQuestions slices and shuffles deterministically without mutating source', () => {
    const source = Array.from({ length: 15 }, (_, i) => i + 1);
    const ordered = prepareRoundQuestions(source, 5, false);
    expect(ordered).toEqual([1, 2, 3, 4, 5]);
    const reversedRng = () => 0;
    const shuffled = prepareRoundQuestions(source, 5, true, reversedRng);
    expect(shuffled).toHaveLength(5);
    expect(new Set(shuffled).size).toBe(5);
    expect(shuffled).not.toEqual(ordered);
    expect(source).toHaveLength(15);
  });

  it('RoundSettings enables shuffle automatically when picking a subset like 5 of 15', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<RoundSettings total={15} count={15} shuffle={false} onChange={onChange} />);
    expect(screen.getByText(/All 15 questions · original order/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '5' }));
    expect(onChange).toHaveBeenCalledWith({ count: 5, shuffle: true });
  });

  it('SoloPage supports pre-game setup (5 questions) and fires the celebratory burst on correct answer', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404, json: async () => ({}) }));
    const user = userEvent.setup();
    const quiz = seedQuizzes[0];
    const { container } = render(
      <MemoryRouter initialEntries={['/play/demo-01']}>
        <Routes><Route path="/play/:id" element={<SoloPage />} /></Routes>
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: quiz.title })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '5' }));
    await user.click(screen.getByRole('button', { name: /Start practice/i }));

    expect(await screen.findByRole('heading', { name: /Question 1 \/ 5/i })).toBeInTheDocument();
    const promptText = container.querySelector('.question-prompt')?.textContent ?? '';
    const activeQuestion = quiz.questions.find((q) => q.prompt === promptText);
    expect(activeQuestion).toBeTruthy();
    const correctText = activeQuestion?.options?.find((o) => o.id === activeQuestion.answer)?.text ?? '';
    await user.click(screen.getByRole('button', { name: new RegExp(correctText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }));
    await user.click(screen.getByRole('button', { name: /Check answer/i }));

    expect(container.querySelector('.celebration-correct')).not.toBeNull();
    expect(container.querySelector('.celebration-badge')?.textContent).toMatch(/\+1,000 pts!/i);
    expect(container.querySelector('.answer-correct')).not.toBeNull();
  });

  it('HostPage does not tear down its socket across state updates and sends questionCount/shuffle on create', async () => {
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    const emit = vi.fn((event: string, _payload: unknown, ack?: (err: null, res: unknown) => void) => {
      if (event === 'host:create' && ack) {
        ack(null, {
          ok: true,
          data: { roomId: 'room-1', pin: '654321', hostToken: 'ht', rejoinToken: 'rt', title: seedQuizzes[0].title, questionCount: 5 }
        });
      }
    });
    const fakeSocket = {
      connected: false,
      connect: vi.fn(),
      disconnect: vi.fn(),
      on: vi.fn((ev: string, fn: (...args: unknown[]) => void) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
      }),
      once: vi.fn((ev: string, fn: (...args: unknown[]) => void) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
      }),
      off: vi.fn((ev: string, fn: (...args: unknown[]) => void) => {
        listeners.get(ev)?.delete(fn);
      }),
      timeout: vi.fn(() => ({ emit }))
    };
    const trigger = (ev: string, ...args: unknown[]) => {
      if (ev === 'connect') fakeSocket.connected = true;
      listeners.get(ev)?.forEach((fn) => fn(...args));
    };

    const connectSpy = vi.fn(() => fakeSocket);
    vi.doMock('socket.io-client', () => ({ io: connectSpy }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ...seedQuizzes[0], id: '550e8400-e29b-41d4-a716-446655440000' })
    }));
    sessionStorage.setItem('quizblast:live-session:v1', JSON.stringify({ role: 'host', pin: '111111', roomId: 'stale', token: 'old' }));

    const { default: HostPage } = await import('./HostPage');
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/host/new?quizId=550e8400-e29b-41d4-a716-446655440000']}>
        <Routes>
          <Route path="/host/:roomId" element={<HostPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText(seedQuizzes[0].title)).toBeInTheDocument();
    expect(sessionStorage.getItem('quizblast:live-session:v1')).toBeNull();
    act(() => { trigger('connect'); });

    expect(connectSpy).toHaveBeenCalledTimes(1);
    expect(fakeSocket.disconnect).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '5' }));
    await user.click(screen.getByRole('button', { name: /Create live room/i }));

    expect(emit).toHaveBeenCalledWith(
      'host:create',
      { quizId: '550e8400-e29b-41d4-a716-446655440000', questionCount: 5, shuffle: true },
      expect.any(Function)
    );
    expect(connectSpy).toHaveBeenCalledTimes(1);
    expect(fakeSocket.disconnect).not.toHaveBeenCalled();
    vi.doUnmock('socket.io-client');
  });
});
