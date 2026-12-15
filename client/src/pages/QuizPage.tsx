import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import useSWR from 'swr';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../state/auth';
import { seedQuizzes } from '../data/seed';
import { getQuizArtwork, isDemoQuiz } from '../data/demoArtwork';
import { setDemoQuizLiked, useDemoEngagement } from '../lib/demoEngagement';
import { Icon } from '../components/Icon';
import { Button, PageTitle, formatCount } from '../components/UI';
import type { Quiz } from '../types';

export default function QuizPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [notice, setNotice] = useState('');
  const { data: loadedQuiz, mutate } = useSWR<Quiz>(`/quizzes/${id}`, async () => {
    try { return await api.quiz(id); }
    catch { const local = seedQuizzes.find((item) => item.id === id); if (local) return local; throw new Error('This quiz could not be loaded.'); }
  });
  const quiz = useDemoEngagement(loadedQuiz);
  const introQuestions = useMemo(() => quiz?.questions.slice(0, 3) ?? [], [quiz]);
  if (!quiz) return <div className="page-loading"><span className="loading-mark"/><p>Finding that quiz…</p></div>;
  const demo = isDemoQuiz(quiz.id);
  const artwork = getQuizArtwork(quiz.id, quiz.category);
  const like = async () => {
    if (!user) { navigate('/login', { state: { from: `/quiz/${id}` } }); return; }
    const previous = quiz;
    if (demo) {
      const liked = !previous.liked;
      const likeCount = setDemoQuizLiked(id, liked) ?? 0;
      await mutate({ ...previous, liked, likeCount }, { revalidate: false });
      return;
    }
    await mutate({ ...quiz, liked: !quiz.liked, likeCount: Math.max(0, quiz.likeCount + (quiz.liked ? -1 : 1)) }, { revalidate: false });
    try { const result = await api.likeQuiz(id, !previous.liked); await mutate({ ...quiz, liked: result.liked, likeCount: result.likeCount }, { revalidate: false }); }
    catch (error) { await mutate(previous, { revalidate: false }); setNotice(error instanceof ApiError ? error.message : 'Could not save your like. Please try again.'); }
  };
  const host = () => navigate(`/host/new?quizId=${encodeURIComponent(quiz.id)}`);
  const solo = () => navigate(`/solo/${encodeURIComponent(quiz.id)}`);
  const classroom = () => navigate(`/classroom/${encodeURIComponent(quiz.id)}`);
  return <article className="quiz-detail-page">
    <Link className="back-link" to="/discover"><Icon name="back" size={17}/> All quizzes</Link>
    <div className={`quiz-detail-hero theme-${quiz.background ?? 'orbit'}`}><div className={`detail-art ${artwork ? 'has-artwork' : ''}`} style={artwork ? { backgroundImage: `url("${artwork}")` } : undefined}><span className="art-orbit"/><span className="art-spark">✳</span><span className="detail-big-number">{String(quiz.questions.length).padStart(2, '0')}</span></div><div className="detail-headline"><div className="quiz-card-meta"><span>{quiz.category}</span><span className={`difficulty difficulty-${quiz.difficulty}`}>{quiz.difficulty} level</span></div><h1>{quiz.title}</h1><p>{quiz.description}</p><div className="detail-owner"><span className="owner-avatar">Q</span><span>By <strong>{quiz.owner.name}</strong>{quiz.owner.verified && <span className="verified-mark" title="Verified publisher"> ✓</span>}</span></div></div></div>
    <div className="detail-actions"><Button disabled={demo} title={demo ? 'Live hosting is unavailable for offline starter quizzes.' : undefined} onClick={host}><Icon name="users"/> Host a live game</Button><Button variant="secondary" onClick={classroom}><Icon name="users"/> Classroom teams</Button><Button variant="secondary" onClick={solo}><Icon name="play"/> Practice solo</Button><button className={`like-action ${quiz.liked ? 'is-liked' : ''}`} onClick={() => void like()} aria-pressed={!!quiz.liked}><Icon name="heart"/>{formatCount(quiz.likeCount)} <span>{quiz.liked ? 'Liked' : 'Like round'}</span></button><div className="quiz-stats"><span><Icon name="play"/>{formatCount(quiz.playCount)} plays</span><span><Icon name="clock"/>{Math.max(2, Math.round(quiz.questions.length * 0.4))} min</span></div></div>
    <p className="classroom-mode-note" role="note"><Icon name="users" size={16}/> Classroom mode is controlled from the teacher’s computer: two teams take turns on one screen. No student devices, PINs, or join flow.</p>
    {demo && <p className="demo-availability-note" role="note"><Icon name="info" size={16}/> This starter quiz works offline for solo practice and teacher-led classroom teams. Demo likes and plays are stored on this device; live hosting needs a server-backed quiz.</p>}
    {notice && <p className="inline-error" role="alert">{notice}</p>}
    <div className="detail-columns"><section><p className="eyebrow">A LOOK INSIDE</p><h2>Question preview</h2><div className="question-preview-list">{introQuestions.map((question, index) => <div className="question-preview" key={question.id}><span className="question-number">{String(index + 1).padStart(2, '0')}</span><div><strong>{question.prompt}</strong><span>{question.type.replaceAll('_', ' ')} · {question.timerSeconds}s</span></div><Icon name="chevron" size={18}/></div>)}</div><p className="detail-note"><Icon name="lock" size={16}/> Answers stay hidden until each live question closes.</p></section>
      <aside className="detail-aside"><div className="aside-slice"><Icon name="spark"/><div><strong>Make it yours</strong><span>Duplicate this round and remix every question.</span></div></div><button className="aside-link" onClick={async () => { if (!user) { navigate('/login'); return; } try { const copy = await api.duplicateQuiz(id); navigate(`/edit/${copy.id}`); } catch { setNotice('Could not duplicate this quiz right now.'); } }}>Create a remix <Icon name="arrow" size={17}/></button><div className="aside-owner"><span className="owner-avatar">{quiz.owner.name.slice(0, 1)}</span><p>Curated by<br/><strong>{quiz.owner.name}</strong></p></div></aside>
    </div>
    <div className="quiz-detail-bottom"><PageTitle eyebrow="YOUR NEXT MOVE" title="Take it to the room." description="Host a live room, run alternating teams from the teacher’s computer, or practice solo at your own pace." action={<Button disabled={demo} title={demo ? 'Live hosting is unavailable for offline starter quizzes.' : undefined} onClick={host}>Start a live round <Icon name="arrow"/></Button>}/></div>
  </article>;
}
