import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useAuth } from '../state/auth';
import { initPreferences, usePreferences } from '../state/preferences';
import { AudioControl } from './AudioControl';
import { BrandMark, Icon } from './Icon';
import { Avatar } from './Media';
import { Button } from './UI';

export function AppShell() {
  const { user, signOut } = useAuth();
  const resolvedTheme = usePreferences((state) => state.resolvedTheme);
  const toggleTheme = usePreferences((state) => state.toggleTheme);
  const dark = resolvedTheme === 'dark';
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const previousPath = useRef(location.pathname);
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW: (_url, registration) => {
      if (registration) window.setInterval(() => void registration.update(), 60 * 60 * 1000);
    }
  });

  useEffect(() => { initPreferences(); }, []);

  useEffect(() => {
    if (previousPath.current === location.pathname) return;
    previousPath.current = location.pathname;
    if (menuOpen) {
      setMenuOpen(false);
      window.requestAnimationFrame(() => document.getElementById('main')?.focus({ preventScroll: true }));
    }
  }, [location.pathname, menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    navRef.current?.querySelector<HTMLAnchorElement>('a')?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuOpen(false);
        menuButtonRef.current?.focus({ preventScroll: true });
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !navRef.current?.contains(event.target) && !menuButtonRef.current?.contains(event.target)) setMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [menuOpen]);

  return <div className="app-shell">
    <a className="skip-link" href="#main">Skip to content</a>
    <header className="topbar">
      <Link className="brand" to="/" aria-label="QuizBlast home"><BrandMark/><span>quizblast<span className="brand-period">.</span></span></Link>
      <nav id="main-navigation" ref={navRef} className={`main-nav ${menuOpen ? 'nav-open' : ''}`} aria-label="Main navigation">
        <NavLink to="/discover">Discover</NavLink>
        <NavLink to="/create">Create</NavLink>
        {user && <NavLink to="/me">My quizzes</NavLink>}
        <NavLink to="/settings">Settings</NavLink>
        {user && <NavLink to="/account" className="mobile-only-nav">Edit account</NavLink>}
      </nav>
      <div className="topbar-actions">
        <AudioControl/>
        <button type="button" className="icon-button theme-toggle" onClick={toggleTheme} aria-label={`Switch to ${dark ? 'light' : 'dark'} theme`}><Icon name={dark ? 'sun' : 'moon'} size={19}/></button>
        {user ? <>
          <Link className="account-chip" to="/account" aria-label={`Account settings for ${user.displayName}`}><Avatar name={user.displayName} src={user.avatarUrl} className="account-avatar"/><span className="account-name">{user.displayName}</span></Link>
          <button type="button" className="icon-button signout" onClick={() => void signOut()} aria-label="Sign out"><Icon name="logout" size={18}/></button>
        </> : <Link className="login-link" to="/login">Log in <Icon name="arrow" size={17}/></Link>}
        <button ref={menuButtonRef} type="button" className="mobile-menu icon-button" onClick={() => setMenuOpen((value) => !value)} aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-controls="main-navigation" aria-expanded={menuOpen}><Icon name={menuOpen ? 'close' : 'menu'}/></button>
      </div>
    </header>
    <main id="main" className="main-content" tabIndex={-1}><Outlet/></main>
    <footer className="site-footer">
      <Link className="footer-brand" to="/"><BrandMark size={25}/> QuizBlast</Link>
      <span>Make the room think.</span>
      <nav className="footer-links" aria-label="Footer navigation">
        <Link to="/discover">Browse quizzes</Link><Link to="/terms">Terms</Link><Link to="/privacy">Privacy</Link><Link to="/cookies">Cookies</Link><Link to="/community-guidelines">Community guidelines</Link><Link to="/settings">Settings</Link>{user && <Link to="/account">Account</Link>}
      </nav>
      <a className="footer-vebox" href="https://vebox.uz" target="_blank" rel="noopener noreferrer" aria-label="By Vebox — opens in a new tab">By Vebox <Icon name="external" size={14}/></a>
      <small>© {new Date().getFullYear()} QuizBlast</small>
    </footer>
    {needRefresh && <div className="update-toast" role="status"><span>A better QuizBlast is ready.</span><Button onClick={() => void updateServiceWorker(true)}>Refresh</Button></div>}
  </div>;
}

export function MinimalLayout() {
  useEffect(() => { initPreferences(); }, []);
  return <main className="game-shell"><AudioControl/><Outlet/></main>;
}
