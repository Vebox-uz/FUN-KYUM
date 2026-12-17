import type { SVGProps } from 'react';

const paths: Record<string, string> = {
  menu: 'M4 7h16M4 12h16M4 17h16', close: 'm6 6 12 12M18 6 6 18', search: 'm20 20-4.2-4.2M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z',
  arrow: 'M5 12h14m-6-6 6 6-6 6', back: 'M19 12H5m6 6-6-6 6-6', check: 'm5 12 4 4L19 6',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3m-11 0h12v10H6V10Z', heart: 'M20.8 8.6c0 5.2-8.8 10-8.8 10S3.2 13.8 3.2 8.6A4.6 4.6 0 0 1 12 6.4a4.6 4.6 0 0 1 8.8 2.2Z',
  trophy: 'M8 21h8m-4-4v4m-6-17h12v5a6 6 0 0 1-12 0V4Zm0 3H3v2a5 5 0 0 0 5 5m8-7h5v2a5 5 0 0 1-5 5',
  clock: 'M12 8v4l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', users: 'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m6-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm10 10v-2a4 4 0 0 0-3-3.87m-1-11.13a4 4 0 0 1 0 7.75',
  play: 'm8 5 12 7-12 7V5Z', pause: 'M9 5v14m6-14v14', volume: 'M11 5 6 9H3v6h3l5 4V5Zm4 4a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-6v3m0 14v3m10-10h-3M5 12H2m17.07-7.07-2.12 2.12M7.05 16.95l-2.12 2.12m14.14 0-2.12-2.12M7.05 7.05 4.93 4.93',
  spark: 'm12 3 1.4 5.6L19 10l-5.6 1.4L12 17l-1.4-5.6L5 10l5.6-1.4L12 3Zm7 12 .7 2.3L22 18l-2.3.7L19 21l-.7-2.3L16 18l2.3-.7L19 15Z',
  sun: 'M12 3v2m0 14v2m9-9h-2M5 12H3m15.36-6.36-1.42 1.42M7.06 16.94l-1.42 1.42m12.72 0-1.42-1.42M7.06 7.06 5.64 5.64M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  moon: 'M20.9 13A8.5 8.5 0 0 1 11 3.1 8.5 8.5 0 1 0 20.9 13Z',
  copy: 'M8 8V4h12v12h-4M4 8h12v12H4V8Z',
  logout: 'M10 17l5-5-5-5m5 5H3m10-8h5a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3h-5',
  plus: 'M12 5v14m-7-7h14', upload: 'M12 16V4m-5 5 5-5 5 5M4 20h16', flag: 'M5 21V4m0 0c6-4 8 4 14 0v11c-6 4-8-4-14 0',
  share: 'M12 16V3m-5 5 5-5 5 5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7',
  wifi: 'M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01',
  chevron: 'm9 18 6-6-6-6', trash: 'M3 6h18m-2 0-1 14H6L5 6m4 0V4h6v2m-5 4v6m4-6v6',
  edit: 'm16 4 4 4L8 20H4v-4L16 4Zm-2 2 4 4', share2: 'M12 5v14m-5-7 5-7 5 7',
  info: 'M12 11v5m0-8h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  closeCircle: 'M15 9l-6 6m0-6 6 6m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  external: 'M14 3h7v7m0-7L10 14m4-11H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  shield: 'M12 3 5 6v6c0 5 3.5 8 7 9 3.5-1 7-4 7-9V6l-7-3Zm-2.5 9 1.8 1.8L15 10',
  eye: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Zm10 2.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  eyeOff: 'm3 3 18 18M10.6 10.6a2.5 2.5 0 0 0 3.3 3.3M9.9 5.2A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a16.5 16.5 0 0 1-3.3 4.1M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7c1.6 0 3.1-.4 4.4-1',
  globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20Z',
  link: 'M10 13a5 5 0 0 0 7.1 0l2.8-2.8a5 5 0 0 0-7.1-7.1L11.2 4.7M14 11a5 5 0 0 0-7.1 0L4.1 13.8a5 5 0 0 0 7.1 7.1l1.6-1.6',
  music: 'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  type: 'M4 7V4h16v3M9 20h6M12 4v16',
  download: 'M12 4v12m-5-5 5 5 5-5M4 20h16',
  monitor: 'M3 5h18v12H3V5Zm5 15h8m-4-3v3',
  image: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6Zm5 4a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm-4 8 4.5-4.5a1.5 1.5 0 0 1 2.1 0L15 17m-2-2 1.8-1.8a1.5 1.5 0 0 1 2.1 0L20 16.3',
  camera: 'M4 8a2 2 0 0 1 2-2h2l1.5-2h5L16 6h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8Zm8 9a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z'
};

export function Icon({ name, size = 20, strokeWidth = 1.8, ...props }: SVGProps<SVGSVGElement> & { name: keyof typeof paths; size?: number; strokeWidth?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" {...props}><path d={paths[name]} /></svg>;
}

export function BrandMark({ size = 36 }: { size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 40 40" fill="none">
    <path d="M20 2.8 38 20 20 37.2 2 20 20 2.8Z" fill="#f05a3a" stroke="#1f2926" strokeWidth="2.2" />
    <path d="m21.5 8-9 13h7l-1 11 9-14h-7l1-10Z" fill="#fff8ec" stroke="#1f2926" strokeLinejoin="round" strokeWidth="1.4" />
  </svg>;
}
