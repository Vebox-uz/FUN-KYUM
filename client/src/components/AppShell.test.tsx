import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppShell, MinimalLayout } from './AppShell';


afterEach(() => {
  cleanup();
  localStorage.clear();
});

function renderShell() {
  return render(<MemoryRouter initialEntries={['/']}>
    <Routes><Route path="/" element={<AppShell/>}>
      <Route index element={<p>Home content</p>}/>
      <Route path="discover" element={<p>Discover content</p>}/>
    </Route></Routes>
  </MemoryRouter>);
}

function renderMinimal(path: string) {
  return render(<MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/games/:gameId" element={<MinimalLayout/>}>
        <Route index element={<p>Arcade solo content</p>}/>
      </Route>
      <Route path="/games/:gameId/host/:roomId" element={<MinimalLayout/>}>
        <Route index element={<p>Arcade host content</p>}/>
      </Route>
    </Routes>
  </MemoryRouter>);
}

describe('AppShell navigation', () => {
  it('opens the mobile disclosure, focuses a link, and closes on Escape', async () => {
    const user = userEvent.setup();
    renderShell();
    const toggle = screen.getByRole('button', { name: 'Open navigation' });

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toHaveClass('nav-open');
    expect(screen.getByRole('link', { name: 'Discover' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).not.toHaveClass('nav-open');
    expect(screen.getByRole('button', { name: 'Open navigation' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Open navigation' })).toHaveFocus();
  });

  it('closes the disclosure and moves focus to the new page after navigation', async () => {
    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByRole('button', { name: 'Open navigation' }));
    await user.click(screen.getByRole('link', { name: 'Discover' }));

    expect(screen.getByText('Discover content')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open navigation' })).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => expect(document.getElementById('main')).toHaveFocus());
  });

  it('keeps the compact layout on arcade solo without applying it to live host screens', () => {
    const solo = renderMinimal('/games/hangman');
    expect(document.getElementById('main')).toHaveClass('game-shell-solo');
    solo.unmount();

    renderMinimal('/games/hangman/host/room-1');
    expect(document.getElementById('main')).not.toHaveClass('game-shell-solo');
  });
});
