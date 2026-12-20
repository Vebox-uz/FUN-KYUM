import { create } from 'zustand';
import { DEFAULT_LOCALE, isLocale, type Locale } from '../i18n/locales';
import { activateLocale, clearLocalePack, loadLocalePackList } from '../i18n/localePack';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';
export type TextSize = 'sm' | 'md' | 'lg' | 'xl';

export const THEME_STORAGE_KEY = 'quizblast:theme';
export const TEXT_SIZE_STORAGE_KEY = 'quizblast:text-size';
export const LOCALE_STORAGE_KEY = 'quizblast:locale';

export interface TextSizeOption {
  id: TextSize;
  label: string;
  short: string;
  scale: number;
  percent: string;
  hint: string;
}

/** Labels are English source text; translate with `t()` where they are rendered. */
export const TEXT_SIZE_OPTIONS: ReadonlyArray<TextSizeOption> = [
  { id: 'sm', label: 'Compact', short: 'S', scale: 0.875, percent: '88%', hint: 'Fits more on screen' },
  { id: 'md', label: 'Default', short: 'M', scale: 1, percent: '100%', hint: 'Balanced and crisp' },
  { id: 'lg', label: 'Large', short: 'L', scale: 1.125, percent: '113%', hint: 'Easier to read at a glance' },
  { id: 'xl', label: 'Extra large', short: 'XL', scale: 1.25, percent: '125%', hint: 'Big labels and prompts' }
];

const TEXT_SIZE_MAP: Record<TextSize, number> = {
  sm: 0.875,
  md: 1,
  lg: 1.125,
  xl: 1.25
};

function readTheme(): ThemePreference {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch { /* ignore */ }
  return 'light';
}

function readTextSize(): TextSize {
  try {
    const raw = localStorage.getItem(TEXT_SIZE_STORAGE_KEY);
    if (raw === 'sm' || raw === 'md' || raw === 'lg' || raw === 'xl') return raw;
  } catch { /* ignore */ }
  return 'md';
}

function readLocale(): Locale {
  try {
    const raw = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(raw)) return raw;
  } catch { /* ignore */ }
  return DEFAULT_LOCALE;
}

function systemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveTheme(theme: ThemePreference): ResolvedTheme {
  if (theme === 'system') return systemPrefersDark() ? 'dark' : 'light';
  return theme;
}

export function applyPreferencesToDocument(theme: ThemePreference, textSize: TextSize, locale: Locale = readLocale()): ResolvedTheme {
  const resolved = resolveTheme(theme);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.lang = locale;
    root.dataset.theme = resolved;
    root.dataset.textSize = textSize;
    root.style.setProperty('--text-scale', String(TEXT_SIZE_MAP[textSize]));
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = resolved === 'dark' ? '#171e1c' : '#f8f4eb';
  }
  return resolved;
}

interface PreferencesState {
  theme: ThemePreference;
  resolvedTheme: ResolvedTheme;
  textSize: TextSize;
  locale: Locale;
  /** Switches the interface language and starts downloading its pack. */
  setLocale: (locale: Locale) => void;
  setTheme: (theme: ThemePreference) => void;
  toggleTheme: () => void;
  setTextSize: (size: TextSize) => void;
  stepTextSize: (delta: -1 | 1) => void;
  syncFromSystem: () => void;
}

const initialTheme = readTheme();
const initialTextSize = readTextSize();
const initialLocale = readLocale();

export const usePreferences = create<PreferencesState>((set, get) => ({
  theme: initialTheme,
  resolvedTheme: resolveTheme(initialTheme),
  textSize: initialTextSize,
  locale: initialLocale,
  setLocale: (locale) => {
    try { localStorage.setItem(LOCALE_STORAGE_KEY, locale); } catch { /* ignore */ }
    const resolvedTheme = applyPreferencesToDocument(get().theme, get().textSize, locale);
    set({ locale, resolvedTheme });
    // English is already in the bundle; every other language is a pack the
    // device caches after the first download. An error here is shown by the
    // language picker, never thrown into the click handler.
    if (locale === 'en') clearLocalePack();
    else void activateLocale(locale).catch(() => undefined);
  },
  setTheme: (theme) => {
    try { localStorage.setItem(THEME_STORAGE_KEY, theme); } catch { /* ignore */ }
    const resolvedTheme = applyPreferencesToDocument(theme, get().textSize, get().locale);
    set({ theme, resolvedTheme });
  },
  toggleTheme: () => {
    const next: ThemePreference = get().resolvedTheme === 'dark' ? 'light' : 'dark';
    get().setTheme(next);
  },
  setTextSize: (textSize) => {
    try { localStorage.setItem(TEXT_SIZE_STORAGE_KEY, textSize); } catch { /* ignore */ }
    const resolvedTheme = applyPreferencesToDocument(get().theme, textSize, get().locale);
    set({ textSize, resolvedTheme });
  },
  stepTextSize: (delta) => {
    const order: TextSize[] = ['sm', 'md', 'lg', 'xl'];
    const currentIndex = order.indexOf(get().textSize);
    const nextIndex = Math.max(0, Math.min(order.length - 1, currentIndex + delta));
    get().setTextSize(order[nextIndex]);
  },
  syncFromSystem: () => {
    const { theme, textSize, locale } = get();
    if (theme === 'system') {
      const resolvedTheme = applyPreferencesToDocument(theme, textSize, locale);
      set({ resolvedTheme });
    }
  }
}));

let systemListenerBound = false;

export function initPreferences() {
  const { theme, textSize, locale, syncFromSystem } = usePreferences.getState();
  applyPreferencesToDocument(theme, textSize, locale);
  // Boot: English needs nothing; a chosen language loads its device-cached
  // pack first (instant) and revalidates from the API in the background.
  if (locale !== 'en') {
    void activateLocale(locale, { preferredCached: true }).catch(() => undefined);
    void loadLocalePackList();
  }
  if (systemListenerBound || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  systemListenerBound = true;
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', syncFromSystem);
  }
}
