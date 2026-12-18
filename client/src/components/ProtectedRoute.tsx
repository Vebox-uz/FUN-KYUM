import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../state/auth';

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <div className="page-loading"><span className="loading-mark"/><p>Checking your session…</p></div>;
  if (!user) return <Navigate to="/login" state={{ from: location }} replace/>;
  return children;
}
