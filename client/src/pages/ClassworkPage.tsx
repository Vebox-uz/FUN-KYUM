import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import useSWR from 'swr';
import { api } from '../lib/api';
import { audio } from '../lib/audio';
import { isCorrectAnswer } from '../lib/gameRules';
import { useI18n } from '../i18n/useI18n';
import type { AnswerValue, QuizQuestion } from '../types';
import { Button, OptionBadge } from '../components/UI';
import { CustomSelect } from '../components/CustomSelect';
import { BrandMark, Icon } from '../components/Icon';
import { ProgressiveImage } from '../components/Media';
import { Loader3D } from '../components/Loader';

type Phase = 'name' | 'playing' | 'finished';

/**
 * Student side of an assigned homework. The teacher shares `/classwork/<token>`;
 * the student picks their name from the class list, answers at their own pace,
 * and the server grades and stores the progress that the teacher sees live.
 */
export default function ClassworkPage() {
  const { token = '' } = useParams();
  const { t } = useI18n();
  const { data, error } = useSWR(`/classwork/${token}`, () => api.publicAssignment(token));
  const [phase, setPhase] = useState<Phase>('name');
  const [studentId, setStudentId] = useState('');
  const [pickError, setPickError] = useState('');
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState<AnswerValue | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [checked, setChecked] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestion[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [finishedResult, setFinishedResult] = useState<{ correctCount: number; totalCount: number; score: number } | null>(null);
  const answersRef = useRef<Array<{ questionId: string; answer: AnswerValue }>>([]);
  const studentName = useMemo(() => data?.students.find((item) => item.id === studentId)?.displayName ?? '', [data, studentId]);

  useEffect(() => {
    if (!data) return;
    const list = [...data.quiz.questions];
    const wanted = data.assignment.questionCount && data.assignment.questionCount > 0 ? Math.min(data.assignment.questionCount, list.length) : list.length;
    let chosen = list.slice(0, wanted);
    if (data.assignment.shuffle && chosen.length > 1) {
      chosen = [...chosen];
      for (let i = chosen.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
      }
    }
    setQuizQuestions(chosen);
  }, [data]);

  if (!data) {
    if (error) {
      return <section className="classwork-error"><BrandMark size={36}/><span className="eyebrow">{t('HOMEWORK LINK')}</span><h1>{t('This homework link is not active.')}</h1><p>{t('Ask your teacher for a fresh link, or check that you copied it correctly.')}</p><Link className="back-link" to="/"><Icon name="back" size={17}/> {t('Back to QuizBlast')}</Link></section>;
    }
    return <div className="page-loading"><Loader3D variant="grid" size={46} label={t('Loading homework…')} /><p>{t('Loading homework…')}</p></div>;
  }

  const question = quizQuestions[index];
  const isMulti = question?.type === 'multi_select';
  const response = isMulti ? selected : answer;
  const ready = question !== undefined && response !== null && (!isMulti || selected.length > 0) && (question.type !== 'type_answer' || (typeof answer === 'string' && answer.trim().length > 0));
  const total = quizQuestions.length;

  const start = () => {
    if (!studentId) { setPickError(t('Pick your name from the list.')); return; }
    setPickError('');
    setPhase('playing');
    setIndex(0);
    setAnswer(null);
    setSelected([]);
    setChecked(false);
    setCorrectCount(0);
    answersRef.current = [];
    audio.startMusic('question');
  };

  const submitAnswer = () => {
    if (!question || !ready || checked) return;
    const value = isMulti ? selected : answer;
    const right = isCorrectAnswer(question, value);
    setChecked(true);
    if (right) { setCorrectCount((count) => count + 1); audio.play('correct'); navigator.vibrate?.(25); }
    else audio.play('wrong');
    answersRef.current = [...answersRef.current, { questionId: question.id, answer: value as AnswerValue }];
  };

  const next = async () => {
    setChecked(false); setAnswer(null); setSelected([]);
    if (index + 1 < total) { setIndex(index + 1); return; }
    setSubmitting(true);
    setSubmitError('');
    try {
      const result = await api.submitClasswork(token, { studentId, answers: answersRef.current });
      setFinishedResult(result);
      setPhase('finished');
      audio.stopMusic();
      audio.play('podium');
    } catch (cause) {
      setSubmitError(cause instanceof Error ? cause.message : t('Could not send your answers. Check your connection and try again.'));
      setIndex(total - 1);
      setChecked(true);
    } finally { setSubmitting(false); }
  };

  const toggle = (id: string) => setSelected((items) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id]);

  if (phase === 'name') {
    return (
      <section className="classwork-page classwork-name">
        <header className="classwork-top"><BrandMark size={28}/> <span>{t('quizblast')}</span></header>
        <div className="classwork-card">
          <span className="eyebrow">{t('HOMEWORK')}</span>
          <h1>{data.assignment.title}</h1>
          <p className="classwork-quiz-title">{data.quiz.title} · {data.quiz.category} · {total} {total === 1 ? t('question') : t('questions')}</p>
          {data.assignment.instructions && <p className="classwork-instructions">{data.assignment.instructions}</p>}
          {data.assignment.dueAt && <p className="classwork-due"><Icon name="clock" size={15}/> {t('Due {date}', { date: new Date(data.assignment.dueAt).toLocaleString() })}</p>}
          {data.teacherName && <p className="classwork-teacher">{t('Assigned by {name}', { name: data.teacherName })}</p>}
          <CustomSelect
            label={t('Pick your name')}
            value={studentId}
            onChange={(value) => { setStudentId(value); setPickError(''); }}
            placeholder={t('Choose your name…')}
            options={data.students.map((student) => ({ value: student.id, label: student.displayName }))}
          />
          {pickError && <p className="form-error" role="alert">{pickError}</p>}
          {data.students.length === 0 && <p className="field-hint">{t('Your teacher has not added students to this assignment yet.')}</p>}
          <Button onClick={start} disabled={!studentId}>{t('Start homework')} <Icon name="play"/></Button>
          <p className="classwork-note"><Icon name="info" size={15}/> {t('No timer. Answers are checked as you go, and your teacher sees your progress.')}</p>
        </div>
      </section>
    );
  }

  if (phase === 'finished') {
    const result = finishedResult ?? { correctCount, totalCount: total, score: total ? (correctCount / total) * 100 : 0 };
    return (
      <section className="classwork-page classwork-done">
        <div className="classwork-card">
          <span className="eyebrow">{t('HOMEWORK DONE')}</span>
          <h1>{t('Nice work, {name}.', { name: studentName || t('student') })}</h1>
          <p>{t('You answered {correct} of {total} correctly ({percent}%).', { correct: result.correctCount, total: result.totalCount, percent: Math.round(result.score) })}</p>
          <p className="field-hint">{t('Your teacher has already received this result. You can close this page or try again from the link.')}</p>
          <div className="solo-end-actions">
            <Button onClick={() => window.location.reload()}>{t('Try again')}</Button>
            <Link to="/"><Button variant="secondary">{t('Go to QuizBlast')}</Button></Link>
          </div>
        </div>
      </section>
    );
  }

  if (!question) return null;

  return (
    <section className="classwork-page classwork-play">
      <header className="classwork-top"><BrandMark size={28}/> <span>{data.assignment.title}</span><span className="classwork-student">{studentName}</span></header>
      <div className="solo-progress"><span style={{ width: `${((index + (checked ? 1 : 0)) / Math.max(1, total)) * 100}%` }} /></div>
      <div className="solo-question-head"><div><span className="eyebrow">{data.quiz.title}</span><h1>{t('Question {current} of {total}', { current: index + 1, total })}</h1></div></div>
      <div className={`solo-question-card ${checked ? (isCorrectAnswer(question, response as AnswerValue) ? 'card-correct' : 'card-wrong') : ''}`}>
        <p className="question-prompt">{question.prompt}</p>
        {question.imageUrl && <ProgressiveImage className="solo-image" src={question.imageUrl} thumbSrc={question.imageThumbUrl} alt={t('Question illustration')} priority />}
        {(question.type === 'multiple_choice' || question.type === 'image' || question.type === 'true_false') && (
          <div className="answer-grid solo-answer-grid">
            {question.options?.map((option, optionIndex) => (
              <button key={option.id}
                className={`answer-button option-color-${optionIndex} ${answer === option.id ? 'answer-selected' : ''} ${checked ? option.id === question.answer ? 'answer-correct' : answer === option.id ? 'answer-wrong' : 'answer-dim' : ''}`}
                onClick={() => !checked && setAnswer(option.id)} disabled={checked}>
                <OptionBadge index={optionIndex} shape={option.shape}/><span>{option.text}</span>{checked && option.id === question.answer && <Icon name="check"/>}
              </button>
            ))}
          </div>
        )}
        {question.type === 'multi_select' && (
          <div className="answer-grid solo-answer-grid">
            {question.options?.map((option, optionIndex) => {
              const isPicked = selected.includes(option.id);
              const isRight = Array.isArray(question.answer) && question.answer.includes(option.id);
              return (
                <button key={option.id}
                  className={`answer-button option-color-${optionIndex} ${isPicked ? 'answer-selected' : ''} ${checked ? isRight ? 'answer-correct' : isPicked ? 'answer-wrong' : 'answer-dim' : ''}`}
                  onClick={() => !checked && toggle(option.id)} disabled={checked}>
                  <OptionBadge index={optionIndex} shape={option.shape}/><span>{option.text}</span>{(isPicked || (checked && isRight)) && <Icon name="check"/>}
                </button>
              );
            })}
          </div>
        )}
        {question.type === 'type_answer' && (
          <label className="solo-input-label">{t('Your answer')}<input autoFocus value={typeof answer === 'string' ? answer : ''} onChange={(event) => setAnswer(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') submitAnswer(); }} disabled={checked} placeholder={t('Type it out…')} maxLength={120}/></label>
        )}
        {question.type === 'number_guess' && (
          <label className="solo-input-label">{t('Your number')}<input type="number" value={typeof answer === 'number' ? answer : ''} onChange={(event) => setAnswer(event.target.value === '' ? null : Number(event.target.value))} disabled={checked} placeholder={t('Make a guess')}/></label>
        )}
        {checked && (
          <div className={`solo-feedback ${isCorrectAnswer(question, response as AnswerValue) ? 'feedback-correct' : 'feedback-wrong'}`} role="status">
            <Icon name={isCorrectAnswer(question, response as AnswerValue) ? 'check' : 'info'}/>
            <div><strong>{isCorrectAnswer(question, response as AnswerValue) ? t('Nailed it.') : t('Not quite, now you know.')}</strong><span>{question.explanation || t('Review this question at your own pace.')}</span></div>
          </div>
        )}
        {submitError && <p className="form-error" role="alert">{submitError}</p>}
        <div className="solo-question-actions">
          {checked
            ? <Button disabled={submitting} onClick={() => void next()}>{submitting ? t('Sending…') : index + 1 === total ? t('Finish homework') : t('Next question')} <Icon name="arrow"/></Button>
            : <Button disabled={!ready} onClick={submitAnswer}>{t('Check answer')} <Icon name="arrow"/></Button>}
          <span><Icon name="clock" size={15}/> {t('No timer in homework')}</span>
        </div>
      </div>
    </section>
  );
}
