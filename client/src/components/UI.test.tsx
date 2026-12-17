import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { Button, QuizCard } from './UI';
import type { Quiz } from '../types';
import { seedQuizzes } from '../data/seed';

afterEach(cleanup);

const fixture: Quiz = {
  id: 'sample', title: 'Small science wins', description: 'A quick curiosity round.', category: 'Science', difficulty: 'easy',
  visibility: 'public', questions: [], questionCount: 10, likeCount: 12, playCount: 130, owner: { id: 'team', name: 'QuizBlast Team', verified: true }, updatedAt: '2025-01-01T00:00:00Z', background: 'science'
};

describe('core UI', () => {
  it('exposes a disabled action to assistive technology', () => {
    render(<Button disabled>Join game</Button>);
    expect(screen.getByRole('button', { name: 'Join game' })).toBeDisabled();
  });
  it('renders a quiz card with title and accessible link', () => {
    render(<MemoryRouter><QuizCard quiz={fixture}/></MemoryRouter>);
    expect(screen.getByRole('link', { name: /Small science wins/ })).toHaveAttribute('href', '/quiz/sample');
    expect(screen.getByText('10')).toBeInTheDocument();
  });
  it('uses category-matched demo artwork when a quiz has no custom cover', () => {
    const { container } = render(<MemoryRouter><QuizCard quiz={fixture}/></MemoryRouter>);
    const style = (container.querySelector('.quiz-art') as HTMLElement | null)?.style.backgroundImage ?? '';
    expect(style).toMatch(/^url\("\/images\/demo-[a-z]+\.jpg"\)$/);
  });
  it('uses a CSS cover image and starts demo engagement counters at zero', () => {
    const { container } = render(<MemoryRouter><QuizCard quiz={seedQuizzes[0]}/></MemoryRouter>);
    expect(screen.getByRole('link', { name: /Solar System, Up Close/ })).toHaveAttribute('href', '/quiz/demo-01');
    expect(container.querySelector('.quiz-art')).toHaveStyle({ backgroundImage: 'url("/images/demo-space.jpg")' });
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('15')).toBeInTheDocument();
    expect(screen.getAllByText('0')).toHaveLength(2);
  });
  it('renders server-backed seeded quizzes with category artwork and no demo label', () => {
    const seeded: Quiz = {
      ...seedQuizzes[0],
      id: '550e8400-e29b-41d4-a716-446655440000',
      owner: { id: 'team-uuid', name: 'QuizBlast Team', verified: true }
    };
    const { container } = render(<MemoryRouter><QuizCard quiz={seeded}/></MemoryRouter>);
    expect(screen.getByRole('link', { name: /Solar System, Up Close/ })).toHaveAttribute('href', `/quiz/${seeded.id}`);
    expect(container.querySelector('.quiz-art')).toHaveStyle({ backgroundImage: 'url("/images/demo-space.jpg")' });
    expect(container.textContent).not.toMatch(/\bdemo\b/i);
  });
});
