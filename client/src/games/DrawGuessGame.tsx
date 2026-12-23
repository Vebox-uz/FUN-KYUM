import { useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Icon } from '../components/Icon';
import { Button } from '../components/UI';
import { audio } from '../lib/audio';
import { useI18n } from '../i18n/useI18n';
import { GAME_DEFINITIONS, isWordItem } from '../data/arcadeContent';
import { GameFeedback } from './GameFeedback';
import { GameShell } from './GameShell';
import { isArcadeAnswerCorrect } from './engine';
import { useGameTimer } from './useGameTimer';
import { useScore } from './useScore';
import { topicMascot } from './gameVisuals';
import type { SoloGameProps } from './SoloGameProps';

const GUESS_SECONDS = 30;
type Phase = 'drawing' | 'guessing' | 'feedback' | 'finished';

export function DrawGuessGame({ items, partySize = 2, onExit, onReplay }: SoloGameProps) {
  const { t } = useI18n();
  const rounds = items.filter(isWordItem).slice(0, 6);
  const players = Math.max(1, Math.min(4, partySize));
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>('drawing');
  const [answer, setAnswer] = useState('');
  const [endsAt, setEndsAt] = useState(0);
  const [feedback, setFeedback] = useState<{ correct: boolean; message: string } | null>(null);
  const [partyScores, setPartyScores] = useState<number[]>(() => Array.from({ length: players }, () => 0));
  const [padVersion, setPadVersion] = useState(0);
  const { score, streak, award, reset } = useScore();
  const item = rounds[index];
  const drawer = index % players;
  const guesser = (drawer + 1) % players;
  const { seconds } = useGameTimer(endsAt, 0, () => resolve(false, t('Time is up. The word was {word}.', { word: item?.word ?? '' })));

  useEffect(() => { setAnswer(''); setFeedback(null); setPhase('drawing'); setEndsAt(0); }, [index]);

  function resolve(correct: boolean, message: string) {
    if (!item || phase === 'feedback' || phase === 'finished') return;
    if (players === 1) award(correct, 750); else setPartyScores((current) => current.map((value, player) => player === guesser ? value + (correct ? 1 : 0) : value));
    setFeedback({ correct, message }); setPhase('feedback'); audio.play(correct ? 'correct' : 'wrong');
  }

  function doneDrawing() {
    if (!item) return;
    if (players === 1) { setEndsAt(Date.now() + GUESS_SECONDS * 1000); setPhase('guessing'); return; }
    setEndsAt(Date.now() + GUESS_SECONDS * 1000); setPhase('guessing');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!item || !answer.trim() || phase !== 'guessing') return;
    const correct = isArcadeAnswerCorrect(item, answer);
    resolve(correct, correct ? t('Correct! The word was {word}.', { word: item.word }) : t('The word was {word}.', { word: item.word }));
  }

  function next() {
    if (index + 1 >= rounds.length) { setPhase('finished'); audio.play('podium'); return; }
    setIndex((value) => value + 1);
  }

  function replay() {
    reset(); setIndex(0); setPhase('drawing'); setAnswer(''); setFeedback(null); setEndsAt(0); setPartyScores(Array.from({ length: players }, () => 0)); setPadVersion((value) => value + 1); onReplay();
  }

  if (!item || !('word' in item)) return <p role="alert">{t('No drawing prompts are available.')}</p>;
  const shownScore = players === 1 ? score : partyScores.reduce((sum, value) => sum + value, 0);
  return <GameShell definition={GAME_DEFINITIONS['draw-guess']} score={shownScore} streak={streak} seconds={phase === 'guessing' ? seconds : null} round={index + 1} total={rounds.length} onExit={onExit} onReplay={replay} mascotVariant={topicMascot(item.topic)}>
    {phase === 'finished' ? <div className="arcade-results"><span className="eyebrow">{t('ROUND COMPLETE')}</span><h1>{t('Gallery complete!')}</h1><div className="arcade-party-scores">{partyScores.map((value, player) => <span key={player}><small>{players === 1 ? t('You') : `${t('Player')} ${player + 1}`}</small><strong>{players === 1 ? score : value}</strong></span>)}</div><Button onClick={replay}><Icon name="play" size={17}/>{t('Play again')}</Button></div> : <>
      <div className="arcade-game-heading"><span className="eyebrow">{item.topic} · {item.level}</span><h1>{phase === 'drawing' ? `${players === 1 ? t('Draw the word') : `${t('Player')} ${drawer + 1}, draw!`}` : phase === 'guessing' ? `${players === 1 ? t('Check your drawing') : `${t('Player')} ${guesser + 1}, guess!`}` : t('Round complete')}</h1><p>{phase === 'drawing' ? item.hint : phase === 'guessing' ? t('Type the word you think is being drawn.') : item.word}</p></div>
      {phase === 'drawing' && <div className="draw-prompt"><span>{t('Prompt for the drawer')}</span><strong>{item.word}</strong></div>}
      <DrawingPad key={`${index}:${padVersion}`}/>
      {phase === 'drawing' && <Button type="button" onClick={doneDrawing}>{t('Done drawing')} <Icon name="arrow" size={16}/></Button>}
      {phase === 'guessing' && <form className="arcade-answer-form" onSubmit={submit}><label htmlFor="draw-answer">{t('Your guess')}</label><div><input id="draw-answer" value={answer} onChange={(event) => setAnswer(event.target.value)} autoComplete="off" autoFocus maxLength={80}/><Button type="submit" disabled={!answer.trim()}>{t('Guess')}</Button></div></form>}
      {phase === 'feedback' && <GameFeedback correct={feedback?.correct ?? null} message={feedback?.message ?? ''} onNext={next} last={index + 1 >= rounds.length} gameId="draw-guess" mascotVariant={topicMascot(item.topic)}/>}
      {players > 1 && <div className="arcade-party-scores">{partyScores.map((value, player) => <span key={player} className={player === guesser && phase === 'guessing' ? 'is-current' : ''}><small>{t('Player')} {player + 1}</small><strong>{value}</strong></span>)}</div>}
    </>}
  </GameShell>;
}

function DrawingPad() {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);

  function point(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * (canvas.width / rect.width), y: (event.clientY - rect.top) * (canvas.height / rect.height) };
  }
  function start(event: ReactPointerEvent<HTMLCanvasElement>) {
    event.preventDefault(); drawing.current = true; last.current = point(event); event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || !last.current) return;
    const context = canvasRef.current?.getContext('2d'); if (!context) return;
    const next = point(event); context.beginPath(); context.moveTo(last.current.x, last.current.y); context.lineTo(next.x, next.y); context.strokeStyle = '#ef5b40'; context.lineWidth = 5; context.lineCap = 'round'; context.stroke(); last.current = next;
  }
  function stop() { drawing.current = false; last.current = null; }
  function clear() { const canvas = canvasRef.current; canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height); }

  return <div className="drawing-pad"><canvas ref={canvasRef} width={600} height={360} onPointerDown={start} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} aria-label={t('Drawing canvas')}/><Button type="button" variant="quiet" onClick={clear}><Icon name="trash" size={16}/>{t('Clear drawing')}</Button></div>;
}
