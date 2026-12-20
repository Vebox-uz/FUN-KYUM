import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import useSWR from 'swr';
import { api } from '../lib/api';
import { audio } from '../lib/audio';
import { loadSeedQuizzes } from '../data/seedLibrary';
import { getQuizArtwork, isDemoQuiz } from '../data/demoArtwork';
import { recordDemoQuizPlay, useDemoEngagement } from '../lib/demoEngagement';
import { awardClassroomPoint, classroomResult, teamForTurn, type ClassroomScores, type ClassroomTeamIndex } from '../lib/classroomGame';
import { isCorrectAnswer, prepareRoundQuestions } from '../lib/gameRules';
import type { AnswerValue, Quiz, QuizQuestion } from '../types';
import { Button, OptionBadge, RoundSettings } from '../components/UI';
import { CelebrationBurst } from '../components/Celebration';
import { ProgressiveImage } from '../components/Media';
import { usePrefetchImage } from '../lib/images';
import { BrandMark, Icon } from '../components/Icon';
import { useI18n } from '../i18n/useI18n';

const initialTeamNames: [string, string] = ['Team 1', 'Team 2'];

export default function ClassroomPage() {
  const { t } = useI18n();
  const { id = '' } = useParams();
  const { data: loadedQuiz, error } = useSWR<Quiz>(`/quizzes/${id}`, async () => {
    try { return await api.quiz(id); }
    catch {
      const local = (await loadSeedQuizzes()).find((item) => item.id === id);
      if (local) return local;
      throw new Error('This quiz could not be loaded.');
    }
  });
  const quiz = useDemoEngagement(loadedQuiz);
  const playCounted = useRef(false);
  const [phase, setPhase] = useState<'setup' | 'playing' | 'finished'>('setup');
  const [teamNames, setTeamNames] = useState<[string, string]>(initialTeamNames);
  const [scores, setScores] = useState<ClassroomScores>([0, 0]);
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState<AnswerValue | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [checked, setChecked] = useState(false);
  const [setupError, setSetupError] = useState('');
  const [roundCount, setRoundCount] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [roundQuestions, setRoundQuestions] = useState<QuizQuestion[]>([]);
  const [burstKey, setBurstKey] = useState(0);
  const [podiumBurst, setPodiumBurst] = useState(0);

  const allQuestions = quiz?.questions ?? [];
  const questions = phase === 'setup' ? allQuestions : roundQuestions;
  const question = questions[index];
  usePrefetchImage(questions[phase === 'setup' ? 0 : index + 1]?.imageUrl);
  const activeTeam = teamForTurn(index);
  const isMulti = question?.type === 'multi_select';
  const response = isMulti ? selected : answer;
  const correct = question ? isCorrectAnswer(question, response) : false;
  const answerReady = question !== undefined
    && response !== null
    && (!isMulti || selected.length > 0)
    && (question.type !== 'type_answer' || (typeof answer === 'string' && answer.trim().length > 0));

  useEffect(() => {
    playCounted.current = false;
    setPhase('setup');
    setScores([0, 0]);
    setIndex(0);
    setAnswer(null);
    setSelected([]);
    setChecked(false);
    setSetupError('');
    setRoundCount(0);
    setShuffle(false);
    setRoundQuestions([]);
  }, [id]);

  useEffect(() => {
    if (allQuestions.length > 0) {
      setRoundCount((prev) => (prev > 0 && prev <= allQuestions.length ? prev : allQuestions.length));
    }
  }, [allQuestions.length]);

  useEffect(() => {
    if (checked && correct) navigator.vibrate?.(35);
    if (checked) audio.play(correct ? 'correct' : 'wrong');
  }, [checked, correct]);

  if (!quiz) {
    if (error) return <section className="classroom-error"><BrandMark size={36}/><span className="eyebrow">{t('QUIZ UNAVAILABLE')}</span><h1>{t('We could not open this quiz.')}</h1><p>{t('Try again from the quiz page, or choose another round.')}</p><Link className="back-link" to="/discover"><Icon name="back" size={17}/> {t('Browse quizzes')}</Link></section>;
    return <div className="page-loading"><span className="loading-mark"/><p>{t('Preparing the classroom round…')}</p></div>;
  }

  const recordPlay = () => {
    if (playCounted.current) return;
    playCounted.current = true;
    if (isDemoQuiz(quiz.id)) recordDemoQuizPlay(quiz.id);
    else void api.recordPlay(quiz.id).catch(() => undefined);
  };

  const updateTeamName = (team: ClassroomTeamIndex, value: string) => {
    setTeamNames((current) => {
      const next: [string, string] = [current[0], current[1]];
      next[team] = value;
      return next;
    });
    setSetupError('');
  };

  const startGame = () => {
    if (!allQuestions.length) { setSetupError(t('This quiz has no questions to play yet.')); return; }
    const names: [string, string] = [teamNames[0].trim(), teamNames[1].trim()];
    if (!names[0] || !names[1]) { setSetupError(t('Enter a name for each team before starting.')); return; }
    if (names[0].toLocaleLowerCase() === names[1].toLocaleLowerCase()) { setSetupError(t('Give each team a different name.')); return; }
    setTeamNames(names);
    setRoundQuestions(prepareRoundQuestions(allQuestions, roundCount || allQuestions.length, shuffle));
    setScores([0, 0]);
    setIndex(0);
    setAnswer(null);
    setSelected([]);
    setChecked(false);
    setPhase('playing');
  };

  const submitAnswer = () => {
    if (!question || !answerReady || checked) return;
    const isRight = isCorrectAnswer(question, isMulti ? selected : answer);
    recordPlay();
    setScores((current) => awardClassroomPoint(current, activeTeam, isRight));
    setChecked(true);
    if (isRight) setBurstKey((n) => n + 1);
  };

  const nextTurn = () => {
    if (!checked) return;
    if (index + 1 >= questions.length) {
      setPhase('finished');
      setPodiumBurst((n) => n + 1);
      audio.play('podium');
      return;
    }
    setIndex((current) => current + 1);
    setAnswer(null);
    setSelected([]);
    setChecked(false);
  };

  const toggleMultiAnswer = (optionId: string) => {
    setSelected((current) => current.includes(optionId) ? current.filter((value) => value !== optionId) : [...current, optionId]);
  };

  const resetForReplay = (returnToSetup: boolean) => {
    if (!returnToSetup) {
      setRoundQuestions(prepareRoundQuestions(allQuestions, roundCount || allQuestions.length, shuffle));
    }
    setScores([0, 0]);
    setIndex(0);
    setAnswer(null);
    setSelected([]);
    setChecked(false);
    playCounted.current = false;
    setPhase(returnToSetup ? 'setup' : 'playing');
  };

  const customCover = quiz.coverImageUrl || quiz.coverThumbUrl;
  const artwork = customCover ? undefined : getQuizArtwork(quiz.id, quiz.category, quiz.title);
  const winner = classroomResult(scores);

  return <div className="classroom-page">
    <header className="classroom-topbar">
      <Link to={`/quiz/${encodeURIComponent(quiz.id)}`} className="back-link"><Icon name="back" size={17}/> {t('Quiz details')}</Link>
      <Link to="/" className="game-brand"><BrandMark size={28}/><span>{t('quizblast')}</span></Link>
      <span className="classroom-local-label"><Icon name="lock" size={14}/> {t('Teacher screen only')}</span>
    </header>

    {phase === 'setup' && <main className="classroom-setup">
      <section className="classroom-setup-intro">
        <span className="eyebrow">{t('CLASSROOM MODE · NO PLAYER DEVICES')}</span>
        <h1>{t('Two teams.')}<br/><em>{t('One teacher screen.')}</em></h1>
        <p>{t('Read each question aloud, listen to the team\'s answer, and enter it here. Teams take turns on this computer, with no PINs, join links, or student logins.')}</p>
        <div className="classroom-quiz-preview"><div className="classroom-quiz-art" style={artwork ? { backgroundImage: `url("${artwork}")` } : undefined} aria-hidden="true">{customCover && <ProgressiveImage src={customCover} thumbSrc={quiz.coverThumbUrl && quiz.coverThumbUrl !== customCover ? quiz.coverThumbUrl : undefined} alt="" fit="cover" className="quiz-art-cover"/>}</div><div><span className="eyebrow">{t('YOUR QUIZ')}</span><strong>{quiz.title}</strong><span>{questions.length} {t('questions ·')} {quiz.category}</span></div></div>
      </section>
      <section className="classroom-setup-card">
        <span className="eyebrow">{t('SET UP THE TEAMS')}</span>
        <h2>{t('Name your players')}</h2>
        <form onSubmit={(event) => { event.preventDefault(); startGame(); }}>
          <label>{t('First team')}<input aria-label={t('First team name')} autoComplete="off" maxLength={24} value={teamNames[0]} onChange={(event) => updateTeamName(0, event.target.value)} placeholder={t('Team 1')} required/></label>
          <label>{t('Second team')}<input aria-label={t('Second team name')} autoComplete="off" maxLength={24} value={teamNames[1]} onChange={(event) => updateTeamName(1, event.target.value)} placeholder={t('Team 2')} required/></label>
          <RoundSettings
            total={allQuestions.length}
            count={roundCount || allQuestions.length}
            shuffle={shuffle}
            onChange={({ count, shuffle: nextShuffle }) => { setRoundCount(count); setShuffle(nextShuffle); }}
          />
          <div className="classroom-rules"><Icon name="info" size={17}/><p><strong>{t('How scoring works')}</strong> {t('The first team starts. Turns alternate after every question, whether the answer is right or wrong. A correct answer earns one point; the team with the most points after the last question wins.')}</p></div>
          {setupError && <p className="form-error" role="alert">{setupError}</p>}
          <Button type="submit" disabled={!questions.length}>{t('Start classroom game')} <Icon name="arrow"/></Button>
        </form>
        {!questions.length && <p className="field-hint">{t('This quiz needs at least one question before it can be played.')}</p>}
      </section>
    </main>}

    {phase === 'playing' && question && <main className="classroom-game">
      <div className="classroom-game-meta"><span className="eyebrow">{t('TEACHER-OPERATED · NO STUDENT DEVICES')}</span><span>{t('Question')} {index + 1} {t('of')} {questions.length}</span></div>
      <section className="classroom-scoreboard" aria-label={t('Team scores')}>
        {teamNames.map((name, team) => {
          const teamIndex = team as ClassroomTeamIndex;
          return <div key={teamIndex} className={`classroom-team-card ${teamIndex === activeTeam ? 'is-active' : ''}`} role="group" aria-label={`${name} score`}>
            <span className="classroom-team-turn">{teamIndex === activeTeam ? t('UP THIS TURN') : t('NEXT UP')}</span>
            <strong className="classroom-team-name">{name}</strong>
            <span className="classroom-team-score">{scores[teamIndex]} <small>{scores[teamIndex] === 1 ? 'point' : 'points'}</small></span>
          </div>;
        })}
      </section>
      <section className={`classroom-question-card ${checked ? (correct ? 'card-correct' : 'card-wrong') : ''}`}>
        <CelebrationBurst trigger={burstKey} label={t('+1 point!')} sublabel={teamNames[activeTeam]} />
        <div className="classroom-turn-heading"><div><span className="eyebrow">{teamNames[activeTeam].toUpperCase()}{t('’S TURN')}</span><h1>{t('Question')} {index + 1}<span> / {questions.length}</span></h1></div><span className="classroom-no-timer"><Icon name="clock" size={16}/> {t('Take your time')}</span></div>
        <p className="question-prompt">{question.prompt}</p>
        {question.imageUrl && <ProgressiveImage className="solo-image" src={question.imageUrl} thumbSrc={question.imageThumbUrl} alt={t('Question illustration')} priority/>}
        {(question.type === 'multiple_choice' || question.type === 'image' || question.type === 'true_false' || question.type === 'multi_select') && <div className="answer-grid classroom-answer-grid">
          {(question.options ?? []).map((option, optionIndex) => {
            const isSelected = isMulti ? selected.includes(option.id) : answer === option.id;
            const optionIsCorrect = isMulti
              ? Array.isArray(question.answer) && question.answer.includes(option.id)
              : String(question.answer) === option.id;
            return <button key={option.id} type="button" className={`answer-button option-color-${optionIndex} ${isSelected ? 'answer-selected' : ''} ${checked && optionIsCorrect ? 'answer-correct' : ''} ${checked && isSelected && !optionIsCorrect ? 'answer-wrong' : ''} ${checked && !optionIsCorrect && !isSelected ? 'answer-dim' : ''}`} aria-pressed={isSelected} disabled={checked} onClick={() => isMulti ? toggleMultiAnswer(option.id) : setAnswer(option.id)}><OptionBadge index={optionIndex} shape={option.shape}/><span>{option.text}</span>{checked && optionIsCorrect && <Icon name="check"/>}</button>;
          })}
        </div>}
        {question.type === 'type_answer' && <label className="solo-input-label classroom-answer-input">{t('Enter the team’s spoken answer')}<input autoFocus type="text" maxLength={120} value={typeof answer === 'string' ? answer : ''} onChange={(event) => setAnswer(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') submitAnswer(); }} disabled={checked} placeholder={t('Type the answer…')}/></label>}
        {question.type === 'number_guess' && <label className="solo-input-label classroom-answer-input">{t('Enter the team’s number')}<input autoFocus type="number" value={typeof answer === 'number' ? answer : ''} onChange={(event) => setAnswer(event.target.value === '' ? null : Number(event.target.value))} disabled={checked} placeholder={t('Type a number…')}/></label>}
        {checked && <div className={`solo-feedback ${correct ? 'feedback-correct' : 'feedback-wrong'}`} role="status"><Icon name={correct ? 'check' : 'info'}/><div><strong>{correct ? `${teamNames[activeTeam]} earns a point!` : t('No point this turn.')}</strong><span>{question.explanation ? `${question.explanation} ` : ''}{t('Correct answer:')} {classroomCorrectAnswer(question)}.</span></div></div>}
        <div className="classroom-question-actions">
          <span><Icon name="users" size={15}/> {t('The teacher records the spoken answer on this screen.')}</span>
          {checked
            ? <Button onClick={nextTurn}>{index + 1 === questions.length ? t('See the final score') : `Next turn · ${teamNames[teamForTurn(index + 1)]}`} <Icon name="arrow"/></Button>
            : <Button disabled={!answerReady} onClick={submitAnswer}>{t('Check')} {teamNames[activeTeam]}{t('’s answer')} <Icon name="check"/></Button>}
        </div>
      </section>
    </main>}

    {phase === 'finished' && <main className="classroom-finish" role="status" aria-live="polite">
      <CelebrationBurst trigger={podiumBurst} variant="podium" label={winner === 'tie' ? t('Tie game!') : `${teamNames[winner]} wins!`} />
      <div className="podium-burst">✳</div>
      <span className="eyebrow">{t('CLASSROOM GAME COMPLETE')}</span>
      <h1>{winner === 'tie' ? t('A perfect tie!') : `${teamNames[winner]} wins!`}</h1>
      <p>{t('That was a great round of')} <strong>{quiz.title}</strong>{t('. The teams finished all')} {questions.length} {t('questions.')}</p>
      <div className="classroom-final-scores">{teamNames.map((name, team) => <div key={team} className={`classroom-final-score ${winner === team ? 'is-winner' : ''}`}><span>{name}</span><strong>{scores[team]} <small>{scores[team] === 1 ? 'point' : 'points'}</small></strong></div>)}</div>
      <div className="classroom-finish-actions"><Button variant="secondary" onClick={() => resetForReplay(true)}>{t('Edit team names')}</Button><Button onClick={() => resetForReplay(false)}>{t('Play again')} <Icon name="play"/></Button></div>
      <Link className="back-link" to={`/quiz/${encodeURIComponent(quiz.id)}`}><Icon name="back" size={17}/> {t('Back to quiz details')}</Link>
    </main>}
  </div>;
}

function classroomCorrectAnswer(question: QuizQuestion): string {
  if (question.type === 'multi_select') {
    const answerIds = Array.isArray(question.answer) ? question.answer : [];
    return (question.options ?? []).filter((option) => answerIds.includes(option.id)).map((option) => option.text).join(', ');
  }
  if (question.type === 'type_answer') return question.acceptedAnswers?.[0] ?? String(question.answer ?? 'the correct response');
  if (question.type === 'number_guess') return String(question.answer ?? '');
  return question.options?.find((option) => option.id === question.answer)?.text ?? String(question.answer ?? '');
}
