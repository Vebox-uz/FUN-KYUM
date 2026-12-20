// Source-text catalogues.
//
// Every user-facing string in the app can be passed to `t()` as its English
// source text; the dictionaries below map that English text to translations.
// Missing entries fall back to the English source, so an incomplete catalogue
// never breaks the interface, while a complete one translates every pixel.

export type StringCatalog = Record<string, string>;

import { uzStrings } from './strings/uz';
import { ruStrings } from './strings/ru';
import { esStrings } from './strings/es';
import { frStrings } from './strings/fr';
import { deStrings } from './strings/de';
import { ptStrings } from './strings/pt';

export const STRING_CATALOGS: Record<string, StringCatalog> = {
  uz: uzStrings,
  ru: ruStrings,
  es: esStrings,
  fr: frStrings,
  de: deStrings,
  pt: ptStrings
};

/** Interpolates `{name}` placeholders in a translated template. */
export function fillTemplate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}
