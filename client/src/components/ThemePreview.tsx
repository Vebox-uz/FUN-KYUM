import { backgrounds, type BackgroundId } from '../data/backgrounds';

const themeMap = new Map(backgrounds.map((item) => [item.id, item]));

export function getBackgroundMeta(id?: string) {
  return themeMap.get((id ?? 'orbit') as BackgroundId) ?? backgrounds[0];
}

const CATEGORY_COLORS: Record<string, string> = {
  'General Knowledge': '#f05a3a',
  Science: '#2c8e80',
  History: '#c58b3a',
  Geography: '#4e8ea8',
  Literature: '#8c629e',
  Music: '#d96c84',
  'Film & TV': '#d97a45',
  Sports: '#5b9952',
  Technology: '#4a73a8',
  Nature: '#3f8a63',
  Food: '#d9963b',
  Art: '#b85c7d',
  Math: '#5d6ea8',
  Space: '#505b91',
  Language: '#3d8b8f',
  'Pop Culture': '#e05f6f'
};

export function getCategoryColor(category: string) {
  return CATEGORY_COLORS[category] ?? '#2c8e80';
}

export function ThemeMotifSvg({ id }: { id: BackgroundId }) {
  switch (id) {
    case 'garden':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><path d="M10 40C18 18 36 12 52 14C46 32 30 42 10 40Z" fill="#4f8258" opacity=".42"/><path d="M40 44C46 28 58 20 72 18C68 32 56 42 40 44Z" fill="#2c6e58" opacity=".32"/><circle cx="22" cy="14" r="3" fill="#f05a3a" opacity=".75"/><circle cx="62" cy="11" r="2.2" fill="#1f2926" opacity=".45"/></svg>;
    case 'wave':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><path d="M-4 28q12-9 24 0t24 0 24 0 16-4v28H-4Z" fill="#2c8e80" opacity=".28"/><path d="M-4 36q12-7 24 0t24 0 24 0 16-3v19H-4Z" fill="#205f6b" opacity=".26"/><circle cx="60" cy="14" r="6" fill="none" stroke="#1f2926" strokeWidth="1.2" opacity=".35"/></svg>;
    case 'arcade':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><rect x="10" y="10" width="12" height="12" fill="#f05a3a" opacity=".7"/><rect x="22" y="22" width="12" height="12" fill="#2c8e80" opacity=".6"/><rect x="34" y="10" width="12" height="12" fill="#1f2926" opacity=".22"/><rect x="52" y="16" width="16" height="8" fill="#577eab" opacity=".65"/><rect x="60" y="28" width="8" height="8" fill="#f05a3a" opacity=".55"/></svg>;
    case 'candy':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><path d="M-6 40 24-4m-4 52L54-4m-6 52L82-2" stroke="#fffdf8" strokeWidth="6" opacity=".45"/><circle cx="24" cy="24" r="8" fill="#f05a3a" opacity=".55"/><circle cx="56" cy="18" r="6" fill="#2c8e80" opacity=".45"/><circle cx="50" cy="36" r="4" fill="#e8b654" opacity=".8"/></svg>;
    case 'jungle':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><path d="M0 0C22 6 30 22 24 48H0Z" fill="#2c6348" opacity=".34"/><path d="M80 4C60 12 52 28 58 48h22Z" fill="#1f4f38" opacity=".3"/><path d="M26 0c4 14 14 20 26 16" fill="none" stroke="#1f2926" strokeWidth="1.2" opacity=".35"/></svg>;
    case 'sunset':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><circle cx="40" cy="32" r="16" fill="#f05a3a" opacity=".65"/><circle cx="40" cy="32" r="22" fill="none" stroke="#f05a3a" strokeWidth="1.2" opacity=".35"/><rect x="0" y="34" width="80" height="14" fill="#8f4a3c" opacity=".32"/><line x1="16" y1="40" x2="64" y2="40" stroke="#fff8ec" strokeWidth="1.4" opacity=".6"/></svg>;
    case 'science':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><line x1="20" y1="30" x2="40" y2="16" stroke="#1f2926" strokeWidth="1.3" opacity=".4"/><line x1="40" y1="16" x2="60" y2="28" stroke="#1f2926" strokeWidth="1.3" opacity=".4"/><line x1="40" y1="16" x2="42" y2="38" stroke="#1f2926" strokeWidth="1.3" opacity=".4"/><circle cx="20" cy="30" r="4.5" fill="#2c8e80" opacity=".75"/><circle cx="40" cy="16" r="5.5" fill="#f05a3a" opacity=".75"/><circle cx="60" cy="28" r="4" fill="#577eab" opacity=".75"/><circle cx="42" cy="38" r="3.5" fill="#e8b654" opacity=".85"/></svg>;
    case 'city':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><path d="M6 48V24h12v24Zm15 0V14h14v34Zm17 0V20h11v28Zm14 0V10h13v38Zm16 0V26h9v22Z" fill="#263845" opacity=".42"/><rect x="25" y="19" width="3" height="4" fill="#f4d99b"/><rect x="56" y="15" width="3" height="4" fill="#f4d99b"/><rect x="60" y="23" width="3" height="4" fill="#f4d99b"/><rect x="42" y="25" width="3" height="4" fill="#f4d99b"/></svg>;
    case 'sports':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><rect x="6" y="6" width="68" height="36" rx="4" fill="none" stroke="#1f2926" strokeWidth="1.3" opacity=".32"/><line x1="40" y1="6" x2="40" y2="42" stroke="#1f2926" strokeWidth="1.3" opacity=".32"/><circle cx="40" cy="24" r="9" fill="none" stroke="#1f2926" strokeWidth="1.3" opacity=".32"/><circle cx="58" cy="16" r="5" fill="#f05a3a" opacity=".75"/></svg>;
    case 'doodle':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><path d="M10 30c8-18 20-18 24 0s16 14 24-4 10-8 14-2" fill="none" stroke="#1f2926" strokeWidth="1.5" strokeLinecap="round" opacity=".38"/><circle cx="24" cy="14" r="3" fill="#f05a3a" opacity=".75"/><circle cx="62" cy="34" r="3.5" fill="#2c8e80" opacity=".65"/><path d="M46 11v7m-3.5-3.5h7" stroke="#f05a3a" strokeWidth="1.6" strokeLinecap="round"/></svg>;
    case 'citrus':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><circle cx="24" cy="28" r="15" fill="#f08b3a" opacity=".42"/><circle cx="24" cy="28" r="10" fill="none" stroke="#fff8ec" strokeWidth="1.5" opacity=".75"/><path d="M24 18v20M14 28h20" stroke="#fff8ec" strokeWidth="1.2" opacity=".75"/><circle cx="58" cy="18" r="10" fill="#5b9952" opacity=".4"/></svg>;
    case 'rainbow':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><path d="M12 42a28 28 0 0 1 56 0" fill="none" stroke="#f05a3a" strokeWidth="4" opacity=".6"/><path d="M19 42a21 21 0 0 1 42 0" fill="none" stroke="#e8b654" strokeWidth="4" opacity=".7"/><path d="M26 42a14 14 0 0 1 28 0" fill="none" stroke="#2c8e80" strokeWidth="4" opacity=".6"/></svg>;
    case 'crystal':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><polygon points="28,8 42,24 28,40 14,24" fill="#6d71a8" opacity=".42"/><polygon points="28,8 42,24 28,24" fill="#fffdf8" opacity=".38"/><polygon points="56,12 67,26 56,40 45,26" fill="#4f548c" opacity=".36"/></svg>;
    case 'desert':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><circle cx="58" cy="14" r="7" fill="#f05a3a" opacity=".7"/><path d="M0 34Q22 18 46 32T80 28v20H0Z" fill="#c2854c" opacity=".45"/><path d="M0 40Q28 30 56 40T80 38v10H0Z" fill="#996133" opacity=".32"/></svg>;
    case 'lava':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><ellipse cx="26" cy="28" rx="14" ry="11" fill="#f05a3a" opacity=".52"/><ellipse cx="52" cy="18" rx="11" ry="9" fill="#b8423a" opacity=".4"/><circle cx="58" cy="36" r="5" fill="#f4d99b" opacity=".75"/></svg>;
    case 'clouds':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><path d="M16 32h30a7 7 0 0 0 0-14 9 9 0 0 0-17-2 7 7 0 0 0-13 5 6 6 0 0 0 0 11Z" fill="#fffdf8" opacity=".82"/><path d="M48 39h20a5 5 0 0 0 0-10 6 6 0 0 0-11-1 5 5 0 0 0-9 11Z" fill="#fffdf8" opacity=".62"/></svg>;
    case 'music':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><circle cx="24" cy="24" r="13" fill="#2c2a28" opacity=".28"/><circle cx="24" cy="24" r="4" fill="#f05a3a" opacity=".8"/><rect x="46" y="18" width="4" height="14" rx="2" fill="#2c8e80" opacity=".65"/><rect x="53" y="12" width="4" height="24" rx="2" fill="#f05a3a" opacity=".7"/><rect x="60" y="16" width="4" height="17" rx="2" fill="#1f2926" opacity=".4"/><rect x="67" y="21" width="4" height="10" rx="2" fill="#2c8e80" opacity=".55"/></svg>;
    case 'ocean':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><circle cx="22" cy="18" r="5" fill="none" stroke="#fffdf8" strokeWidth="1.5" opacity=".72"/><circle cx="32" cy="30" r="3" fill="none" stroke="#fffdf8" strokeWidth="1.4" opacity=".65"/><circle cx="58" cy="14" r="6" fill="none" stroke="#fffdf8" strokeWidth="1.5" opacity=".6"/><path d="M0 36q20-8 40 0t40 0v12H0Z" fill="#245d75" opacity=".32"/></svg>;
    case 'blueprint':
      return <svg viewBox="0 0 80 48" aria-hidden="true"><path d="M0 12h80M0 24h80M0 36h80M16 0v48M32 0v48M48 0v48M64 0v48" stroke="#1f465e" strokeWidth=".8" opacity=".26"/><circle cx="40" cy="24" r="11" fill="none" stroke="#1f465e" strokeWidth="1.4" opacity=".55"/><rect x="18" y="14" width="12" height="10" fill="none" stroke="#f05a3a" strokeWidth="1.2" opacity=".7"/></svg>;
    case 'orbit':
    default:
      return <svg viewBox="0 0 80 48" aria-hidden="true"><ellipse cx="40" cy="24" rx="24" ry="12" transform="rotate(-18 40 24)" fill="none" stroke="#1f2926" strokeWidth="1.2" opacity=".38"/><ellipse cx="40" cy="24" rx="16" ry="8" transform="rotate(24 40 24)" fill="none" stroke="#1f2926" strokeWidth="1" strokeDasharray="3 2" opacity=".35"/><circle cx="40" cy="24" r="5.5" fill="#f05a3a" opacity=".82"/><circle cx="20" cy="31" r="3" fill="#2c8e80" opacity=".85"/><circle cx="57" cy="15" r="2.2" fill="#e8b654"/></svg>;
  }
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
      <ThemeMotifSvg id={meta.id} />
    </span>
  );
}
