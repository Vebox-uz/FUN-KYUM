// Loads and caches interface-language packs from the API.
//
// Flow when a visitor picks a language other than English:
//   1. Look in IndexedDB (device cache) — if present, apply it immediately.
//   2. Ask the server for the pack, sending the cached ETag as `If-None-Match`.
//      - `304 Not Modified`: the cached pack is current, keep it.
//      - `200 OK`: validate, apply and save to IndexedDB.
//      - network failure with a cached pack: keep using the cached pack.
//      - network failure without a cache: fall back to English and report the
//        error so the settings screen can offer a retry.
import type { Locale } from './locales';
import { isLocalePack, type LocalePack, type LocalePackInfo } from './strings';
import { readCachedPack, writeCachedPack, packMetaKey } from './localeStore';

const API_ORIGIN = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
export const LOCALE_API_BASE = `${API_ORIGIN}/api/v1/locales`;

/** Download state for one locale, shown in the settings language picker. */
export type LocalePackStatus = 'idle' | 'loading' | 'ready' | 'cached' | 'error';

export interface LocalePackState {
  status: Record<string, LocalePackStatus>;
  /** The pack currently applied to the UI, if any. */
  active: LocalePack | null;
  /** Locale whose pack is applied (always matches `active.id` when set). */
  locale: Locale | null;
  /** True while a pack request is in flight for `locale`. */
  loading: boolean;
  /** Number of available packs reported by the server. */
  available: LocalePackInfo[];
  availableLoaded: boolean;
  error: string | null;
}

type Listener = (state: LocalePackState) => void;

const listeners = new Set<Listener>();
let state: LocalePackState = {
  status: {},
  active: null,
  locale: null,
  loading: false,
  available: [],
  availableLoaded: false,
  error: null
};

function emit(next: Partial<LocalePackState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener(state);
}

export function getLocalePackState(): LocalePackState {
  return state;
}

export function subscribeLocalePack(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The applied pack for a locale, or `null` when English (or not loaded yet). */
export function activeLocalePack(locale: Locale): LocalePack | null {
  return state.active && state.active.id === locale ? state.active : null;
}

/** Applies a pack that is already in memory or on the device (synchronous path). */
export function applyLocalePack(pack: LocalePack, status: LocalePackStatus = 'ready'): void {
  emit({
    active: pack,
    locale: pack.id as Locale,
    status: { ...state.status, [pack.id]: status },
    error: null
  });
}

/** Drops the in-memory pack (back to English) without touching the device cache. */
export function clearLocalePack(): void {
  emit({ active: null, locale: null, loading: false, error: null });
}

/**
 * Synchronous first paint: reads the tiny metadata stamp in localStorage to
 * decide whether a cached pack exists, then loads it. Returns a promise that
 * resolves once the cached pack has been applied (or immediately on miss).
 */
export async function restoreCachedPack(locale: Locale): Promise<LocalePack | null> {
  if (locale === 'en') return null;
  const entry = await readCachedPack(locale);
  if (entry?.pack && isLocalePack(entry.pack, locale)) {
    applyLocalePack(entry.pack, 'cached');
    return entry.pack;
  }
  return null;
}

function cachedEtag(locale: string): string | null {
  try {
    const raw = localStorage.getItem(packMetaKey(locale));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { etag?: string | null };
    return typeof parsed.etag === 'string' && parsed.etag.length > 0 ? parsed.etag : null;
  } catch {
    return null;
  }
}

/** Fetches one pack from the API, validating and caching it. */
export async function fetchLocalePack(locale: Locale, signal?: AbortSignal): Promise<LocalePack> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const etag = cachedEtag(locale);
  if (etag) headers['If-None-Match'] = etag;
  const response = await fetch(`${LOCALE_API_BASE}/${encodeURIComponent(locale)}`, {
    headers,
    credentials: 'omit',
    cache: 'no-store',
    signal
  });
  if (response.status === 304) {
    const cached = await readCachedPack(locale);
    if (cached?.pack && isLocalePack(cached.pack, locale)) return cached.pack;
    // The stamp was stale (device cache cleared) — retry once without a validator.
    const fresh = await fetch(`${LOCALE_API_BASE}/${encodeURIComponent(locale)}`, { headers: { Accept: 'application/json' }, credentials: 'omit', cache: 'no-store' });
    if (!fresh.ok) throw new Error(`locale pack request failed (${fresh.status})`);
    const payload: unknown = await fresh.json();
    if (!isLocalePack(payload, locale)) throw new Error('locale pack is malformed');
    const responseEtag = fresh.headers.get('etag') ?? undefined;
    void writeCachedPack(locale, payload, responseEtag);
    return payload;
  }
  if (!response.ok) throw new Error(`locale pack request failed (${response.status})`);
  const payload: unknown = await response.json();
  if (!isLocalePack(payload, locale)) throw new Error('locale pack is malformed');
  const responseEtag = response.headers.get('etag') ?? undefined;
  void writeCachedPack(locale, payload, responseEtag);
  return payload;
}

