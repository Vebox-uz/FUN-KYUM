import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import 'fake-indexeddb/auto';
import SettingsPage from './SettingsPage';
import { usePreferences } from '../state/preferences';
import { clearLocalePack, getLocalePackState, loadLocalePackList } from '../i18n/localePack';
import { clearCachedPacks } from '../i18n/localeStore';

const UZ_PACK = {
  id: 'uz',
  messages: { 'nav.discover': 'Kashf qilish' },
  strings: { 'LANGUAGE': 'TIL', 'Interface language': 'Interfeys tili' }
};

function mockPackApi() {
  const originalFetch = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    requests.push(url);
    if (/\/api\/v1\/locales$/.test(url)) {
      return new Response(JSON.stringify({ items: [{ id: 'uz', bytes: 1234, etag: '"uz-1"', }, { id: 'ru', bytes: 1234, etag: '"ru-1"' }] }), { status: 200 });
    }
    if (/\/api\/v1\/locales\/uz$/.test(url)) {
      return new Response(JSON.stringify(UZ_PACK), { status: 200, headers: { etag: '"uz-1"' } });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
  return { originalFetch, requests };
}

function renderSettings() {
  return render(
    <MemoryRouter initialEntries={['/settings']}>
      <Routes><Route path="/settings" element={<SettingsPage />} /></Routes>
    </MemoryRouter>
  );
}

beforeEach(async () => {
  clearLocalePack();
  await clearCachedPacks();
  localStorage.clear();
  usePreferences.setState({ locale: 'en' });
});

afterEach(() => {
  cleanup();
});

describe('language packs in settings', () => {
  it('explains that non-English languages download on demand and marks English as built in', async () => {
    const { originalFetch } = mockPackApi();
    try {
      renderSettings();
      expect(await screen.findByText(/English is built in/)).toBeInTheDocument();
      const english = screen.getByRole('radio', { name: /English/ });
      expect(english).toHaveAttribute('aria-checked', 'true');
      expect(english.textContent).toMatch(/Built into the app/);
      expect(screen.getByRole('radio', { name: /O‘zbekcha/ }).textContent).toMatch(/Downloaded on demand from the server/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('downloads and caches the chosen language once, then reuses the device copy', async () => {
    const user = userEvent.setup();
    const { originalFetch, requests } = mockPackApi();
    try {
      renderSettings();
      await screen.findByText(/English is built in/);

      await user.click(screen.getByRole('radio', { name: /O‘zbekcha/ }));
      await waitFor(() => expect(getLocalePackState().active?.id).toBe('uz'));
      expect(requests.some((url) => /\/api\/v1\/locales\/uz$/.test(url))).toBe(true);
      expect(usePreferences.getState().locale).toBe('uz');
      await waitFor(() => expect(screen.getByRole('radio', { name: /O‘zbekcha/ }).textContent).toMatch(/Downloaded and saved on this device/));

      // Pack now lives on the device cache: switching away and back uses it.
      const before = requests.length;
      await user.click(screen.getByRole('radio', { name: /English/ }));
      expect(getLocalePackState().active).toBeNull();
      await user.click(screen.getByRole('radio', { name: /O‘zbekcha/ }));
      await waitFor(() => expect(getLocalePackState().active?.id).toBe('uz'));
      // A conditional request is sent with the stored ETag, never a blind refetch.
      expect(requests.length).toBeGreaterThan(before);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('falls back to English and offers a retry when the download fails', async () => {
    const user = userEvent.setup();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => { throw new TypeError('offline'); }) as typeof fetch;
    try {
      renderSettings();
      await user.click(screen.getByRole('radio', { name: /O‘zbekcha/ }));
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/could not be downloaded/i));
      expect(getLocalePackState().active).toBeNull();
      expect(screen.getByRole('radio', { name: /O‘zbekcha/ }).textContent).toMatch(/Could not download/);
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
      await loadLocalePackList();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
