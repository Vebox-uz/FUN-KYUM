import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { calculatePracticePoints, isCorrectAnswer, prepareRoundQuestions } from '../lib/gameRules';
import { audio } from '../lib/audio';
import useSWR from 'swr';
import { api } from '../lib/api';
import { loadSeedQuizzes } from '../data/seedLibrary';
import { getQuizArtwork, isDemoQuiz } from '../data/demoArtwork';
import { recordDemoQuizPlay, useDemoEngagement } from '../lib/demoEngagement';
import type { AnswerValue, Quiz, QuizQuestion } from '../types';
import { Button, OptionBadge, RoundSettings } from '../components/UI';
import { CelebrationBurst } from '../components/Celebration';
import { ProgressiveImage } from '../components/Media';
import { usePrefetchImage } from '../lib/images';
import { Icon } from '../components/Icon';
import { useI18n } from '../i18n/useI18n';

export default function SoloPage() {
  const { t } = useI18n();
  const { id = '' } = useParams();
  const [searchParams] = useSearchParams();
  const { pathname } = useLocation();
  const isHomework = pathname.startsWith('/challenge') || searchParams.get('mode') === 'homework';
  const { data: loadedQuiz } = useSWR<Quiz>(`/quizzes/${id}`, async () => { try { return await api.quiz(id); } catch { const local = (await loadSeedQuizzes()).find((item) => item.id === id); if (!local) throw new Error('Quiz not found.'); return local; } });
  const quiz = useDemoEngagement(loadedQuiz);
  const playCounted = useRef(false);
  const [phase, setPhase] = useState<'setup' | 'playing'>('setup');
  const [roundCount, setRoundCount] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [roundQuestions, setRoundQuestions] = useState<QuizQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState<AnswerValue | null>(null);
  const [checked, setChecked] = useState(false);
  const [score, setScore] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [lastPoints, setLastPoints] = useState(0);
  const [burstKey, setBurstKey] = useState(0);
  const [podiumBurst, setPodiumBurst] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);

  const allQuestions = quiz?.questions ?? [];
  useEffect(() => {
    playCounted.current = false;
    setPhase('setup');
    setRoundQuestions([]);
    setRoundCount(0);
    setShuffle(false);
    setIndex(0);
    setAnswer(null);
    setSelected([]);
    setChecked(false);
    setScore(0);
    setCorrectCount(0);
    setStreak(0);
  }, [id]);

  useEffect(() => {
    if (allQuestions.length > 0) {
      setRoundCount((prev) => (prev > 0 && prev <= allQuestions.length ? prev : allQuestions.length));
    }
  }, [allQuestions.length]);

  // Savol almashganda eskisi sklroll pozitsiyasi qolmasin.
  useEffect(() => {
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [phase, index]);

  const questions = phase === 'playing' ? roundQuestions : allQuestions;
  const question = questions[index];
  usePrefetchImage(questions[index + 1]?.imageUrl);
  const correct = question ? isCorrectAnswer(question, answer) : false;
  const isMulti = question?.type === 'multi_select';
  const selectionReady = isMulti ? selected.length > 0 : answer !== null && (question?.type !== 'type_answer' || (typeof answer === 'string' && answer.trim().length > 0));
  const progress = useMemo(() => questions.length ? ((index + (checked ? 1 : 0)) / questions.length) * 100 : 0, [index, checked, questions.length]);

  if (!quiz) return <div className="page-loading"><span className="loading-mark"/><p>{t('Opening practice round…')}</p></div>;

  const startRound = (nextCount = roundCount || allQuestions.length, nextShuffle = shuffle) => {
    const picked = prepareRoundQuestions(allQuestions, nextCount, nextShuffle);
    playCounted.current = false;
    setRoundQuestions(picked);
    setIndex(0);
    setScore(0);
    setCorrectCount(0);
    setStreak(0);
    setChecked(false);
    setAnswer(null);
    setSelected([]);
    setPhase('playing');
  };

  const recordPlay = () => {
    if (!quiz || playCounted.current) return;
    playCounted.current = true;
    if (isDemoQuiz(quiz.id)) recordDemoQuizPlay(quiz.id);
    else void api.recordPlay(quiz.id).catch(() => undefined);
  };

  const submit = () => {
    if (!question || !selectionReady || checked) return;
    recordPlay();
    const value = isMulti ? selected : answer;
    const isRight = isCorrectAnswer(question, value);
    setAnswer(value);
    setChecked(true);
    if (isRight) {
      const gained = calculatePracticePoints(question, true);
      const nextStreak = streak + 1;
      setScore((points) => points + gained);
      setCorrectCount((count) => count + 1);
      setStreak(nextStreak);
      setLastPoints(gained);
      setBurstKey((n) => n + 1);
      navigator.vibrate?.(nextStreak >= 3 ? [30, 40, 50] : 35);
      audio.play(nextStreak >= 3 ? 'streak' : 'correct');
    } else {
      setStreak(0);
      setLastPoints(0);
      audio.play('wrong');
    }
  };

  const next = () => {
    const nextIndex = index + 1;
    setIndex(nextIndex);
    setAnswer(null);
    setSelected([]);
    setChecked(false);
    if (nextIndex >= questions.length) {
      audio.play('podium');
      setPodiumBurst((n) => n + 1);
    }
  };

  const toggle = (idValue: string) => setSelected((items) => items.includes(idValue) ? items.filter((item) => item !== idValue) : [...items, idValue]);

  if (!allQuestions.length) return <section className="solo-end"><span className="eyebrow">{t('EMPTY ROUND')}</span><h1>{t('This quiz has no questions yet.')}</h1><Link to={`/quiz/${quiz.id}`}>{t('Back to quiz')}</Link></section>;

  if (phase === 'setup') {
    const customCover = quiz.coverThumbUrl || quiz.coverImageUrl;
    const artwork = customCover ? undefined : getQuizArtwork(quiz.id, quiz.category, quiz.title);
    return (
      <section className="solo-setup">
        <header className="solo-top"><Link to={`/quiz/${quiz.id}`} className="back-link"><Icon name="back" size={17}/> {t('Quiz details')}</Link></header>
        <div className="solo-setup-card">
          <div className="solo-setup-preview">
            <div className="classroom-quiz-art" style={artwork ? { backgroundImage: `url("${artwork}")` } : undefined} aria-hidden="true">
              {customCover && <ProgressiveImage src={customCover} alt="" fit="cover" className="quiz-art-cover"/>}
            </div>
            <div>
              <span className="eyebrow">{isHomework ? t('HOMEWORK MODE · NO TIMER') : t('SOLO PRACTICE · NO TIMER')}</span>
              <h1>{quiz.title}</h1>
              <p>{allQuestions.length} {allQuestions.length === 1 ? 'question' : 'questions'} · {quiz.category} · {quiz.difficulty}</p>
            </div>
          </div>
          <RoundSettings
            total={allQuestions.length}
            count={roundCount || allQuestions.length}
            shuffle={shuffle}
            onChange={({ count, shuffle: nextShuffle }) => { setRoundCount(count); setShuffle(nextShuffle); }}
          />
          <div className="solo-setup-actions">
            <Button onClick={() => startRound()}>{isHomework ? t('Start homework') : t('Start practice')} <Icon name="play"/></Button>
            <span><Icon name="clock" size={15}/> {isHomework ? t('Learn at your own pace. Explanations appear after each question') : t('Practice mode shows the answer after every question')}</span>
          </div>
        </div>
      </section>
    );
  }

  if (index >= questions.length) {
    return (
      <section className="solo-end">
        <CelebrationBurst trigger={podiumBurst} variant="podium" label={`${correctCount}/${questions.length} right!`} />
        <div className="podium-burst">✳</div>
        <span className="eyebrow">{t('PRACTICE COMPLETE')}</span>
        <h1>{correctCount === questions.length ? t('Flawless run!') : t('That was a good run.')}</h1>
        <p>{t('You answered')} <strong>{correctCount} {t('of')} {questions.length}</strong> {t('right in')} <strong>{quiz.title}</strong> {t('for')} <strong>{score.toLocaleString()} {t('points')}</strong>.</p>
        <div className="solo-end-actions">
          <Link to={`/quiz/${quiz.id}`}><Button variant="secondary"><Icon name="back"/> {t('Quiz details')}</Button></Link>
          <Button variant="secondary" onClick={() => setPhase('setup')}>{t('Change setup')}</Button>
          <Button onClick={() => startRound()}>{t('Play again')} <Icon name="play"/></Button>
        </div>
      </section>
    );
  }

  if (!question) return null;

  return <section className="solo-game">
    <CelebrationBurst
      trigger={burstKey}
      label={lastPoints > 0 ? `+${lastPoints.toLocaleString()} pts!` : t('Correct!')}
      sublabel={streak >= 2 ? `${streak} in a row!` : t('Brilliant')}
    />
    <header className="solo-top">
      <Link to={`/quiz/${quiz.id}`} className="back-link"><Icon name="back" size={17}/> {t('Leave practice')}</Link>
      <div className="solo-score-group">
        {streak >= 2 && <span className="streak-pill" aria-label={`${streak} answer streak`}><Icon name="spark" size={14}/> {streak} {t('streak')}</span>}
        <span key={score} className={`solo-score ${score > 0 ? 'score-bump' : ''}`}><Icon name="spark" size={16}/> {score.toLocaleString()} {t('pts')}</span>
      </div>
    </header>
    <div className="solo-progress"><span style={{ width: `${progress}%` }}/></div>
    <div className="solo-question-head"><div><span className="eyebrow">{quiz.title}</span><h1>{t('Question')} {index + 1}<span> / {questions.length}</span></h1></div></div>
    <div className={`solo-question-card ${checked ? (correct ? 'card-correct' : 'card-wrong') : ''}`}><p className="question-prompt">{question.prompt}</p>{question.imageUrl && <ProgressiveImage className="solo-image" src={question.imageUrl} thumbSrc={question.imageThumbUrl} alt={t('Question illustration')} priority/>}
      {(question.type === 'multiple_choice' || question.type === 'image' || question.type === 'true_false') && <div className="answer-grid solo-answer-grid">{question.options?.map((option, optionIndex) => <button key={option.id} className={`answer-button option-color-${optionIndex} ${answer === option.id ? 'answer-selected' : ''} ${checked ? option.id === question.answer ? 'answer-correct' : answer === option.id ? 'answer-wrong' : 'answer-dim' : ''}`} onClick={() => !checked && setAnswer(option.id)} disabled={checked}><OptionBadge index={optionIndex} shape={option.shape}/><span>{option.text}</span>{checked && option.id === question.answer && <Icon name="check"/>}</button>)}</div>}
      {question.type === 'multi_select' && <div className="answer-grid solo-answer-grid">{question.options?.map((option, optionIndex) => {
        const isPicked = selected.includes(option.id);
        const isRightOption = Array.isArray(question.answer) && question.answer.includes(option.id);
        return <button key={option.id} className={`answer-button option-color-${optionIndex} ${isPicked ? 'answer-selected' : ''} ${checked ? isRightOption ? 'answer-correct' : isPicked ? 'answer-wrong' : 'answer-dim' : ''}`} onClick={() => !checked && toggle(option.id)} disabled={checked}><OptionBadge index={optionIndex} shape={option.shape}/><span>{option.text}</span>{(isPicked || (checked && isRightOption)) && <Icon name="check"/>}</button>;
      })}</div>}
      {question.type === 'type_answer' && <label className="solo-input-label">{t('Your answer')}<input autoFocus value={typeof answer === 'string' ? answer : ''} onChange={(event) => setAnswer(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') submit(); }} disabled={checked} placeholder={t('Type it out…')} maxLength={120}/></label>}
      {question.type === 'number_guess' && <label className="solo-input-label">{t('Your number')}<input type="number" value={typeof answer === 'number' ? answer : ''} onChange={(event) => setAnswer(event.target.value === '' ? null : Number(event.target.value))} disabled={checked} placeholder={t('Make a guess')}/></label>}
      {checked && <div className={`solo-feedback ${correct ? 'feedback-correct' : 'feedback-wrong'}`} role="status"><Icon name={correct ? 'check' : 'info'}/><div><strong>{correct ? (streak >= 3 ? `On fire! ${streak} in a row.` : t('Nailed it.')) : t('Not quite, now you know.')}</strong><span>{question.explanation || correctAnswer(question)}</span></div></div>}
      <div className="solo-question-actions">{checked ? <Button onClick={next}>{index + 1 === questions.length ? t('See your score') : t('Next question')} <Icon name="arrow"/></Button> : <Button disabled={!selectionReady} onClick={submit}>{t('Check answer')} <Icon name="arrow"/></Button>}</div>
    </div>
  </section>;
}

function correctAnswer(question: QuizQuestion): string {
  if (question.type === 'multi_select') return `Correct answers: ${(question.options ?? []).filter((option) => (question.answer as string[] | undefined)?.includes(option.id)).map((option) => option.text).join(', ')}.`;
  if (question.type === 'type_answer') return `One accepted answer: ${question.acceptedAnswers?.[0] ?? question.answer ?? 'the correct response'}.`;
  if (question.type === 'number_guess') return `The answer was ${question.answer}.`;
  return `Correct answer: ${question.options?.find((option) => option.id === question.answer)?.text ?? question.answer}.`;
}
