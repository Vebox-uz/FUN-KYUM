import { Link, useRouteError } from 'react-router-dom';
import { BrandMark, Icon } from '../components/Icon';
import { Button } from '../components/UI';

export function PageLoading() { return <div className="page-loading"><span className="loading-mark"/><p>Loading the next round…</p></div>; }

export function ErrorPage({ notFound = false }: { notFound?: boolean }) {
  const error = useRouteError() as { statusText?: string; message?: string } | undefined;
  const missing = notFound || ('statusText' in (error ?? {}) && error?.statusText === 'Not Found');
  return <section className="error-page"><Link to="/" aria-label="QuizBlast home"><BrandMark size={42}/></Link><span className="eyebrow">{missing ? '404 · WRONG TURN' : 'OOPS · CONNECTION LOST'}</span><h1>{missing ? 'That page isn’t in this round.' : 'Something got in the way.'}</h1><p>{missing ? 'The link may be old, or the page may have moved.' : error?.message ?? 'Try again in a moment, or head back to the lobby.'}</p><Link to="/"><Button><Icon name="back"/> Back to home</Button></Link></section>;
}
