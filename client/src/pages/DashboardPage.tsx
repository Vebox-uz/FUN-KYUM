import { useState } from 'react';
import useSWR from 'swr';
import { Link } from 'react-router-dom';
import { useAuth } from '../state/auth';
import { api } from '../lib/api';
import type { ApiList, Quiz } from '../types';
import { Icon } from '../components/Icon';
import { Avatar } from '../components/Media';
import { Button, EmptyState, PageTitle, QuizCard, SkeletonCard } from '../components/UI';
import { useI18n } from '../i18n/useI18n';

export default function DashboardPage() {
  const { t } = useI18n();
  const user = useAuth((state) => state.user);
  const [tab, setTab] = useState<'created' | 'liked'>('created');
  const key = user ? (tab === 'created' ? '/me/quizzes' : '/me/likes') : null;
  const { data, isLoading } = useSWR<ApiList<Quiz>>(key, tab === 'created' ? api.myQuizzes : api.myLikes, {
    fallbackData: { items: [], nextCursor: null },
    shouldRetryOnError: (err: { status?: number }) => err?.status !== 401
  });
  const quizzes = data?.items ?? [];
  return <section className="dashboard-page"><PageTitle eyebrow="YOUR CORNER" title={`Hi, ${user?.displayName.split(' ')[0] ?? 'there'}.`} description={t('A quick view of everything you’ve made and saved.')} action={<div className="editor-title-actions"><Link to="/account"><Button variant="secondary"><Icon name="user" size={16}/> {t('Edit account')}</Button></Link><Link to="/create"><Button><Icon name="plus"/> {t('Create a quiz')}</Button></Link></div>}/>
    <div className="dashboard-welcome"><Avatar name={user?.displayName ?? 'Q'} src={user?.avatarUrl} className="dashboard-avatar"/><div><strong>{t('Your next idea starts here.')}</strong><span>{t('Draft a round, make a remix, or jump back into the library.')}</span></div><Link to="/discover">{t('Explore')} <Icon name="arrow" size={16}/></Link></div>
    <div className="dashboard-tabs" role="tablist"><button role="tab" aria-selected={tab === 'created'} onClick={() => setTab('created')}>{t('Created')} <span>{tab === 'created' ? quizzes.length : '0'}</span></button><button role="tab" aria-selected={tab === 'liked'} onClick={() => setTab('liked')}>{t('Liked')} <span>{tab === 'liked' ? quizzes.length : '0'}</span></button><button role="tab" disabled>{t('History')} <span>{t('Soon')}</span></button></div>
    {isLoading ? <div className="quiz-grid">{[0, 1, 2].map((x) => <SkeletonCard key={x}/>)}</div> : quizzes.length ? <div className="quiz-grid">{quizzes.map((quiz) => <div className="dashboard-quiz" key={quiz.id}><QuizCard quiz={quiz}/>{tab === 'created' && <Link className="edit-quiz-link" to={`/edit/${quiz.id}`}><Icon name="edit" size={15}/> {t('Edit quiz')}</Link>}</div>)}</div> : <EmptyState title={tab === 'created' ? t('Your first quiz is a blank canvas.') : t('Your liked rounds will show up here.')} action={tab === 'created' ? <Link to="/create"><Button>{t('Make your first quiz')} <Icon name="arrow"/></Button></Link> : <Link to="/discover"><Button variant="secondary">{t('Browse quizzes')}</Button></Link>}>{tab === 'created' ? t('Add a question that makes someone say “I knew that!”') : t('Tap the heart on any quiz you want to save for later.')}</EmptyState>}
    <aside className="dashboard-footnote"><Icon name="info" size={17}/> {t('Your quiz drafts are private until you choose to publish them.')}</aside>
  </section>;
}
