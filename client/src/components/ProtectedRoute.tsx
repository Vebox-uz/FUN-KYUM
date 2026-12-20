import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../state/auth';
import { useI18n } from '../i18n/useI18n';

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <div className="page-loading"><span className="loading-mark"/><p>{t('Checking your session…')}</p></div>;
  if (!user) return <Navigate to="/login" state={{ from: location }} replace/>;
  return children;
}
