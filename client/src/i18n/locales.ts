export type Locale = 'en' | 'uz' | 'ru' | 'es' | 'fr' | 'de' | 'pt';

export type LocaleMeta = {
  id: Locale;
  label: string;
  english: string;
  short: string;
  region: string;
};

export const LOCALES: ReadonlyArray<LocaleMeta> = [
  { id: 'en', label: 'English', english: 'English', short: 'EN', region: 'Global' },
  { id: 'uz', label: "O‘zbekcha", english: 'Uzbek', short: 'UZ', region: 'Uzbekistan' },
  { id: 'ru', label: 'Русский', english: 'Russian', short: 'RU', region: 'CIS & beyond' },
  { id: 'es', label: 'Español', english: 'Spanish', short: 'ES', region: 'Spain & LatAm' },
  { id: 'fr', label: 'Français', english: 'French', short: 'FR', region: 'France & Africa' },
  { id: 'de', label: 'Deutsch', english: 'German', short: 'DE', region: 'DACH region' },
  { id: 'pt', label: 'Português', english: 'Portuguese', short: 'PT', region: 'Brazil & Portugal' }
];

export const DEFAULT_LOCALE: Locale = 'en';

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && LOCALES.some((item) => item.id === value);
}

/** Quiz content languages. These describe the language of the questions themselves. */
export const QUIZ_LANGUAGES: ReadonlyArray<{ id: string; label: string; short: string }> = [
  { id: 'en', label: 'English', short: 'EN' },
  { id: 'uz', label: "O‘zbekcha", short: 'UZ' },
  { id: 'ru', label: 'Русский', short: 'RU' },
  { id: 'es', label: 'Español', short: 'ES' },
  { id: 'fr', label: 'Français', short: 'FR' },
  { id: 'de', label: 'Deutsch', short: 'DE' },
  { id: 'pt', label: 'Português', short: 'PT' },
  { id: 'tr', label: 'Türkçe', short: 'TR' },
  { id: 'ar', label: 'العربية', short: 'AR' },
  { id: 'hi', label: 'हिन्दी', short: 'HI' }
];

export const DEFAULT_QUIZ_LANGUAGE = 'en';

export function normalizeQuizLanguage(value: unknown): string {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (raw === 'uzb' || raw === 'uz-uz' || raw === 'o‘zbek' || raw === "o'zbek") return 'uz';
  const base = raw.split(/[-_]/)[0];
  return QUIZ_LANGUAGES.some((item) => item.id === base) ? base : DEFAULT_QUIZ_LANGUAGE;
}
