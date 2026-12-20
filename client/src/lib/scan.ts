export type ScanExtraction = { pin: string | null; url: string | null };

/**
 * Pulls a six-digit game PIN out of whatever a QR code contains.
 * Accepts bare PINs, `/join/<pin>` links, and links that carry `?pin=`/`?game=`.
 * If the QR code only has an absolute URL, it is returned as `url` so the
 * scanner can follow it when the host shared an external link.
 */
export function parseScanPayload(raw: string): ScanExtraction {
  const text = raw.trim();
  if (!text) return { pin: null, url: null };
  const direct = /^(\d{6})$/.exec(text);
  if (direct) return { pin: direct[1], url: null };
  let absoluteUrl: string | null = null;
  try {
    const url = new URL(text);
    if (url.protocol === 'http:' || url.protocol === 'https:') absoluteUrl = url.toString();
    const fromJoin = /\/join\/(\d{6})/.exec(url.pathname) ?? /\/play\/(\d{6})/.exec(url.pathname);
    if (fromJoin) return { pin: fromJoin[1], url: absoluteUrl };
    const pinParam = url.searchParams.get('pin') ?? url.searchParams.get('game');
    if (pinParam && /^\d{6}$/.test(pinParam)) return { pin: pinParam, url: absoluteUrl };
    if (absoluteUrl) return { pin: null, url: absoluteUrl };
  } catch {
    /* not a URL — fall through to the loose match */
  }
  const loose = /(?:^|\D)(\d{6})(?!\d)/.exec(text);
  return { pin: loose ? loose[1] : null, url: null };
}

export function extractPin(raw: string): string | null {
  return parseScanPayload(raw).pin;
}
