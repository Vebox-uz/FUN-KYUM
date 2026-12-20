import { describe, expect, it } from 'vitest';
import { STRING_CATALOGS, fillTemplate } from '../i18n/strings';
import { translate, decodeEntities } from '../i18n/useI18n';
import { SERVER_ERROR_MESSAGES } from '../i18n/serverErrors';
import { LOCALES } from '../i18n/locales';

// Every app source file (except tests and the i18n folder itself) as raw text.
const SOURCES = import.meta.glob(['../**/*.{ts,tsx}', '!../**/*.test.*', '!../i18n/**'], {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>;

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

describe('i18n string catalogues', () => {
  const strings = collectSourceStrings();
  const server = Object.values(SERVER_ERROR_MESSAGES);

  it('collects UI strings from the source', () => {
    expect(strings.length).toBeGreaterThan(500);
  });

  it('translates every UI string and server error in every locale', () => {
    const translatedLocales = LOCALES.filter((locale) => locale.id !== 'en').map((locale) => locale.id);
    expect(translatedLocales).toEqual(expect.arrayContaining(['uz', 'ru', 'es', 'fr', 'de', 'pt']));
    for (const locale of translatedLocales) {
      const catalog = STRING_CATALOGS[locale];
      expect(catalog, locale).toBeTruthy();
      // `nav.skip` and friends are typed message keys, not English source text.
      const isSentence = (text: string) => /[A-Za-z]/.test(text) && !/^[a-z]+\.[A-Za-z0-9.]+$/.test(text);
      const missing = [...strings, ...server].filter(isSentence).filter((text) => !(text in catalog));
      expect(missing, `${locale} is missing ${missing.length} strings: ${missing.slice(0, 5).join(' | ')}`).toEqual([]);
      // No translation should be left as an empty string.
      const empty = Object.entries(catalog).filter(([, value]) => typeof value !== 'string' || value.length === 0);
      expect(empty, `${locale} has empty translations`).toEqual([]);
    }
  });

  it('keeps interpolation placeholders intact in every translation', () => {
    for (const [locale, catalog] of Object.entries(STRING_CATALOGS)) {
      for (const [source, translated] of Object.entries(catalog)) {
        const expected = new Set([...source.matchAll(/\{(\w+)\}/g)].map((match) => match[1]));
        const actual = new Set([...translated.matchAll(/\{(\w+)\}/g)].map((match) => match[1]));
        const missing = [...expected].filter((name) => !actual.has(name));
        expect(missing, `${locale}: "${source}" lost placeholders`).toEqual([]);
      }
    }
  });

  it('falls back to English and decodes JSX entities', () => {
    expect(translate('en', 'Bring everyone')).toBe('Bring everyone');
    expect(translate('uz', 'AI Prompt &amp; Guide')).toBe('AI prompt va qo‘llanma');
    expect(decodeEntities('Keep &amp; share')).toBe('Keep & share');
    expect(fillTemplate('Due {date}', { date: 'Friday' })).toBe('Due Friday');
    expect(translate('es', 'Due {date}', { date: 'viernes' })).toBe('Entrega viernes');
  });

  it('translates server error codes through the same catalogues', () => {
    expect(translate('ru', SERVER_ERROR_MESSAGES.nickname_taken)).toBe('Этот ник уже есть в комнате. Попробуйте немного изменить его.');
    expect(translate('en', SERVER_ERROR_MESSAGES.email_taken)).toBe('An account with this email already exists.');
  });
});
