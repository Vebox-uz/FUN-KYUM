import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import SettingsPage from './SettingsPage';
import AccountPage from './AccountPage';
import { useAuth } from '../state/auth';
import { usePreferences } from '../state/preferences';
import { api } from '../lib/api';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  useAuth.setState({ user: null, ready: true, busy: false });
  usePreferences.getState().setTheme('light');
  usePreferences.getState().setTextSize('md');
});

describe('SettingsPage', () => {
  it('allows signed-out visitors to switch theme and text size', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <Routes><Route path="/settings" element={<SettingsPage />} /></Routes>
      </MemoryRouter>
    );

    expect(screen.getByText('Not signed in yet')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /Dark slate/ }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('quizblast:theme')).toBe('dark');

    await user.click(screen.getByRole('button', { name: 'Increase text size' }));
    expect(document.documentElement.dataset.textSize).toBe('lg');
    expect(document.documentElement.style.getPropertyValue('--text-scale')).toBe('1.125');

    await user.click(screen.getByRole('radio', { name: /Extra large/ }));
    expect(document.documentElement.dataset.textSize).toBe('xl');
    expect(localStorage.getItem('quizblast:text-size')).toBe('xl');
  });
});

describe('AccountPage', () => {
  it('updates display name, email, password, and requires typing DELETE before account removal', async () => {
    const user = userEvent.setup();
    useAuth.setState({ user: { id: 'u1', displayName: 'Ada Lovelace', email: 'ada@example.com' }, ready: true, busy: false });

    const patchSpy = vi.spyOn(api, 'patchMe')
      .mockResolvedValueOnce({ id: 'u1', displayName: 'Ada Byron', email: 'ada@example.com' })
      .mockResolvedValueOnce({ id: 'u1', displayName: 'Ada Byron', email: 'ada@new.example.com' });
    const passwordSpy = vi.spyOn(api, 'changePassword')
      .mockResolvedValueOnce({ user: { id: 'u1', displayName: 'Ada Byron', email: 'ada@new.example.com' }, accessToken: 'fresh-token' });
    const deleteSpy = vi.spyOn(api, 'deleteMe').mockResolvedValueOnce(undefined);

    render(
      <MemoryRouter initialEntries={['/account']}>
        <Routes>
          <Route path="/account" element={<AccountPage />} />
          <Route path="/" element={<p>Home</p>} />
        </Routes>
      </MemoryRouter>
    );

    // Display name update
    const nameInput = screen.getByLabelText(/Public display name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Ada Byron');
    await user.click(screen.getByRole('button', { name: 'Save display name' }));
    await waitFor(() => expect(screen.getByText('Display name updated.')).toBeInTheDocument());
    expect(patchSpy).toHaveBeenNthCalledWith(1, { displayName: 'Ada Byron' });

    // Email update
    const emailInput = screen.getByLabelText(/^Email address/i);
    await user.clear(emailInput);
    await user.type(emailInput, 'ada@new.example.com');
    await user.type(screen.getByLabelText(/Current password \(required to change email\)/i), 'old-passphrase-1');
    await user.click(screen.getByRole('button', { name: 'Update email' }));
    await waitFor(() => expect(screen.getByText('Email address updated.')).toBeInTheDocument());
    expect(patchSpy).toHaveBeenNthCalledWith(2, { email: 'ada@new.example.com', currentPassword: 'old-passphrase-1' });

    // Password update
    await user.type(screen.getByLabelText('Current password'), 'old-passphrase-1');
    await user.type(screen.getByLabelText('New password'), 'brand-new-passphrase-9');
    await user.type(screen.getByLabelText('Confirm new password'), 'brand-new-passphrase-9');
    await user.click(screen.getByRole('button', { name: 'Update password' }));
    await waitFor(() => expect(screen.getByText(/Password updated/i)).toBeInTheDocument());
    expect(passwordSpy).toHaveBeenCalledWith({ currentPassword: 'old-passphrase-1', newPassword: 'brand-new-passphrase-9' });

    // Delete modal requires typing DELETE
    await user.click(screen.getByRole('button', { name: 'Delete account' }));
    const confirmButton = screen.getByRole('button', { name: 'Delete permanently' });
    expect(confirmButton).toBeDisabled();
    await user.type(screen.getByLabelText(/Type DELETE to confirm/i), 'DELETE');
    expect(confirmButton).toBeEnabled();
    await user.click(confirmButton);
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledTimes(1));
  });

  it('uploads and removes the user avatar via server optimization', async () => {
    const user = userEvent.setup();
    useAuth.setState({
      user: { id: 'u1', displayName: 'Ada Lovelace', email: 'ada@example.com' },
      ready: true,
      busy: false
    });
    const uploadSpy = vi.spyOn(api, 'uploadImage').mockResolvedValue({
      url: 'https://i.ibb.co/u/ada.jpg',
      width: 384,
      height: 384,
      bytes: 28000,
      mimeType: 'image/jpeg'
    });
    const patchSpy = vi.spyOn(api, 'patchMe')
      .mockResolvedValueOnce({ id: 'u1', displayName: 'Ada Lovelace', email: 'ada@example.com', avatarUrl: 'https://i.ibb.co/u/ada.jpg' })
      .mockResolvedValueOnce({ id: 'u1', displayName: 'Ada Lovelace', email: 'ada@example.com' });

    render(
      <MemoryRouter initialEntries={['/account']}>
        <Routes><Route path="/account" element={<AccountPage />} /></Routes>
      </MemoryRouter>
    );

    const input = screen.getByLabelText('Upload profile photo') as HTMLInputElement;
    await user.upload(input, new File(['avatar'], 'me.png', { type: 'image/png' }));

    await waitFor(() => expect(screen.getByText(/Profile photo updated/i)).toBeInTheDocument());
    expect(uploadSpy).toHaveBeenCalledWith(expect.any(File), 'avatar');
    expect(patchSpy).toHaveBeenNthCalledWith(1, { avatarUrl: 'https://i.ibb.co/u/ada.jpg' });
    expect(useAuth.getState().user?.avatarUrl).toBe('https://i.ibb.co/u/ada.jpg');

    await user.click(screen.getByRole('button', { name: /Remove/i }));
    await waitFor(() => expect(screen.getByText('Profile photo removed.')).toBeInTheDocument());
    expect(patchSpy).toHaveBeenNthCalledWith(2, { avatarUrl: null });
    expect(useAuth.getState().user?.avatarUrl).toBeUndefined();
  });
});
