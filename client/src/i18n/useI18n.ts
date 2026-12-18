import { useCallback } from 'react';
import { usePreferences } from '../state/preferences';
import type { Locale } from './locales';
import { en, type Dictionary, type MessageKey } from './en';
import { uz } from './uz';
import { ru } from './ru';
import { es } from './es';
import { fr } from './fr';
import { de } from './de';
import { pt } from './pt';

export const DICTIONARIES: Record<Locale, Dictionary> = { en, uz, ru, es, fr, de, pt };

export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function translate(locale: Locale, key: MessageKey, vars?: Record<string, string | number>): string {
  const template = DICTIONARIES[locale]?.[key] ?? en[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}

export function useI18n(): { locale: Locale; t: Translate } {
  const locale = usePreferences((state) => state.locale);
  const t = useCallback<Translate>((key, vars) => translate(locale, key, vars), [locale]);
  return { locale, t };
}
