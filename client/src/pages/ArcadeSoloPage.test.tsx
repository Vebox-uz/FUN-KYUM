import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import ArcadeSoloPage from './ArcadeSoloPage';

afterEach(cleanup);

async function openSolo(id: string) {
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={[`/games/${id}`]}><Routes><Route path="/games/:gameId" element={<ArcadeSoloPage/>}/></Routes></MemoryRouter>);
  await user.click(screen.getByRole('button', { name: /Play solo/i }));
  return user;
}

describe('arcade solo routes', () => {
  it.each([
    ['hangman', /Guess the hidden word/i],
    ['word-scramble', /Unscramble the word/i],
    ['memory-match', /Find all the pairs/i],
    ['tug-of-war', /Pull your team forward/i],
    ['true-false-rush', /True or false\?/i],
    ['draw-guess', /Draw the word/i],
    ['jeopardy', /Build your score/i],
  ])('opens %s and starts a round', async (id, heading) => {
    await openSolo(id);
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
  });

  it.each([
    ['hangman', /Guess the hidden word/i],
    ['word-scramble', /Unscramble the word/i],
    ['memory-match', /Find all the pairs/i],
    ['tug-of-war', /Pull your team forward/i],
    ['true-false-rush', /True or false\?/i],
    ['draw-guess', /Draw the word/i],
    ['jeopardy', /Build your score/i],
  ])('resets %s when Play again is used', async (id, heading) => {
    const user = await openSolo(id);
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Play again/i }));
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
    expect(document.querySelector('.arcade-score strong')?.textContent).toBe('0');
  });

  it('offers two to four players for Memory Match and Draw & Guess', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={['/games/memory-match']}><Routes><Route path="/games/:gameId" element={<ArcadeSoloPage/>}/></Routes></MemoryRouter>);
    expect(screen.getByRole('button', { name: '2' })).toHaveAttribute('aria-pressed', 'false');
    await user.click(screen.getByRole('button', { name: '4' }));
    expect(screen.getByRole('button', { name: '4' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: /^Start$/i }));
    expect(await screen.findByText(/Player 1’s turn/i)).toBeInTheDocument();
  });

  it('opens a Jeopardy clue when a tile is chosen', async () => {
    const user = await openSolo('jeopardy');
    const tile = document.querySelector('.jeopardy-category button');
    expect(tile).not.toBeNull();
    await user.click(tile!);
    expect(await screen.findByLabelText(/Your answer/i)).toBeInTheDocument();
  });

  it('filters Hangman cards with custom selects and updates the topic mascot', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={['/games/hangman']}><Routes><Route path="/games/:gameId" element={<ArcadeSoloPage/>}/></Routes></MemoryRouter>);
    expect(document.querySelector('.arcade-setup-mascot')).toHaveClass('arcade-mascot-animals');
    await user.click(screen.getByRole('combobox', { name: /Level/i }));
    await user.click(screen.getByRole('option', { name: 'A1' }));
    await user.click(screen.getByRole('combobox', { name: /Topic/i }));
    await user.click(screen.getByRole('option', { name: 'Food' }));
    expect(document.querySelector('.arcade-setup-mascot')).toHaveClass('arcade-mascot-food');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Play solo/i }));
    expect(await screen.findByText('Food · A1')).toBeInTheDocument();
  });
});
