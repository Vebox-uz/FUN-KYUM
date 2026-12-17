import { useEffect } from 'react';
import { api } from './api';
import type { ImageUploadKind, UploadedImage } from '../types';

export const ACCEPTED_IMAGE_ATTR = 'image/jpeg,image/png,image/webp,image/avif';
const MAX_IMAGE_URL_LEN = 2048;

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function isPrivateOrReservedIpv4(host: string): boolean {
  const match = IPV4_RE.exec(host);
  if (!match) return false;
  const parts = match.slice(1).map(Number);
  if (parts.some((n) => n > 255)) return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

export function isValidPublicImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_IMAGE_URL_LEN) return false;
  if (/[\u0000-\u001f\u007f\s"'<>`\\]/.test(trimmed)) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== '443') return false;
  if (parsed.pathname.length <= 1 && !parsed.search) return false;
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost') return false;
  if (host.startsWith('[') && host.endsWith(']')) {
    const inner = host.slice(1, -1);
    if (inner === '::' || inner === '::1' || /^(?:fc|fd|fe[89ab]|ff)/i.test(inner)) return false;
    return inner.includes(':');
  }
  if (isPrivateOrReservedIpv4(host)) return false;
  if (!host.includes('.') || host.startsWith('.') || host.endsWith('.') || host.includes('..')) return false;
  if (/\.(?:localhost|local|internal|localdomain|home\.arpa)$/.test(host)) return false;
  return true;
}
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
const ALLOWED_EXT = /\.(?:jpe?g|png|webp|avif)$/i;
const MAX_RAW_BYTES = 20 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const PRE_RESIZE_BYTES = Math.round(1.5 * 1024 * 1024);

const MAX_CLIENT_EDGE: Record<ImageUploadKind, number> = {
  avatar: 640,
  cover: 1600,
  question: 1600
};

const prefetchedUrls = new Set<string>();
const loadedUrls = new Set<string>();

export function isImageLoaded(url?: string | null): boolean {
  return Boolean(url && loadedUrls.has(url));
}

export function markImageLoaded(url?: string | null): void {
  if (!url || url.startsWith('blob:') || url.startsWith('data:')) return;
  loadedUrls.add(url);
  if (loadedUrls.size > 400) {
    const oldest = loadedUrls.values().next().value;
    if (oldest) loadedUrls.delete(oldest);
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function pickPreviewVariant(uploaded: UploadedImage): string | undefined {
  const candidate = uploaded.mediumUrl || uploaded.thumbUrl;
  return candidate && candidate !== uploaded.url ? candidate : undefined;
}

export function validateImageFile(file: File): string | null {
  const hasAllowedMime = file.type ? ALLOWED_MIME.has(file.type.toLowerCase()) : false;
  const hasAllowedExt = !file.type && ALLOWED_EXT.test(file.name);
  if (!hasAllowedMime && !hasAllowedExt) {
    return 'Choose a JPEG, PNG, WebP, or AVIF image.';
  }
  if (file.size === 0) {
    return 'That image file appears to be empty.';
  }
  if (file.size > MAX_RAW_BYTES) {
    return 'Choose an image smaller than 20 MB.';
  }
  return null;
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), mime, quality));
}

/**
 * Keeps the original file untouched when it is already reasonably sized in a
 * server-supported format so we avoid double lossy compression. Very large
 * photos or AVIF files are gently downscaled (still above server target size)
 * before upload so slow connections finish quickly while the server performs
 * the final Lanczos3 resize and adaptive JPEG/WebP encoding.
 */
export async function prepareImageForUpload(file: File, kind: ImageUploadKind): Promise<File> {
  const error = validateImageFile(file);
  if (error) throw new Error(error);

  const isAvif = file.type.toLowerCase() === 'image/avif' || /\.avif$/i.test(file.name);
  const maxEdge = MAX_CLIENT_EDGE[kind];
  const needsSizeCheck = typeof createImageBitmap === 'function' && typeof document !== 'undefined';

  if (!needsSizeCheck) {
    if (isAvif) throw new Error('This browser cannot convert AVIF images. Save the image as JPEG, PNG, or WebP.');
    if (file.size > MAX_UPLOAD_BYTES) throw new Error('Images must be 10 MB or smaller.');
    return file;
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const { width, height } = bitmap;
    const longest = Math.max(width, height);
    const shouldTranscode = isAvif || file.size > PRE_RESIZE_BYTES || longest > maxEdge;
    if (!shouldTranscode) return file;

    const scale = Math.min(1, maxEdge / Math.max(1, longest));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const context = canvas.getContext('2d');
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, targetW, targetH);

    let blob = await canvasToBlob(canvas, 'image/webp', 0.9);
    let outMime = 'image/webp';
    let outExt = 'webp';
    if (!blob || blob.type !== 'image/webp') {
      // Composite onto warm cream when falling back to JPEG so alpha never turns black.
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = '#fffdf7';
      context.fillRect(0, 0, targetW, targetH);
      blob = await canvasToBlob(canvas, 'image/jpeg', 0.9);
      outMime = 'image/jpeg';
      outExt = 'jpg';
    }
    if (!blob) return file;

    // Keep the original when it was already smaller, within dimensions, and server-supported.
    if (!isAvif && longest <= maxEdge && file.size <= MAX_UPLOAD_BYTES && blob.size >= file.size) {
      return file;
    }
    if (blob.size > MAX_UPLOAD_BYTES) {
      throw new Error('This image is still over 10 MB after resizing. Choose a smaller image.');
    }
    return new File([blob], `${kind}.${outExt}`, { type: outMime });
  } catch (caught) {
    if (isAvif) {
      throw new Error('Could not convert this AVIF image. Try JPEG, PNG, or WebP.');
    }
    if (caught instanceof Error && /10 MB|20 MB|JPEG|empty/i.test(caught.message)) {
      throw caught;
    }
    if (file.size <= MAX_UPLOAD_BYTES) return file;
    throw new Error('Images must be 10 MB or smaller.');
  } finally {
    bitmap?.close();
  }
}

export async function uploadImage(
  file: File,
  kind: ImageUploadKind,
  onStage?: (stage: 'preparing' | 'uploading') => void
): Promise<UploadedImage & { originalBytes: number }> {
  onStage?.('preparing');
  const prepared = await prepareImageForUpload(file, kind);
  onStage?.('uploading');
  const uploaded = await api.uploadImage(prepared, kind);
  markImageLoaded(uploaded.url);
  return { ...uploaded, originalBytes: file.size };
}

export function prefetchImage(url?: string | null): void {
  if (!url || typeof Image === 'undefined' || prefetchedUrls.has(url) || loadedUrls.has(url)) return;
  prefetchedUrls.add(url);
  const img = new Image();
  img.referrerPolicy = 'no-referrer';
  img.decoding = 'async';
  img.onload = () => markImageLoaded(url);
  img.onerror = () => prefetchedUrls.delete(url);
  img.src = url;
}

export function usePrefetchImage(url?: string | null): void {
  useEffect(() => {
    if (url) prefetchImage(url);
  }, [url]);
}

export function createPreviewUrl(file: File): string | null {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  try {
    return URL.createObjectURL(file);
  } catch {
    return null;
  }
}

export function revokePreviewUrl(url: string | null): void {
  if (!url || typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    // Ignore already-revoked object URLs.
  }
}
