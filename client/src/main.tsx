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
const LegalPage = lazy(() => import('./pages/LegalPage').then((module) => ({ default: module.LegalPage })));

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
    { path: 'quiz/:id', element: routed(<QuizPage/>) },
    { path: 'solo/:id', element: routed(<SoloPage/>) },
    { path: 'create', element: routed(<RequireAuth><EditorPage/></RequireAuth>) },
    { path: 'edit/:id', element: routed(<RequireAuth><EditorPage/></RequireAuth>) },
    { path: 'me', element: routed(<RequireAuth><DashboardPage/></RequireAuth>) },
    { path: 'settings', element: routed(<SettingsPage/>) },
    { path: 'account', element: routed(<RequireAuth><AccountPage/></RequireAuth>) },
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
    { path: 'classroom/:id', element: routed(<ClassroomPage/>) },
    { path: 'play/:pin', element: routed(<PlayerPage/>) },
    { path: 'host/:roomId', element: routed(<HostPage/>) }
  ]}
]);

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><Root/></React.StrictMode>);
