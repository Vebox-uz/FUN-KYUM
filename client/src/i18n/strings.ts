// Interface language packs.
//
// The browser bundle ships English only: the `en` dictionary in `en.ts` plus
// the English source sentences used as `t()` input. Every other interface
// locale is a JSON pack served by the API (`GET /api/v1/locales/:locale`),
// downloaded only when a visitor picks that language and then cached on the
// device (IndexedDB, with a localStorage mirror for instant boot).
//
// A pack holds two maps:
//   - `messages`: workspace keys (`nav.discover`) → translation
//   - `strings`:  English source sentences → translation
//
// Missing entries fall back to English, so an incomplete pack never breaks the
// interface.

/** English source sentence → translation. */
export type StringCatalog = Record<string, string>;

/** Workspace message key (`nav.discover`) → translation. */
export type MessageCatalog = Record<string, string>;

/** One downloadable interface language. */
export interface LocalePack {
  id: string;
  messages: MessageCatalog;
  strings: StringCatalog;
}

/** Metadata for one pack offered by the API (`GET /api/v1/locales`). */
export interface LocalePackInfo {
  id: string;
  bytes: number;
  etag: string;
}

/** Shape check for payloads that arrive from the network or device storage. */
export function isLocalePack(value: unknown, expectedId?: string): value is LocalePack {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<LocalePack>;
  if (typeof candidate.id !== 'string' || candidate.id.length === 0) return false;
  if (expectedId && candidate.id !== expectedId) return false;
  if (!candidate.messages || typeof candidate.messages !== 'object' || Array.isArray(candidate.messages)) return false;
  if (!candidate.strings || typeof candidate.strings !== 'object' || Array.isArray(candidate.strings)) return false;
  for (const value of Object.values(candidate.strings)) {
    if (typeof value !== 'string') return false;
  }
  for (const value of Object.values(candidate.messages)) {
    if (typeof value !== 'string') return false;
  }
  return true;
}

/** Interpolates `{name}` placeholders in a translated template. */
export function fillTemplate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}
