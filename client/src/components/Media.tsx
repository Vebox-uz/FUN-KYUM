import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from './Icon';
import { ACCEPTED_IMAGE_ATTR, isImageLoaded, isValidPublicImageUrl, markImageLoaded } from '../lib/images';
import { useI18n } from '../i18n/useI18n';

export function Avatar({
  name,
  src,
  className = '',
  decorative = true
}: {
  name: string;
  src?: string | null;
  className?: string;
  decorative?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [src]);
  const initial = (name.trim().charAt(0) || '?').toUpperCase();
  const showImage = Boolean(src && !failed);
  return (
    <span className={`avatar-badge ${showImage ? 'has-image' : ''} ${className}`.trim()} aria-hidden={decorative || undefined}>
      {showImage ? (
        <img
          src={src!}
          alt={decorative ? '' : `${name} avatar`}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : initial}
    </span>
  );
}

export function ProgressiveImage({
  src,
  thumbSrc,
  alt,
  className = '',
  imgClassName = '',
  priority = false,
  fit = 'contain'
}: {
  src: string;
  thumbSrc?: string | null;
  alt: string;
  className?: string;
  imgClassName?: string;
  priority?: boolean;
  fit?: 'contain' | 'cover';
}) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = useState(() => src.startsWith('blob:') || isImageLoaded(src));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (src.startsWith('blob:') || isImageLoaded(src)) {
      setLoaded(true);
      return;
    }
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      markImageLoaded(src);
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [src]);

  const showThumb = Boolean(thumbSrc && thumbSrc !== src && !loaded && !failed);

  if (failed) {
    return (
      <span className={`prog-image is-failed fit-${fit} ${className}`.trim()} role={alt ? 'img' : undefined} aria-label={alt || undefined}>
        <Icon name="image" size={20} />
      </span>
    );
  }

  return (
    <span className={`prog-image fit-${fit} ${loaded ? 'is-loaded' : 'is-loading'} ${className}`.trim()}>
      {showThumb && (
        <img
          src={thumbSrc!}
          alt=""
          aria-hidden="true"
          className="prog-image-thumb"
          decoding="async"
          referrerPolicy="no-referrer"
        />
      )}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        className={`prog-image-full ${imgClassName}`.trim()}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => {
          markImageLoaded(src);
          setLoaded(true);
        }}
        onError={() => setFailed(true)}
      />
    </span>
  );
}

export function ImageDropZone({
  label,
  hint,
  value,
  thumbSrc,
  required = false,
  compact = false,
  busy = false,
  statusText,
  metaText,
  error,
  onSelectFile,
  onSetUrl,
  onRemove,
  emptyAlt = 'Selected image preview'
}: {
  label: string;
  hint: string;
  value?: string | null;
  thumbSrc?: string | null;
  required?: boolean;
  compact?: boolean;
  busy?: boolean;
  statusText?: string | null;
  metaText?: string | null;
  error?: string | null;
  onSelectFile: (file: File) => void;
  onSetUrl?: (url: string) => void;
  onRemove?: () => void;
  emptyAlt?: string;
}) {
  const { t } = useI18n();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [urlOpen, setUrlOpen] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');
  const [urlError, setUrlError] = useState('');

  useEffect(() => {
    setUrlError('');
    if (!urlOpen) setUrlDraft(value && !value.startsWith('blob:') ? value : '');
  }, [value, urlOpen]);

  function applyUrl() {
    if (!onSetUrl) return;
    const trimmed = urlDraft.trim();
    if (!trimmed) {
      setUrlError(t('Paste a direct public https:// image URL.'));
      return;
    }
    if (!isValidPublicImageUrl(trimmed)) {
      setUrlError(t('Use a valid public https:// image URL (no http:// or localhost).'));
      return;
    }
    setUrlError('');
    setUrlOpen(false);
    onSetUrl(trimmed);
  }

  function handleFiles(files: FileList | null) {
    const file = files?.[0];
    if (!file || busy) return;
    onSelectFile(file);
    if (inputRef.current) inputRef.current.value = '';
  }

  return (
    <div
      className={`image-drop-zone ${compact ? 'is-compact' : ''} ${dragging ? 'is-dragging' : ''} ${value ? 'has-value' : ''} ${busy ? 'is-busy' : ''}`.trim()}
      onDragOver={(event) => {
        event.preventDefault();
        if (!busy) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        handleFiles(event.dataTransfer.files);
      }}
    >
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={ACCEPTED_IMAGE_ATTR}
        disabled={busy}
        className="sr-only-input"
        onChange={(event) => handleFiles(event.target.files)}
      />

      {value ? (
        <div className="image-drop-preview">
          <ProgressiveImage
            src={value}
            thumbSrc={thumbSrc}
            alt={emptyAlt}
            fit={compact ? 'cover' : 'contain'}
            className="image-drop-media"
            priority
          />
          {busy && (
            <div className="image-drop-overlay" role="status" aria-live="polite">
              <span>{statusText || 'Optimizing…'}</span>
            </div>
          )}
          <div className="image-drop-toolbar">
            <label htmlFor={inputId} className={`button button-secondary small ${busy ? 'is-disabled' : ''}`.trim()}>
              <Icon name="upload" size={14} /> {t('Replace')}
            </label>
            {onRemove && (
              <button type="button" className="button button-quiet small danger-text" disabled={busy} onClick={onRemove}>
                <Icon name="trash" size={14} /> {t('Remove')}
              </button>
            )}
            {metaText && !busy && <span className="image-drop-meta">{metaText}</span>}
          </div>
        </div>
      ) : (
        <label htmlFor={inputId} className="image-drop-empty">
          <span className="image-drop-icon" aria-hidden="true">
            <Icon name={busy ? 'upload' : 'image'} size={compact ? 18 : 22} />
          </span>
          <span className="image-drop-copy">
            <strong>
              {busy ? (statusText || 'Optimizing & uploading…') : label}
              {!busy && (
                <em className={`image-drop-tag ${required ? 'is-required' : ''}`}>
                  {required ? t('Required') : t('Optional')}
                </em>
              )}
            </strong>
            <span>{hint}</span>
          </span>
        </label>
      )}
      {onSetUrl && !busy && (
        <div className="image-url-bar">
          {urlOpen ? (
            <div className="image-url-row">
              <input
                type="url"
                value={urlDraft}
                aria-label={`${label} URL`}
                placeholder="https://upload.wikimedia.org/… or Unsplash / Pexels URL"
                onChange={(event) => { setUrlDraft(event.target.value); setUrlError(''); }}
                onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); applyUrl(); } }}
              />
              <button type="button" className="button button-secondary small" onClick={applyUrl}>{t('Use URL')}</button>
              <button type="button" className="button button-quiet small" onClick={() => { setUrlOpen(false); setUrlError(''); }}>{t('Cancel')}</button>
            </div>
          ) : (
            <button type="button" className="image-url-toggle" onClick={() => setUrlOpen(true)}>
              <Icon name="link" size={13} /> {value ? t('Change image URL') : t('Or paste an open-source HTTPS image URL')}
            </button>
          )}
          {urlError && <p className="image-drop-error" role="alert">{urlError}</p>}
        </div>
      )}
      {error && <p className="image-drop-error" role="alert">{error}</p>}
    </div>
  );
}
