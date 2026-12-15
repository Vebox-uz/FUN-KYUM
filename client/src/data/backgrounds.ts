export const backgrounds = [
  { id: 'orbit', name: 'Orbit', color: '#dbe2df', motif: 'A small solar system in motion' },
  { id: 'garden', name: 'Garden', color: '#c9dcc4', motif: 'Leafy shapes and seed dots' },
  { id: 'wave', name: 'Tidal', color: '#c9e0e2', motif: 'Stacked ocean rings' },
  { id: 'arcade', name: 'Arcade', color: '#f4d99b', motif: 'Retro blocks and pixels' },
  { id: 'candy', name: 'Candy shop', color: '#f1c8bd', motif: 'Sweet circles and stripes' },
  { id: 'jungle', name: 'Jungle', color: '#a9c5a0', motif: 'Canopy leaves and vines' },
  { id: 'sunset', name: 'Sunset', color: '#edbca1', motif: 'Layered evening sun' },
  { id: 'science', name: 'Lab notes', color: '#c6d8d2', motif: 'Molecules and orbit paths' },
  { id: 'city', name: 'City lights', color: '#bbc9d1', motif: 'Night windows and rooftops' },
  { id: 'sports', name: 'Playground', color: '#d3dfa8', motif: 'Court lines and bouncing balls' },
  { id: 'doodle', name: 'Doodle pad', color: '#e8ddbd', motif: 'Hand-drawn loops and stars' },
  { id: 'citrus', name: 'Citrus', color: '#e9d985', motif: 'Cut fruit and sunny wedges' },
  { id: 'rainbow', name: 'Color parade', color: '#dfc6d7', motif: 'Offset arches and dots' },
  { id: 'crystal', name: 'Crystal cave', color: '#c7c9dd', motif: 'Faceted gems and glints' },
  { id: 'desert', name: 'Desert trek', color: '#e7c49a', motif: 'Dune curves and a rising sun' },
  { id: 'lava', name: 'Lava lamp', color: '#d9aaa2', motif: 'Slow, blobby shapes' },
  { id: 'clouds', name: 'Cloud club', color: '#d1e3e5', motif: 'Soft clouds and sky dots' },
  { id: 'music', name: 'Sound check', color: '#e3c4a9', motif: 'Sound waves and record circles' },
  { id: 'ocean', name: 'Deep blue', color: '#a9c7d0', motif: 'Tide pools and bubbles' },
  { id: 'blueprint', name: 'Blueprint', color: '#b8cad1', motif: 'Grid lines and geometric marks' }
] as const;
export type BackgroundId = typeof backgrounds[number]['id'];
