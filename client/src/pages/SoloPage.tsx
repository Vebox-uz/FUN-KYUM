import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { calculatePracticePoints, isCorrectAnswer } from '../lib/gameRules';
import { audio } from '../lib/audio';
import useSWR from 'swr';
import { api } from '../lib/api';
import { seedQuizzes } from '../data/seed';
import { isDemoQuiz } from '../data/demoArtwork';
import { recordDemoQuizPlay, useDemoEngagement } from '../lib/demoEngagement';
import type { AnswerValue, Quiz, QuizQuestion } from '../types';
import { Button, Countdown } from '../components/UI';
import { Icon } from '../components/Icon';

export default function SoloPage() {
  const { id = '' } = useParams();
  const { data: loadedQuiz } = useSWR<Quiz>(`/quizzes/${id}`, async () => { try { return await api.quiz(id); } catch { const local = seedQuizzes.find((item) => item.id === id); if (!local) throw new Error('Quiz not found.'); return local; } });
  const quiz = useDemoEngagement(loadedQuiz);
  const playCounted = useRef(false);
  useEffect(() => { playCounted.current = false; }, [id]);
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState<AnswerValue | null>(null);
  const [checked, setChecked] = useState(false);
  const [score, setScore] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const question = quiz?.questions[index];
  const questions = quiz?.questions ?? [];
  const correct = question ? isCorrectAnswer(question, answer) : false;
  const isMulti = question?.type === 'multi_select';
  const selectionReady = answer !== null && (!isMulti || selected.length > 0);
  const progress = useMemo(() => questions.length ? ((index + (checked ? 1 : 0)) / questions.length) * 100 : 0, [index, checked, questions.length]);
  useEffect(() => { if (checked && correct) navigator.vibrate?.(35); if (checked) audio.play(correct ? 'correct' : 'wrong'); }, [checked, correct]);
  if (!quiz) return <div className="page-loading"><span className="loading-mark"/><p>Opening practice round…</p></div>;
  const recordPlay = () => {
    if (!quiz || playCounted.current) return;
    playCounted.current = true;
    if (isDemoQuiz(quiz.id)) recordDemoQuizPlay(quiz.id);
    else void api.recordPlay(quiz.id).catch(() => undefined);
  };
  const submit = () => { if (!question || !selectionReady || checked) return; recordPlay(); const value = isMulti ? selected : answer; setAnswer(value); setChecked(true); if (isCorrectAnswer(question, value)) setScore((points) => points + calculatePracticePoints(question, true)); };
  const next = () => { setIndex((value) => value + 1); setAnswer(null); setSelected([]); setChecked(false); };
  const toggle = (idValue: string) => setSelected((items) => items.includes(idValue) ? items.filter((item) => item !== idValue) : [...items, idValue]);
  if (index >= questions.length) return <section className="solo-end"><div className="podium-burst">✳</div><span className="eyebrow">PRACTICE COMPLETE</span><h1>That was a good run.</h1><p>You finished <strong>{quiz.title}</strong> with <strong>{score.toLocaleString()} points</strong>.</p><div className="solo-end-actions"><Link to={`/quiz/${quiz.id}`}><Button variant="secondary"><Icon name="back"/> Quiz details</Button></Link><Button onClick={() => { playCounted.current = false; setIndex(0); setScore(0); setChecked(false); setAnswer(null); setSelected([]); }}>Play again <Icon name="play"/></Button></div></section>;
  if (!question) return <section className="solo-end"><span className="eyebrow">EMPTY ROUND</span><h1>This quiz has no questions yet.</h1><Link to={`/quiz/${quiz.id}`}>Back to quiz</Link></section>;
  return <section className="solo-game">
    <header className="solo-top"><Link to={`/quiz/${quiz.id}`} className="back-link"><Icon name="back" size={17}/> Leave practice</Link><span className="solo-score"><Icon name="spark" size={16}/> {score.toLocaleString()} pts</span></header>
    <div className="solo-progress"><span style={{ width: `${progress}%` }}/></div>
    <div className="solo-question-head"><div><span className="eyebrow">{quiz.title}</span><h1>Question {index + 1}<span> / {questions.length}</span></h1></div><Countdown endsAt={null}/></div>
    <div className="solo-question-card"><p className="question-prompt">{question.prompt}</p>{question.imageUrl && <img className="solo-image" src={question.imageUrl} alt="Question illustration"/>}
      {(question.type === 'multiple_choice' || question.type === 'image' || question.type === 'true_false') && <div className="answer-grid solo-answer-grid">{question.options?.map((option, optionIndex) => <button key={option.id} className={`answer-button option-color-${optionIndex} ${answer === option.id ? 'answer-selected' : ''} ${checked ? option.id === question.answer ? 'answer-correct' : answer === option.id ? 'answer-wrong' : '' : ''}`} onClick={() => !checked && setAnswer(option.id)} disabled={checked}><span className={`option-shape shape-${option.shape ?? shapeFor(optionIndex)}`}>{String.fromCharCode(65 + optionIndex)}</span><span>{option.text}</span>{checked && option.id === question.answer && <Icon name="check"/>}</button>)}</div>}
      {question.type === 'multi_select' && <div className="answer-grid solo-answer-grid">{question.options?.map((option, optionIndex) => <button key={option.id} className={`answer-button option-color-${optionIndex} ${selected.includes(option.id) ? 'answer-selected' : ''}`} onClick={() => !checked && toggle(option.id)} disabled={checked}><span className={`option-shape shape-${option.shape ?? shapeFor(optionIndex)}`}>{String.fromCharCode(65 + optionIndex)}</span><span>{option.text}</span>{selected.includes(option.id) && <Icon name="check"/>}</button>)}</div>}
      {question.type === 'type_answer' && <label className="solo-input-label">Your answer<input autoFocus value={typeof answer === 'string' ? answer : ''} onChange={(event) => setAnswer(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') submit(); }} disabled={checked} placeholder="Type it out…" maxLength={120}/></label>}
      {question.type === 'number_guess' && <label className="solo-input-label">Your number<input type="number" value={typeof answer === 'number' ? answer : ''} onChange={(event) => setAnswer(event.target.value === '' ? null : Number(event.target.value))} disabled={checked} placeholder="Make a guess"/></label>}
      {checked && <div className={`solo-feedback ${correct ? 'feedback-correct' : 'feedback-wrong'}`} role="status"><Icon name={correct ? 'check' : 'info'}/><div><strong>{correct ? 'Nailed it.' : 'Not quite — now you know.'}</strong><span>{question.explanation ?? correctAnswer(question)}</span></div></div>}
      <div className="solo-question-actions">{checked ? <Button onClick={next}>{index + 1 === questions.length ? 'See your score' : 'Next question'} <Icon name="arrow"/></Button> : <Button disabled={!selectionReady} onClick={submit}>Check answer <Icon name="arrow"/></Button>}<span><Icon name="clock" size={15}/> No timer in practice</span></div>
    </div>
  </section>;
}
function shapeFor(index: number) { return ['circle', 'diamond', 'triangle', 'square'][index] ?? 'circle'; }
function correctAnswer(question: QuizQuestion): string {
  if (question.type === 'multi_select') return `Correct answers: ${(question.options ?? []).filter((option) => (question.answer as string[] | undefined)?.includes(option.id)).map((option) => option.text).join(', ')}.`;
  if (question.type === 'type_answer') return `One accepted answer: ${question.acceptedAnswers?.[0] ?? question.answer ?? 'the correct response'}.`;
  if (question.type === 'number_guess') return `The answer was ${question.answer}.`;
  return `Correct answer: ${question.options?.find((option) => option.id === question.answer)?.text ?? question.answer}.`;
}
