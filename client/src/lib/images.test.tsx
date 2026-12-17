import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { formatBytes, pickPreviewVariant, prepareImageForUpload, validateImageFile } from './images';
import { Avatar, ProgressiveImage } from '../components/Media';
import { QuizCard } from '../components/UI';
import { seedQuizzes } from '../data/seed';

afterEach(() => {
  cleanup();
});

describe('image helpers', () => {
  it('validates allowed raster formats and rejects SVG or empty files', () => {
    expect(validateImageFile(new File(['abc'], 'photo.jpg', { type: 'image/jpeg' }))).toBeNull();
    expect(validateImageFile(new File(['abc'], 'photo.webp', { type: '' }))).toBeNull();
    expect(validateImageFile(new File(['<svg/>'], 'icon.svg', { type: 'image/svg+xml' }))).toMatch(/JPEG, PNG, WebP/i);
    expect(validateImageFile(new File([], 'empty.png', { type: 'image/png' }))).toMatch(/empty/i);
  });

  it('formats byte sizes cleanly and picks the best preview variant', () => {
    expect(formatBytes(0)).toBe('0 KB');
    expect(formatBytes(420)).toBe('1 KB');
    expect(formatBytes(48 * 1024)).toBe('48 KB');
    expect(formatBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
    expect(pickPreviewVariant({
      url: 'https://i.ibb.co/a/full.jpg',
      mediumUrl: 'https://i.ibb.co/a/med.jpg',
      thumbUrl: 'https://i.ibb.co/a/thumb.jpg',
      width: 1280,
      height: 720,
      bytes: 120000,
      mimeType: 'image/jpeg'
    })).toBe('https://i.ibb.co/a/med.jpg');
    expect(pickPreviewVariant({
      url: 'https://i.ibb.co/a/full.jpg',
      mediumUrl: 'https://i.ibb.co/a/full.jpg',
      width: 400,
      height: 300,
      bytes: 20000,
      mimeType: 'image/jpeg'
    })).toBeUndefined();
  });

  it('passes small server-supported files through untouched when createImageBitmap is unavailable', async () => {
    const original = new File([new Uint8Array(1024)], 'pic.jpg', { type: 'image/jpeg' });
    const prepared = await prepareImageForUpload(original, 'question');
    expect(prepared).toBe(original);
  });
});

describe('media components', () => {
  it('renders avatar image and falls back to initial on load error', () => {
    const { container } = render(<Avatar name="Ada Lovelace" src="https://i.ibb.co/a/ada.jpg" decorative={false} />);
    const img = screen.getByRole('img', { name: 'Ada Lovelace avatar' });
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer');
    fireEvent.error(img);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('A');
  });

  it('renders ProgressiveImage with blur-up thumb until full image finishes loading', () => {
    const { container } = render(
      <ProgressiveImage
        src="https://i.ibb.co/a/full.jpg"
        thumbSrc="https://i.ibb.co/a/thumb.jpg"
        alt="Diagram"
      />
    );
    expect(container.querySelector('.prog-image-thumb')).toHaveAttribute('src', 'https://i.ibb.co/a/thumb.jpg');
    const full = screen.getByRole('img', { name: 'Diagram' });
    fireEvent.load(full);
    expect(container.querySelector('.prog-image-thumb')).toBeNull();
    expect(container.querySelector('.prog-image')).toHaveClass('is-loaded');
  });

  it('shows custom cover thumbnail on QuizCard when coverImageUrl is set', () => {
    const { container } = render(
      <MemoryRouter>
        <QuizCard quiz={{
          ...seedQuizzes[0],
          coverImageUrl: 'https://i.ibb.co/a/cover-full.jpg',
          coverThumbUrl: 'https://i.ibb.co/a/cover-med.jpg'
        }} />
      </MemoryRouter>
    );
    const img = container.querySelector('.quiz-art-cover img');
    expect(img).toHaveAttribute('src', 'https://i.ibb.co/a/cover-med.jpg');
  });
});
