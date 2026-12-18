export type PlayerAvatar = {
  id: string;
  name: string;
  color: string;
  src: string;
};

/**
 * Mascot avatars shipped with the app. Every image is a 256px PNG under
 * /avatars plus a 96px "-sm" thumbnail for pickers and lobby chips.
 */
export const PLAYER_AVATARS: ReadonlyArray<PlayerAvatar> = [
  { id: 'sprout', name: 'Sprout', color: '#fde7c9', src: '/avatars/sprout.png' },
  { id: 'pepper', name: 'Pepper', color: '#f4e2ef', src: '/avatars/pepper.png' },
  { id: 'daisy', name: 'Daisy', color: '#fde7c9', src: '/avatars/daisy.png' },
  { id: 'fox', name: 'Fox', color: '#d9ede6', src: '/avatars/fox.png' },
  { id: 'cat', name: 'Cat', color: '#d8e8ef', src: '/avatars/cat.png' },
  { id: 'owl', name: 'Owl', color: '#e2e7f6', src: '/avatars/owl.png' },
  { id: 'kiwi', name: 'Kiwi', color: '#e2e7f6', src: '/avatars/kiwi.png' },
  { id: 'frog', name: 'Frog', color: '#e5f1d8', src: '/avatars/frog.png' },
  { id: 'plum', name: 'Plum', color: '#fbe0d4', src: '/avatars/plum.png' },
  { id: 'sunny', name: 'Sunny', color: '#efe3c8', src: '/avatars/sunny.png' },
  { id: 'star', name: 'Star', color: '#fbe0d4', src: '/avatars/star.png' },
  { id: 'bubble', name: 'Bubble', color: '#d9ede6', src: '/avatars/bubble.png' }
];

const avatarMap = new Map(PLAYER_AVATARS.map((avatar) => [avatar.id, avatar]));

export function avatarThumbSrc(id?: string | null): string {
  const avatar = avatarMap.get(id ?? '');
  return avatar ? avatar.src.replace('.png', '-sm.png') : '';
}

export function normalizeAvatarId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim().replace(/^avatar-/, '').replace(/\.png$/, '');
  return avatarMap.has(clean) ? clean : null;
}

export function randomAvatarId(current?: string | null): string {
  const pool = PLAYER_AVATARS.filter((avatar) => avatar.id !== current);
  return pool[Math.floor(Math.random() * pool.length)]?.id ?? PLAYER_AVATARS[0].id;
}