/** Loads the pack list so the settings screen can show what is downloadable. */
export async function loadLocalePackList(): Promise<LocalePackInfo[]> {
  try {
    const response = await fetch(LOCALE_API_BASE, { headers: { Accept: 'application/json' }, credentials: 'omit' });
    if (!response.ok) throw new Error(`locale list request failed (${response.status})`);
    const payload = await response.json() as { items?: unknown };
    const items = Array.isArray(payload?.items) ? payload.items : [];
    const packs = items.filter((item): item is LocalePackInfo => Boolean(item && typeof item === 'object' && typeof (item as LocalePackInfo).id === 'string'));
    emit({ available: packs, availableLoaded: true });
    return packs;
  } catch {
    emit({ availableLoaded: true });
    return state.available;
  }
}

let inflight: string | null = null;
let activationSeq = 0;

/**
 * Makes `locale` the active interface language: restores any cached pack,
 * then refreshes it from the server (background on first load).
 * Resolves with the applied pack, or `null` for English / on failure.
 */
export async function activateLocale(locale: Locale, options: { preferredCached?: boolean } = {}): Promise<LocalePack | null> {
  const seq = ++activationSeq;
  if (locale === 'en') {
    clearLocalePack();
    return null;
  }
  emit({ loading: true, error: null, status: { ...state.status, [locale]: 'loading' } });

  const cached = await restoreCachedPack(locale);
  if (seq !== activationSeq) return null;
  if (cached) emit({ loading: false, status: { ...state.status, [locale]: 'cached' } });

  if (options.preferredCached && cached) {
    // Warm boot: show the device copy instantly and revalidate quietly.
    void refreshLocalePack(locale).catch(() => undefined);
    return cached;
  }

  try {
    const pack = await fetchLocalePack(locale);
    if (seq !== activationSeq) return null;
    applyLocalePack(pack, 'ready');
    emit({ loading: false, locale: pack.id as Locale });
    return pack;
  } catch {
    if (seq !== activationSeq) return null;
    if (cached) {
      emit({ loading: false, locale: cached.id as Locale, status: { ...state.status, [locale]: 'cached' }, error: null });
      return cached;
    }
    emit({ loading: false, error: locale, status: { ...state.status, [locale]: 'error' } });
    return null;
  }
}

/** Revalidates a pack with the server; a 304 keeps the cached copy. */
export async function refreshLocalePack(locale: Locale): Promise<boolean> {
  if (locale === 'en' || inflight === locale) return false;
  inflight = locale;
  const seq = activationSeq;
  try {
    const pack = await fetchLocalePack(locale);
    // Only touch the active pack when the user is still on this language.
    if (seq === activationSeq && state.locale === locale) applyLocalePack(pack, 'ready');
    return true;
  } catch {
    return false;
  } finally {
    inflight = null;
  }
}
