import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import useSWR, { useSWRConfig } from 'swr';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../state/auth';
import { loadSeedQuizzes } from '../data/seedLibrary';
import { getQuizArtwork, isDemoQuiz } from '../data/demoArtwork';
import { setDemoQuizLiked, useDemoEngagement } from '../lib/demoEngagement';
import { Icon } from '../components/Icon';
import { Avatar, ProgressiveImage } from '../components/Media';
import { Button, PageTitle, formatCount } from '../components/UI';
import { QUIZ_LANGUAGES } from '../i18n/locales';
import type { Quiz } from '../types';
import { useI18n } from '../i18n/useI18n';

export default function QuizPage() {
  const { t } = useI18n();
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { mutate: mutateCache } = useSWRConfig();
  const [notice, setNotice] = useState('');
  const { data: loadedQuiz, mutate } = useSWR<Quiz>(`/quizzes/${id}`, async () => {
    const local = isDemoQuiz(id) ? (await loadSeedQuizzes()).find((item) => item.id === id) : undefined;
    if (local) {
      try {
        const results = await api.quizzes(`?search=${encodeURIComponent(local.title)}&limit=5`);
        const match = results.items.find((item) => item.title === local.title && item.owner.verified);
        if (match) {
          const live = await api.quiz(match.id);
          await mutateCache(`/quizzes/${live.id}`, live, { revalidate: false });
          navigate(`/quiz/${encodeURIComponent(live.id)}`, { replace: true });
          // Stay pending so the offline copy never flashes while the router
          // swaps to the live quiz URL (the next key resolves from cache).
          return new Promise<Quiz>(() => undefined);
        }
      } catch {
        // Fall back to the cached copy when the server is unreachable.
      }
      return local;
    }
    try { return await api.quiz(id); }
    catch { throw new Error('This quiz could not be loaded.'); }
  });
  const quiz = useDemoEngagement(loadedQuiz);
  const introQuestions = useMemo(() => quiz?.questions.slice(0, 3) ?? [], [quiz]);
  if (!quiz) return <div className="page-loading"><span className="loading-mark"/><p>{t('Finding that quiz…')}</p></div>;
  const isOfflineCopy = isDemoQuiz(quiz.id);
  const customCover = quiz.coverImageUrl || quiz.coverThumbUrl;
  const artwork = customCover ? undefined : getQuizArtwork(quiz.id, quiz.category, quiz.title);
  const hasMedia = Boolean(customCover || artwork);
  const like = async () => {
    if (!user) { navigate('/login', { state: { from: `/quiz/${quiz.id}` } }); return; }
    const previous = quiz;
    if (isOfflineCopy) {
      const liked = !previous.liked;
      const likeCount = setDemoQuizLiked(quiz.id, liked) ?? 0;
      await mutate({ ...previous, liked, likeCount }, { revalidate: false });
      return;
    }
    await mutate({ ...quiz, liked: !quiz.liked, likeCount: Math.max(0, quiz.likeCount + (quiz.liked ? -1 : 1)) }, { revalidate: false });
    try { const result = await api.likeQuiz(quiz.id, !previous.liked); await mutate({ ...quiz, liked: result.liked, likeCount: result.likeCount }, { revalidate: false }); }
    catch (error) { await mutate(previous, { revalidate: false }); setNotice(error instanceof ApiError ? error.message : t('Could not save your like. Please try again.')); }
  };
  const host = () => navigate(`/host/new?quizId=${encodeURIComponent(quiz.id)}`);
  const solo = () => navigate(`/solo/${encodeURIComponent(quiz.id)}`);
  const classroom = () => navigate(`/classroom/${encodeURIComponent(quiz.id)}`);
  const homework = () => navigate(`/challenge/${encodeURIComponent(quiz.id)}`);
  const languageLabel = QUIZ_LANGUAGES.find((item) => item.id === (quiz.language ?? 'en'))?.label ?? 'English';
  return <article className="quiz-detail-page">
    <Link className="back-link" to="/discover"><Icon name="back" size={17}/> {t('All quizzes')}</Link>
    <div className={`quiz-detail-hero theme-${quiz.background ?? 'orbit'}`}><div className={`detail-art ${hasMedia ? 'has-artwork' : ''}`} style={artwork ? { backgroundImage: `url("${artwork}")` } : undefined}>{customCover && <ProgressiveImage src={customCover} thumbSrc={quiz.coverThumbUrl} alt="" fit="cover" className="quiz-art-cover" priority/>}<span className="art-orbit"/><span className="art-spark">✳</span><span className="detail-big-number">{String(quiz.questions.length).padStart(2, '0')}</span></div><div className="detail-headline"><div className="quiz-card-meta"><span>{quiz.category}</span><span className={`difficulty difficulty-${quiz.difficulty}`}>{quiz.difficulty} {t('level')}</span><span className="lang-chip" title={t('Quiz language')}>{languageLabel}</span></div><h1>{quiz.title}</h1><p>{quiz.description}</p><div className="detail-owner"><Avatar name={quiz.owner.name} src={quiz.owner.avatarUrl} className="owner-avatar"/><span>{t('By')} <strong>{quiz.owner.name}</strong>{quiz.owner.verified && <span className="verified-mark" title={t('Verified publisher')}> ✓</span>}</span></div></div></div>
    <div className="detail-actions"><Button disabled={isOfflineCopy} title={isOfflineCopy ? t('Live hosting is available once you are connected to the server.') : undefined} onClick={host}><Icon name="users"/> {t('Host a live game')}</Button><Button variant="secondary" onClick={classroom}><Icon name="users"/> {t('Classroom teams')}</Button><Button variant="secondary" onClick={homework}><Icon name="book"/> {t('Assign as homework')}</Button><Button variant="secondary" onClick={solo}><Icon name="play"/> {t('Practice solo')}</Button><button className={`like-action ${quiz.liked ? 'is-liked' : ''}`} onClick={() => void like()} aria-pressed={!!quiz.liked}><Icon name="heart"/>{formatCount(quiz.likeCount)} <span>{quiz.liked ? t('Liked') : t('Like round')}</span></button><div className="quiz-stats"><span><Icon name="play"/>{formatCount(quiz.playCount)} {t('plays')}</span><span><Icon name="clock"/>{Math.max(2, Math.round(quiz.questions.length * 0.4))} {t('min')}</span></div></div>
    <p className="classroom-mode-note" role="note"><Icon name="users" size={16}/> {t('Classroom mode is controlled from the teacher’s computer: two teams take turns on one screen. No student devices, PINs, or join flow.')}</p>
    <p className="homework-mode-note" role="note"><Icon name="book" size={16}/> {t('Homework mode is a self-paced round with no timer. Share the quiz link; students answer on their own time and see explanations as they go.')} <Link to={`/challenge/${encodeURIComponent(quiz.id)}`}>{t('Open in homework mode')}</Link></p>
    {isOfflineCopy && <p className="offline-availability-note" role="note"><Icon name="info" size={16}/> {t('You are currently viewing a cached copy of this quiz offline. Solo practice and classroom teams are ready; live hosting requires a connection.')}</p>}
    {notice && <p className="inline-error" role="alert">{notice}</p>}
    <div className="detail-columns"><section><p className="eyebrow">{t('A LOOK INSIDE')}</p><h2>{t('Question preview')}</h2><div className="question-preview-list">{introQuestions.map((question, index) => <div className="question-preview" key={question.id}><span className="question-number">{String(index + 1).padStart(2, '0')}</span><div><strong>{question.prompt}</strong><span>{question.type.replaceAll('_', ' ')} · {question.timerSeconds}{t('s')}{question.imageUrl ? t(' · image') : ''}</span></div>{question.imageUrl && <ProgressiveImage src={question.imageThumbUrl || question.imageUrl} alt="" fit="cover" className="question-preview-thumb"/>}<Icon name="chevron" size={18}/></div>)}</div><p className="detail-note"><Icon name="lock" size={16}/> {t('Answers stay hidden until each live question closes.')}</p></section>
      <aside className="detail-aside"><div className="aside-slice"><Icon name="spark"/><div><strong>{t('Make it yours')}</strong><span>{t('Duplicate this round and remix every question.')}</span></div></div><button className="aside-link" onClick={async () => { if (!user) { navigate('/login'); return; } try { const copy = await api.duplicateQuiz(quiz.id); navigate(`/edit/${copy.id}`); } catch { setNotice(t('Could not duplicate this quiz right now.')); } }}>{t('Create a remix')} <Icon name="arrow" size={17}/></button><div className="aside-owner"><Avatar name={quiz.owner.name} src={quiz.owner.avatarUrl} className="owner-avatar"/><p>{t('Curated by')}<br/><strong>{quiz.owner.name}</strong></p></div></aside>
    </div>
    <div className="quiz-detail-bottom"><PageTitle eyebrow="YOUR NEXT MOVE" title={t('Take it to the room.')} description={t('Host a live room, run alternating teams from the teacher’s computer, or practice solo at your own pace.')} action={<Button disabled={isOfflineCopy} title={isOfflineCopy ? t('Live hosting is available once you are connected to the server.') : undefined} onClick={host}>{t('Start a live round')} <Icon name="arrow"/></Button>}/></div>
  </article>;
}
