import { useCallback, useSyncExternalStore } from 'react';
import { usePreferences } from '../state/preferences';
import type { Locale } from './locales';
import { en, type MessageKey } from './en';
import { fillTemplate, type LocalePack } from './strings';
import { activeLocalePack, getLocalePackState, subscribeLocalePack } from './localePack';

/** The pack currently applied to the interface, or `null` for English. */
function currentPack(locale: Locale): LocalePack | null {
  return activeLocalePack(locale);
}

export { getLocalePackState, subscribeLocalePack };

/**
 * `t()` accepts either a typed message key (`'nav.discover'`) or an English
 * source sentence (`'Find your next good question.'`). Source sentences are
 * translated through the string catalogues so every visible word follows the
 * chosen interface language; an untranslated sentence falls back to English.
 */
export type Translate = {
  (key: MessageKey, vars?: Record<string, string | number>): string;
  (text: string, vars?: Record<string, string | number>): string;
};

function interpolate(template: string, vars?: Record<string, string | number>): string {
  return fillTemplate(template, vars);
}

export function lookupSourceText(locale: Locale, text: string): string {
  if (locale === 'en') return text;
  const catalog = currentPack(locale)?.strings;
  if (!catalog) return text;
  if (text in catalog) return catalog[text];
  const decoded = decodeEntities(text);
  if (decoded !== text && decoded in catalog) return catalog[decoded];
  return text;
}

const ENTITY_RE = /&(amp|lt|gt|quot|apos|nbsp|middot|hellip|mdash|ndash|rsquo|lsquo|ldquo|rdquo);/g;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', middot: '·', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };

/**
 * JSX text keeps HTML entities in its source (`AI Prompt &amp; Guide`). When a
 * sentence moves into a `t()` call it is plain text, so decode the handful of
 * entities the source uses before looking up a translation.
 */
export function decodeEntities(text: string): string {
  return text.includes('&') ? text.replace(ENTITY_RE, (whole, name: string) => ENTITIES[name] ?? whole) : text;
}

export function translate(locale: Locale, key: string, vars?: Record<string, string | number>): string {
  const pack = currentPack(locale);
  if (pack && key in pack.messages) return interpolate(pack.messages[key], vars);
  const english = en as Record<string, string>;
  if (key in english) return interpolate(english[key], vars);
  return interpolate(decodeEntities(lookupSourceText(locale, key)), vars);
}

export function useI18n(): { locale: Locale; t: Translate } {
  const locale = usePreferences((state) => state.locale);
  // Re-render when a language pack finishes downloading or is swapped in.
  const packState = useSyncExternalStore(subscribeLocalePack, getLocalePackState, getLocalePackState);
  const packId = packState.active && packState.active.id === locale ? packState.active.id : null;
  const t = useCallback<Translate>(((key: string, vars?: Record<string, string | number>) => translate(locale, key, vars)) as Translate, [locale, packId]);
  return { locale, t };
}

/** Translates arbitrary server text outside React components (for example in lib helpers). */
export function translateServerText(locale: Locale, text: string): string {
  const pack = currentPack(locale);
  if (pack && text in pack.messages) return pack.messages[text];
  return lookupSourceText(locale, text);
}
