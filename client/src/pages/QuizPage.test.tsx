import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';
import QuizPage from './QuizPage';
import DiscoverPage from './DiscoverPage';
import { seedQuizzes } from '../data/seed';
import type { Quiz } from '../types';

const liveQuiz: Quiz = {
  ...seedQuizzes[0],
  id: '550e8400-e29b-41d4-a716-446655440000',
  likeCount: 3,
  playCount: 9,
  owner: { id: 'team-uuid', name: 'QuizBlast Team', verified: true }
};

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="pathname">{location.pathname}</span>;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('seeded quizzes in production views', () => {
  it('renders a server-backed seeded quiz as a normal live-hostable quiz without demo wording', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => liveQuiz
    }));
    const { container } = render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <MemoryRouter initialEntries={[`/quiz/${liveQuiz.id}`]}>
          <Routes><Route path="/quiz/:id" element={<QuizPage/>}/></Routes>
        </MemoryRouter>
      </SWRConfig>
    );

    expect(await screen.findByRole('heading', { name: liveQuiz.title })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Host a live game/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Start a live round/i })).toBeEnabled();
    expect(container.querySelector('.detail-art')).toHaveStyle({ backgroundImage: 'url("/images/demo-space.jpg")' });
    expect(container.querySelector('.offline-availability-note')).toBeNull();
    expect(container.textContent).not.toMatch(/\b(demo|starter)\b/i);
  });

  it('upgrades a legacy offline quiz link to the live server-backed quiz when online', async () => {
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/quizzes?search=')) {
        return { ok: true, status: 200, json: async () => ({ items: [{ ...liveQuiz, questions: [] }], nextCursor: null }) };
      }
      if (url.endsWith(`/quizzes/${liveQuiz.id}`)) {
        return { ok: true, status: 200, json: async () => liveQuiz };
      }
      return { ok: false, status: 404, json: async () => ({ error: { code: 'not_found', message: 'Not found.' } }) };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <MemoryRouter initialEntries={['/quiz/demo-01']}>
          <LocationProbe/>
          <Routes><Route path="/quiz/:id" element={<QuizPage/>}/></Routes>
        </MemoryRouter>
      </SWRConfig>
    );

    expect(await screen.findByRole('button', { name: /Host a live game/i })).toBeEnabled();
    expect(screen.getByTestId('pathname')).toHaveTextContent(`/quiz/${liveQuiz.id}`);
  });

  it('omits demo and starter wording when showing the offline cached quiz copy', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const { container } = render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <MemoryRouter initialEntries={['/quiz/demo-01']}>
          <Routes><Route path="/quiz/:id" element={<QuizPage/>}/></Routes>
        </MemoryRouter>
      </SWRConfig>
    );

    expect(await screen.findByRole('heading', { name: seedQuizzes[0].title })).toBeInTheDocument();
    const hostButton = screen.getByRole('button', { name: /Host a live game/i });
    expect(hostButton).toBeDisabled();
    expect(hostButton.getAttribute('title') ?? '').not.toMatch(/\b(demo|starter)\b/i);
    expect(container.querySelector('.offline-availability-note')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\b(demo|starter)\b/i);
  });

  it('loads real server-backed quizzes on Discover without emitting demo wording offline', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ items: [liveQuiz], nextCursor: null })
    }));
    const { container, unmount } = render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <MemoryRouter><DiscoverPage/></MemoryRouter>
      </SWRConfig>
    );

    expect(await screen.findByRole('link', { name: new RegExp(liveQuiz.title) })).toHaveAttribute('href', `/quiz/${liveQuiz.id}`);
    expect(container.textContent).not.toMatch(/\b(demo|starter)\b/i);
    unmount();

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const offlineView = render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <MemoryRouter><DiscoverPage/></MemoryRouter>
      </SWRConfig>
    );
    expect(await offlineView.findByText(/Showing saved quizzes while we reconnect/i)).toBeInTheDocument();
    expect(offlineView.container.textContent).not.toMatch(/\b(demo|starter)\b/i);
  });
});
