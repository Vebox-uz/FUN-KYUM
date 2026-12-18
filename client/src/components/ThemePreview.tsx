import { backgrounds, type BackgroundEntry } from '../data/backgrounds';

const themeMap = new Map<string, BackgroundEntry>(backgrounds.map((item) => [item.id, item]));

export function getBackgroundMeta(id?: string): BackgroundEntry {
  return themeMap.get(id ?? 'orbit') ?? backgrounds[0];
}

const CATEGORY_COLORS: Record<string, string> = {
  'General Knowledge': '#f05a3a',
  'Science': '#2c8e80',
  'Nature & Animals': '#3f8a63',
  'History': '#c58b3a',
  'Geography': '#4e8ea8',
  'Literature': '#8c629e',
  'Movies & Music': '#d96c84',
  'Sports': '#5b9952',
  'Technology & Coding': '#4a73a8',
  'Math & Logic': '#5d6ea8',
  'Food & Cooking': '#d9963b',
  'Art & Culture': '#b85c7d',
  'Language & Words': '#3d8b8f',
  'Riddles & Brain Teasers': '#8c629e',
  'Fun Facts': '#e05f6f',
  'Space': '#505b91',
  'Internet & Memes': '#e05f6f'
};

export function getCategoryColor(category: string) {
  return CATEGORY_COLORS[category] ?? '#2c8e80';
}

/** Ready-made theme illustration. Renders the shipped WebP artwork instead of inline SVG motifs. */
export function ThemeArt({
  id,
  className = '',
  priority = false
}: {
  id?: string;
  className?: string;
  priority?: boolean;
}) {
  const meta = getBackgroundMeta(id);
  return (
    <img
      className={`theme-art ${className}`.trim()}
      src={meta.image}
      alt=""
      aria-hidden="true"
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
    />
  );
}

export function ThemeSwatch({
  backgroundId,
  size = 'md'
}: {
  backgroundId?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}) {
  const meta = getBackgroundMeta(backgroundId);
  return (
    <span
      className={`theme-swatch theme-swatch-${size}`}
      style={{ backgroundColor: meta.color }}
      aria-hidden="true"
    >
      <img src={meta.thumb} alt="" loading="lazy" decoding="async" draggable={false} />
    </span>
  );
}
