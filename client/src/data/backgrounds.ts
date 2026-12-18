export type BackgroundEntry = {
  id: string;
  name: string;
  color: string;
  motif: string;
  tagline: string;
  image: string;
  thumb: string;
};

const theme = (id: string, name: string, color: string, motif: string, tagline: string): BackgroundEntry => ({
  id,
  name,
  color,
  motif,
  tagline,
  image: `/images/theme-${id}.webp`,
  thumb: `/images/theme-${id}-sm.webp`
});

/**
 * Twenty room themes. Each ships a 1280×720 illustration (webp) and a
 * lightweight 320×240 thumbnail used by pickers and quiz cards.
 */
export const backgrounds = [
  theme('orbit', 'Orbit', '#dbe2df', 'A small solar system in motion', 'Slow spin of planets and stars'),
  theme('garden', 'Garden', '#c9dcc4', 'Leafy shapes and seed dots', 'Soft leaves and growing stems'),
  theme('wave', 'Tidal', '#c9e0e2', 'Stacked ocean rings', 'Rolling rings of sea foam'),
  theme('arcade', 'Arcade', '#f4d99b', 'Retro blocks and pixels', 'Chunky pixels and arcade blocks'),
  theme('candy', 'Candy shop', '#f1c8bd', 'Sweet circles and stripes', 'Sprinkles, swirls, and sugar stripes'),
  theme('jungle', 'Jungle', '#a9c5a0', 'Canopy leaves and a hidden parrot', 'Canopy leaves and a hidden parrot'),
  theme('sunset', 'Sunset', '#edbca1', 'Layered evening sun', 'Layered evening sun'),
  theme('science', 'Lab notes', '#c6d8d2', 'Molecules and orbit paths', 'Molecules, beakers, and orbit paths'),
  theme('city', 'City lights', '#bbc9d1', 'Night windows and rooftops', 'Night windows and rooftop glow'),
  theme('sports', 'Playground', '#d3dfa8', 'Court lines and bouncing balls', 'Court lines and bouncing balls'),
  theme('doodle', 'Doodle pad', '#e8ddbd', 'Hand-drawn loops and stars', 'Hand-drawn loops, arrows, and stars'),
  theme('citrus', 'Citrus', '#e9d985', 'Cut fruit and sunny wedges', 'Cut fruit and sunny wedges'),
  theme('rainbow', 'Color parade', '#dfc6d7', 'Offset arches and dots', 'Offset arches in bright color'),
  theme('crystal', 'Crystal cave', '#c7c9dd', 'Faceted gems and glints', 'Faceted gems and little glints'),
  theme('desert', 'Desert trek', '#e7c49a', 'Dune curves and a rising sun', 'Dune curves under a rising sun'),
  theme('lava', 'Lava lamp', '#d9aaa2', 'Slow, blobby shapes', 'Slow, blobby shapes that drift'),
  theme('clouds', 'Cloud club', '#d1e3e5', 'Soft clouds and sky dots', 'Soft clouds and sky dots'),
  theme('music', 'Sound check', '#e3c4a9', 'Sound waves and record circles', 'Sound waves and spinning records'),
  theme('ocean', 'Deep blue', '#a9c7d0', 'Tide pools and bubbles', 'Tide pools and drifting bubbles'),
  theme('blueprint', 'Blueprint', '#b8cad1', 'Grid lines and geometric marks', 'Grid lines and geometric marks')
] as const;

export type BackgroundId = (typeof backgrounds)[number]['id'];
