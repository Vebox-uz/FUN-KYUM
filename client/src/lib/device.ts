import { api } from './api';
import { translate } from '../i18n/useI18n';
import { usePreferences } from '../state/preferences';

const t = (text: string) => translate(usePreferences.getState().locale, text);

export const DEVICE_KEY_STORAGE = 'quizblast:device-key:v1';
export const DEVICE_REGISTERED_STORAGE = 'quizblast:device-registered:v1';

/** Creates (or reuses) a stable random key that identifies this browser. */
export function getDeviceKey(): string {
  try {
    const existing = localStorage.getItem(DEVICE_KEY_STORAGE);
    if (existing && /^[A-Za-z0-9._-]{16,128}$/.test(existing)) return existing;
    const bytes = new Uint8Array(18);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
    const key = `qb-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
    localStorage.setItem(DEVICE_KEY_STORAGE, key);
    return key;
  } catch {
    return 'qb-fallback-device-key-0000000000000000';
  }
}

export function resetDeviceKey(): void {
  try {
    localStorage.removeItem(DEVICE_KEY_STORAGE);
    localStorage.removeItem(DEVICE_REGISTERED_STORAGE);
  } catch { /* storage may be unavailable */ }
}

/** Human-friendly platform and browser labels derived from the user agent. */
export function describeThisDevice(): { label: string; platform: string; browser: string } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const platform = /iPhone/i.test(ua) ? t('iPhone')
    : /iPad/i.test(ua) ? t('iPad')
    : /Android/i.test(ua) ? t('Android')
    : /Windows/i.test(ua) ? t('Windows')
    : /Mac OS X|Macintosh/i.test(ua) ? t('macOS')
    : /CrOS/i.test(ua) ? t('ChromeOS')
    : /Linux/i.test(ua) ? t('Linux')
    : t('Unknown platform');
  const browser = /Edg\//i.test(ua) ? t('Edge')
    : /OPR\/|Opera/i.test(ua) ? t('Opera')
    : /SamsungBrowser/i.test(ua) ? t('Samsung Internet')
    : /Chrome\//i.test(ua) ? t('Chrome')
    : /Firefox\//i.test(ua) ? t('Firefox')
    : /Safari\//i.test(ua) ? t('Safari')
    : t('Unknown browser');
  const mobile = /Android|iPhone|iPad|iPod/i.test(ua);
  return { label: `${platform} · ${browser}`, platform: `${platform}${mobile ? t(' (mobile)') : ''}`, browser };
}

/** Called before login/register so the server can tell devices apart. */
export function deviceHeaders(): Record<string, string> {
  const info = describeThisDevice();
  return {
    'x-device-key': getDeviceKey(),
    'x-device-info': JSON.stringify({ label: info.label, platform: info.platform, browser: info.browser })
  };
}

/**
 * After the first authenticated request we ask the browser for an approximate
 * location and attach it to the saved device. This is opt-in: the browser asks
 * once, and a refusal simply leaves the device without a location.
 */
export async function syncDeviceLocation(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return false;
  if (typeof window !== 'undefined' && !window.isSecureContext) return false;
  try {
    const already = sessionStorage.getItem('quizblast:geo-asked');
    if (already === 'denied') return false;
  } catch { /* ignore */ }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          await api.updateDeviceLocation({ latitude: position.coords.latitude, longitude: position.coords.longitude, source: 'gps' });
          resolve(true);
        } catch {
          resolve(false);
        }
      },
      () => {
        try { sessionStorage.setItem('quizblast:geo-asked', 'denied'); } catch { /* ignore */ }
        resolve(false);
      },
      { enableHighAccuracy: false, timeout: 12_000, maximumAge: 600_000 }
    );
  });
}
