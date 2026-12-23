import React from 'react';
import ReactDOM from 'react-dom/client';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';
import { useEffect, Suspense, lazy } from 'react';
import { AppShell, MinimalLayout } from './components/AppShell';
import { RequireAuth } from './components/ProtectedRoute';
import { useAuth } from './state/auth';
import { initPreferences } from './state/preferences';
import { ErrorPage, PageLoading } from './pages/StatusPages';
import './styles.css';

initPreferences();

const ASSET_RELOAD_KEY = 'quizblast:asset-reload-at';
function reloadOnceOnStaleAsset(clearPrecache = false) {
  try {
    const now = Date.now();
    const prev = Number(sessionStorage.getItem(ASSET_RELOAD_KEY) || '0');
    if (Number.isFinite(prev) && now - prev < 30_000) return;
    sessionStorage.setItem(ASSET_RELOAD_KEY, String(now));
  } catch {
    return;
  }
  const tasks: Promise<unknown>[] = [];
  if (clearPrecache && 'caches' in window) {
    tasks.push(
      caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('workbox-precache')).map((k) => caches.delete(k)))),
    );
  }
  if ('serviceWorker' in navigator) {
    tasks.push(
      navigator.serviceWorker.getRegistrations().then((regs) => Promise.all(regs.map((reg) => {
        if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        return reg.update();
      }))),
    );
  }
  if (tasks.length === 0) {
    window.location.reload();
    return;
  }
  const timeout = new Promise((resolve) => window.setTimeout(resolve, 1500));
  void Promise.race([Promise.allSettled(tasks), timeout]).finally(() => window.location.reload());
}

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    reloadOnceOnStaleAsset(true);
  });
  window.addEventListener('error', (event) => {
    const target = event.target;
    if (target instanceof HTMLLinkElement && target.rel === 'stylesheet' && target.href.includes('/assets/')) {
      reloadOnceOnStaleAsset(true);
    }
  }, true);
  window.addEventListener('load', () => {
    if (navigator.onLine === false) return;
    const links = document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href*="/assets/"]');
    if (links.length > 0 && Array.from(links).some((link) => !link.sheet)) {
      reloadOnceOnStaleAsset(true);
    }
  });
}

const LandingPage = lazy(() => import('./pages/LandingPage'));
const DiscoverPage = lazy(() => import('./pages/DiscoverPage'));
const QuizPage = lazy(() => import('./pages/QuizPage'));
const EditorPage = lazy(() => import('./pages/EditorPage'));
const AuthPage = lazy(() => import('./pages/AuthPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const AccountPage = lazy(() => import('./pages/AccountPage'));
const JoinPage = lazy(() => import('./pages/JoinPage'));
const PlayerPage = lazy(() => import('./pages/PlayerPage'));
const HostPage = lazy(() => import('./pages/HostPage'));
const SoloPage = lazy(() => import('./pages/SoloPage'));
const ClassroomPage = lazy(() => import('./pages/ClassroomPage'));
const TeacherPage = lazy(() => import('./pages/TeacherPage'));
const DevicesPage = lazy(() => import('./pages/SecurityPages').then((module) => ({ default: module.DevicesPage })));
const NotificationsPage = lazy(() => import('./pages/SecurityPages').then((module) => ({ default: module.NotificationsPage })));
const ClassworkPage = lazy(() => import('./pages/ClassworkPage'));
const LegalPage = lazy(() => import('./pages/LegalPage').then((module) => ({ default: module.LegalPage })));
const GamesPage = lazy(() => import('./pages/GamesPage'));
const ArcadeSoloPage = lazy(() => import('./pages/ArcadeSoloPage'));
const ArcadeLivePage = lazy(() => import('./pages/ArcadeLivePage'));

function RouteLoading() { return <PageLoading/>; }
function Root() {
  const bootstrap = useAuth((state) => state.bootstrap);
  useEffect(() => { void bootstrap(); }, [bootstrap]);
  return <RouterProvider router={router}/>;
}
const routed = (element: React.ReactNode) => <Suspense fallback={<RouteLoading/>}>{element}</Suspense>;
const router = createBrowserRouter([
  { element: <AppShell/>, errorElement: <ErrorPage/>, children: [
    { index: true, element: routed(<LandingPage/>) },
    { path: 'discover', element: routed(<DiscoverPage/>) },
    { path: 'games', element: routed(<GamesPage/>) },
    { path: 'quiz/:id', element: routed(<QuizPage/>) },
    { path: 'solo/:id', element: routed(<SoloPage/>) },
    { path: 'challenge/:id', element: routed(<SoloPage/>) },
    { path: 'create', element: routed(<RequireAuth><EditorPage/></RequireAuth>) },
    { path: 'edit/:id', element: routed(<RequireAuth><EditorPage/></RequireAuth>) },
    { path: 'me', element: routed(<RequireAuth><DashboardPage/></RequireAuth>) },
    { path: 'settings', element: routed(<SettingsPage/>) },
    { path: 'account', element: routed(<RequireAuth><AccountPage/></RequireAuth>) },
    { path: 'devices', element: routed(<RequireAuth><DevicesPage/></RequireAuth>) },
    { path: 'notifications', element: routed(<RequireAuth><NotificationsPage/></RequireAuth>) },
    { path: 'teacher', element: routed(<RequireAuth><TeacherPage/></RequireAuth>) },
    { path: 'terms', element: routed(<LegalPage kind="terms"/>) },
    { path: 'privacy', element: routed(<LegalPage kind="privacy"/>) },
    { path: 'cookies', element: routed(<LegalPage kind="cookies"/>) },
    { path: 'community-guidelines', element: routed(<LegalPage kind="community-guidelines"/>) },
    { path: 'login', element: routed(<AuthPage mode="login"/>) },
    { path: 'register', element: routed(<AuthPage mode="register"/>) },
    { path: 'join', element: routed(<JoinPage/>) },
    { path: 'join/:pin', element: routed(<JoinPage/>) },
    { path: '404', element: routed(<ErrorPage notFound/>) },
    { path: '*', element: routed(<Navigate to="/404" replace/>) }
  ]},
  { element: <MinimalLayout/>, errorElement: <ErrorPage/>, children: [
    { path: 'games/:gameId', element: routed(<ArcadeSoloPage/>) },
    { path: 'games/:gameId/host/new', element: routed(<ArcadeLivePage mode="host"/>) },
    { path: 'games/:gameId/host/:roomId', element: routed(<ArcadeLivePage mode="host"/>) },
    { path: 'games/:gameId/play', element: routed(<ArcadeLivePage mode="player"/>) },
    { path: 'games/:gameId/play/:pin', element: routed(<ArcadeLivePage mode="player"/>) },
    { path: 'classroom/:id', element: routed(<ClassroomPage/>) },
    { path: 'play/:pin', element: routed(<PlayerPage/>) },
    { path: 'classwork/:token', element: routed(<ClassworkPage/>) },
    { path: 'host/:roomId', element: routed(<HostPage/>) }
  ]}
]);

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><Root/></React.StrictMode>);

if (typeof window !== 'undefined') {
  void import('./lib/loading').then(({ scheduleIdle, warmSeedLibrary }) => {
    scheduleIdle(() => { void warmSeedLibrary(); }, 1200);
  });
}
