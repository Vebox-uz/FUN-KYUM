import { describe, expect, it, beforeEach } from 'vitest';
import 'fake-indexeddb/auto';
import { fillTemplate, isLocalePack } from '../i18n/strings';
import { translate, decodeEntities, lookupSourceText } from '../i18n/useI18n';
import { SERVER_ERROR_MESSAGES } from '../i18n/serverErrors';
import { LOCALES } from '../i18n/locales';
import { applyLocalePack, clearLocalePack, fetchLocalePack, activateLocale } from '../i18n/localePack';
import { readCachedPack, writeCachedPack, removeCachedPack, listCachedLocales } from '../i18n/localeStore';

// Every app source file (except tests and the i18n folder itself) as raw text.
const SOURCES = import.meta.glob(['../**/*.{ts,tsx}', '!../**/*.test.*', '!../i18n/**'], {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>;

/** The server-served language packs — the only place translations live now. */
const PACKS = import.meta.glob('../../../server/locales/*.json', { import: 'default', eager: true }) as Record<string, unknown>;

/** English sentences passed directly to t('...') in the app source. */
function collectSourceStrings(): string[] {
  const found = new Set<string>();
  for (const source of Object.values(SOURCES)) {
    for (const match of source.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) {
      const text = match[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\');
      if (/[A-Za-z]/.test(text)) found.add(text);
    }
  }
  return [...found];
}

const packFor = (locale: string) => PACKS[`../../../server/locales/${locale}.json`] as { id: string; messages: Record<string, string>; strings: Record<string, string> };

describe('i18n language packs', () => {
  const strings = collectSourceStrings();
  const server = Object.values(SERVER_ERROR_MESSAGES);

  beforeEach(() => {
    clearLocalePack();
  });

  it('collects UI strings from the source', () => {
    expect(strings.length).toBeGreaterThan(500);
  });

  it('serves English from the bundle and every other locale from the API', () => {
    const translated = LOCALES.filter((locale) => locale.id !== 'en').map((locale) => locale.id);
    expect(translated).toEqual(expect.arrayContaining(['uz', 'ru', 'es', 'fr', 'de', 'pt']));
    expect(Object.keys(PACKS).map((path) => path.split('/').pop())).toEqual(
      expect.arrayContaining(translated.map((locale) => `${locale}.json`))
    );
    // No locale data other than English may be imported in the client bundle.
    const bundled = import.meta.glob(['../i18n/*.ts', '!../i18n/*.test.*'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const bundledLocales = Object.keys(bundled).filter((name) => /\/i18n\/(uz|ru|es|fr|de|pt)\.ts$/.test(name));
    expect(bundledLocales, 'non-English locale dictionaries must not ship in the bundle').toEqual([]);
    const bundledStrings = Object.keys(bundled).filter((name) => /\/i18n\/strings\//.test(name));
    expect(bundledStrings, 'source-text catalogues must not ship in the bundle').toEqual([]);
  });

  it('carries the full catalogue for every pack', () => {
    for (const locale of ['uz', 'ru', 'es', 'fr', 'de', 'pt']) {
      const pack = packFor(locale);
      expect(isLocalePack(pack, locale), locale).toBe(true);
      expect(pack.messages, `${locale} messages`).toBeTruthy();
      const isSentence = (text: string) => /[A-Za-z]/.test(text) && !/^[a-z]+\.[A-Za-z0-9.]+$/.test(text);
      const missing = [...strings, ...server].filter(isSentence).filter((text) => !(text in pack.strings));
      expect(missing, `${locale} is missing ${missing.length} strings: ${missing.slice(0, 5).join(' | ')}`).toEqual([]);
      const emptyStrings = Object.entries(pack.strings).filter(([, value]) => typeof value !== 'string' || value.length === 0);
      const emptyMessages = Object.entries(pack.messages).filter(([, value]) => typeof value !== 'string' || value.length === 0);
      expect(emptyStrings, `${locale} has empty string translations`).toEqual([]);
      expect(emptyMessages, `${locale} has empty message translations`).toEqual([]);
      // Every workspace key must be covered, like the old typed dictionary.
      const missingKeys = Object.keys(SERVER_ERROR_MESSAGES).length > 0
        ? Object.values(pack.messages).filter((value) => typeof value !== 'string')
        : [];
      expect(missingKeys).toEqual([]);
    }
  });

  it('keeps interpolation placeholders intact in every translation', () => {
    for (const [key, pack] of Object.entries(PACKS)) {
      const typed = pack as { strings: Record<string, string>; messages: Record<string, string> };
      for (const [source, translated] of Object.entries(typed.strings)) {
        const expected = new Set([...source.matchAll(/\{(\w+)\}/g)].map((match) => match[1]));
        const actual = new Set([...translated.matchAll(/\{(\w+)\}/g)].map((match) => match[1]));
        const missing = [...expected].filter((name) => !actual.has(name));
        expect(missing, `${key}: "${source}" lost placeholders`).toEqual([]);
      }
    }
  });

  it('falls back to English until a pack is loaded, then translates', () => {
    expect(translate('en', 'Bring everyone')).toBe('Bring everyone');
    // No pack is applied yet, so a non-English locale must render the English source.
    expect(translate('uz', 'Bring everyone')).toBe('Bring everyone');
    const uz = packFor('uz');
    applyLocalePack(uz, 'ready');
    expect(translate('uz', 'Bring everyone')).toBe(uz.strings['Bring everyone']);
    expect(lookupSourceText('uz', 'AI Prompt &amp; Guide')).toBe(uz.strings['AI Prompt &amp; Guide']);
    expect(decodeEntities('AI Prompt &amp; Guide')).toBe('AI Prompt & Guide');
    expect(decodeEntities('Keep &amp; share')).toBe('Keep & share');
    expect(fillTemplate('Due {date}', { date: 'Friday' })).toBe('Due Friday');
    applyLocalePack(packFor('es'), 'ready');
    expect(translate('es', 'Due {date}', { date: 'viernes' })).toBe('Entrega viernes');
    // A pack for another locale must not leak into uz.
    applyLocalePack(packFor('ru'), 'ready');
    expect(translate('uz', 'Bring everyone')).toBe('Bring everyone');
  });

  it('translates server error codes through the same packs', () => {
    applyLocalePack(packFor('ru'), 'ready');
    expect(translate('ru', SERVER_ERROR_MESSAGES.nickname_taken)).toBe('Этот ник уже есть в комнате. Попробуйте немного изменить его.');
    expect(translate('en', SERVER_ERROR_MESSAGES.email_taken)).toBe('An account with this email already exists.');
  });
});

describe('locale pack device cache', () => {
  const uz = packFor('uz');
  const ru = packFor('ru');

  beforeEach(() => {
    clearLocalePack();
    localStorage.clear();
  });

  it('stores, reads, lists and removes packs in IndexedDB', async () => {
    expect(await listCachedLocales()).toEqual([]);
    expect(await readCachedPack('uz')).toBeUndefined();
    expect(await writeCachedPack('uz', uz, '"etag-1"')).toBe(true);
    const entry = await readCachedPack('uz');
    expect(entry?.pack?.id).toBe('uz');
    expect(entry?.etag).toBe('"etag-1"');
    expect(entry?.pack?.strings['Bring everyone']).toBe(uz.strings['Bring everyone']);
    expect(await listCachedLocales()).toContain('uz');
    expect(JSON.parse(localStorage.getItem('quizblast:locale-pack:uz') ?? '{}')).toMatchObject({ etag: '"etag-1"' });
    await removeCachedPack('uz');
    expect(await readCachedPack('uz')).toBeUndefined();
    expect(localStorage.getItem('quizblast:locale-pack:uz')).toBeNull();
  });

  it('downloads a pack from the API, caches it, and revalidates with If-None-Match', async () => {
    await removeCachedPack('ru');
    const calls: Array<{ url: string; ifNoneMatch: string | null }> = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, ifNoneMatch: headers.get('if-none-match') });
      if (headers.get('if-none-match') === '"ru-etag"') {
        return new Response(null, { status: 304, headers: { etag: '"ru-etag"' } });
      }
      return new Response(JSON.stringify(ru), { status: 200, headers: { 'content-type': 'application/json', etag: '"ru-etag"' } });
    }) as typeof fetch;
    try {
      const first = await activateLocale('ru');
      expect(first?.id).toBe('ru');
      expect(calls[0].url).toMatch(/\/api\/v1\/locales\/ru$/);
      expect(calls[0].ifNoneMatch).toBeNull();
      // The pack is now applied (in-memory) and cached on the device.
      expect(translate('ru', 'Bring everyone')).toBe(ru.strings['Bring everyone']);
      const cached = await readCachedPack('ru');
      expect(cached?.etag).toBe('"ru-etag"');

      // Next boot restores from the device and revalidates with the stored ETag.
      clearLocalePack();
      const restored = await activateLocale('ru', { preferredCached: true });
      expect(restored?.id).toBe('ru');
      expect(translate('ru', 'Bring everyone')).toBe(ru.strings['Bring everyone']);
      const second = await fetchLocalePack('ru');
      expect(second.id).toBe('ru');
      expect(calls.some((call) => call.ifNoneMatch === '"ru-etag"')).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('keeps the cached pack when the network is down and falls back to English without one', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => { throw new TypeError('offline'); }) as typeof fetch;
    try {
      // No cache: activation fails softly and the interface stays English.
      await removeCachedPack('uz');
      expect(await activateLocale('uz')).toBeNull();
      expect(translate('uz', 'Bring everyone')).toBe('Bring everyone');

      // With a cache: the previously downloaded pack is used offline.
      await writeCachedPack('uz', uz, '"uz-etag"');
      const offline = await activateLocale('uz');
      expect(offline?.id).toBe('uz');
      expect(translate('uz', 'Bring everyone')).toBe(uz.strings['Bring everyone']);

      // A malformed payload is rejected and never cached.
      globalThis.fetch = (async () => new Response(JSON.stringify({ id: 'uz', messages: {}, strings: { bad: 7 } }), { status: 200 })) as typeof fetch;
      await removeCachedPack('uz');
      await expect(fetchLocalePack('uz')).rejects.toThrow(/malformed/);
      expect(await readCachedPack('uz')).toBeUndefined();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
