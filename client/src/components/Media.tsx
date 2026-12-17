import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from './Icon';
import { ACCEPTED_IMAGE_ATTR, isImageLoaded, markImageLoaded } from '../lib/images';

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
  onRemove?: () => void;
  emptyAlt?: string;
}) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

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
              <Icon name="upload" size={14} /> Replace
            </label>
            {onRemove && (
              <button type="button" className="button button-quiet small danger-text" disabled={busy} onClick={onRemove}>
                <Icon name="trash" size={14} /> Remove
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
                  {required ? 'Required' : 'Optional'}
                </em>
              )}
            </strong>
            <span>{hint}</span>
          </span>
        </label>
      )}
      {error && <p className="image-drop-error" role="alert">{error}</p>}
    </div>
  );
}
