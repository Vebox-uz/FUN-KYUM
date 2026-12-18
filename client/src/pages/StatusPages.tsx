import { lazy, Suspense } from 'react';
import { Link, useRouteError } from 'react-router-dom';
import { BrandMark, Icon } from '../components/Icon';
import { Button } from '../components/UI';
import { useI18n } from '../i18n/useI18n';

const LiveLoader = lazy(() => import('../components/LiveLoader').then((module) => ({ default: module.LiveLoader })));

export function PageLoader({ label }: { label?: string }) {
  return <div className="page-loading"><Suspense fallback={<span className="loading-mark" />}><LiveLoader variant="grid" size={52} label={label} /></Suspense><p>{label ?? 'Loading…'}</p></div>;
}

export function PageLoading() { const { t } = useI18n(); return <PageLoader label={t('common.loading')} />; }

export function ErrorPage({ notFound = false }: { notFound?: boolean }) {
  const error = useRouteError() as { statusText?: string; message?: string } | undefined;
  const { t } = useI18n();
  const missing = notFound || ('statusText' in (error ?? {}) && error?.statusText === 'Not Found');
  return <section className="error-page"><Link to="/" aria-label={t('nav.home')}><BrandMark size={42}/></Link><span className="eyebrow">{missing ? t('errors.notFoundEyebrow') : t('errors.connectionLost')}</span><h1>{missing ? t('errors.notFoundTitle') : t('errors.title')}</h1><p>{missing ? t('errors.notFoundBody') : error?.message ?? t('errors.body')}</p><Link to="/"><Button><Icon name="back"/> {t('errors.home')}</Button></Link></section>;
}
