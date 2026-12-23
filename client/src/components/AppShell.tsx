import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useAuth } from '../state/auth';
import { initPreferences, usePreferences } from '../state/preferences';
import { AudioControl } from './AudioControl';
import { BrandMark, Icon } from './Icon';
import { Avatar } from './Media';
import { Button, Container } from './UI';
import { useI18n } from '../i18n/useI18n';

export function AppShell() {
  const { user, signOut } = useAuth();
  const { t } = useI18n();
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
    <a className="skip-link" href="#main">{t('nav.skip')}</a>
    <header className="topbar">
      <Link className="brand" to="/" aria-label={t('nav.home')}><BrandMark/><span>{t('quizblast')}<span className="brand-period">.</span></span></Link>
      <nav id="main-navigation" ref={navRef} className={`main-nav ${menuOpen ? 'nav-open' : ''}`} aria-label={t('Main navigation')}>
        <NavLink to="/discover">{t('nav.discover')}</NavLink>
        <NavLink to="/games">{t('Games')}</NavLink>
        <NavLink to="/join" className="join-nav-link">{t('nav.join')}</NavLink>
        <NavLink to="/create">{t('nav.create')}</NavLink>
        {user && <NavLink to="/me">{t('nav.myQuizzes')}</NavLink>}
        {user && <NavLink to="/teacher">{t('nav.teacher')}</NavLink>}
        {user && <NavLink to="/devices"><Icon name="monitor" size={16}/>{t('Devices')}</NavLink>}
        {user && <NavLink to="/notifications"><Icon name="bell" size={16}/>{t('Notifications')}</NavLink>}
        <NavLink to="/settings">{t('nav.settings')}</NavLink>
        {user && <NavLink to="/account" className="mobile-only-nav">{t('nav.editAccount')}</NavLink>}
      </nav>
      <div className="topbar-actions">
        <AudioControl/>
        <button type="button" className="icon-button theme-toggle" onClick={toggleTheme} aria-label={dark ? t('theme.toLight') : t('theme.toDark')}><Icon name={dark ? 'sun' : 'moon'} size={19}/></button>
        {user ? <>
          <Link className="account-chip" to="/account" aria-label={t('nav.accountFor', { name: user.displayName })}><Avatar name={user.displayName} src={user.avatarUrl} className="account-avatar"/><span className="account-name">{user.displayName}</span></Link>
          <button type="button" className="icon-button signout" onClick={() => void signOut()} aria-label={t('nav.signOut')}><Icon name="logout" size={18}/></button>
        </> : <Link className="login-link" to="/login">{t('nav.login')} <Icon name="arrow" size={17}/></Link>}
        <button ref={menuButtonRef} type="button" className="mobile-menu icon-button" onClick={() => setMenuOpen((value) => !value)} aria-label={menuOpen ? t('nav.closeMenu') : t('nav.openMenu')} aria-controls="main-navigation" aria-expanded={menuOpen}><Icon name={menuOpen ? 'close' : 'menu'}/></button>
      </div>
    </header>
    <main id="main" className="main-content" tabIndex={-1}><Container narrow={['/settings', '/account', '/login', '/register'].includes(location.pathname)}><Outlet/></Container></main>
    <footer className="site-footer">
      <Link className="footer-brand" to="/" aria-label={t('nav.home')}><BrandMark size={25}/> {t('QuizBlast')}</Link>
      <span>{t('footer.tagline')}</span>
      <nav className="footer-links" aria-label={t('Footer navigation')}>
        <Link to="/discover">{t('footer.browse')}</Link><Link to="/join">{t('nav.join')}</Link><Link to="/terms">{t('footer.terms')}</Link><Link to="/privacy">{t('footer.privacy')}</Link><Link to="/cookies">{t('footer.cookies')}</Link><Link to="/community-guidelines">{t('footer.guidelines')}</Link><Link to="/settings">{t('nav.settings')}</Link>{user && <Link to="/account">{t('footer.account')}</Link>}
      </nav>
      <a className="footer-vebox" href="https://vebox.uz" target="_blank" rel="noopener noreferrer" aria-label={t('footer.byVebox')}>{t('By Vebox')} <Icon name="external" size={14}/></a>
      <small>© {new Date().getFullYear()} {t('QuizBlast')}</small>
    </footer>
    {needRefresh && <div className="update-toast" role="status"><span>{t('footer.updateReady')}</span><Button onClick={() => void updateServiceWorker(true)}>{t('footer.refresh')}</Button></div>}
  </div>;
}

export function MinimalLayout() {
  const location = useLocation();
  const solo = /^\/games\/[^/]+\/?$/.test(location.pathname);
  useEffect(() => { initPreferences(); }, []);
  return <main id="main" tabIndex={-1} className={`game-shell${solo ? ' game-shell-solo' : ''}`}><AudioControl/><Outlet/></main>;
}
