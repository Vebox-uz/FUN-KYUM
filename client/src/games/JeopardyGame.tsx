import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon';
import { Button } from '../components/UI';
import { audio } from '../lib/audio';
import { useI18n } from '../i18n/useI18n';
import { GAME_DEFINITIONS, isTriviaItem } from '../data/arcadeContent';
import { GameFeedback } from './GameFeedback';
import { GameShell } from './GameShell';
import { buildJeopardyBoard, clampRatio, findTriviaItem, isArcadeAnswerCorrect } from './engine';
import { useGameTimer } from './useGameTimer';
import { useScore } from './useScore';
import type { SoloGameProps } from './SoloGameProps';

const ROUND_SECONDS = 20;

export function JeopardyGame({ items, partySize = 1, onExit, onReplay }: SoloGameProps) {
  const { t } = useI18n();
  const trivia = useMemo(() => items.filter(isTriviaItem), [items]);
  const [boardVersion, setBoardVersion] = useState(0);
  const board = useMemo(() => buildJeopardyBoard(trivia, 6, 3), [trivia, boardVersion]);
  const players = Math.max(1, Math.min(4, partySize));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [answer, setAnswer] = useState('');
  const [endsAt, setEndsAt] = useState(0);
  const [feedback, setFeedback] = useState<{ correct: boolean; message: string } | null>(null);
  const [currentPlayer, setCurrentPlayer] = useState(0);
  const [partyScores, setPartyScores] = useState<number[]>(() => Array.from({ length: players }, () => 0));
  const { score, streak, award, adjust, reset } = useScore();
  const selected = selectedId ? findTriviaItem(trivia, selectedId) : undefined;
  const { remaining, seconds } = useGameTimer(endsAt, 0, () => resolve(false, t('Time is up. The answer was {answer}.', { answer: selected?.answer ?? '' })));
  const finished = board.length > 0 && done.size === board.length;

  useEffect(() => { setAnswer(''); setFeedback(null); }, [selectedId]);

  function resolve(correct: boolean, message: string) {
    if (!selected || feedback || done.has(selected.id)) return;
    const base = selected.value * 10;
    if (players === 1) {
      award(correct, base, clampRatio(remaining, ROUND_SECONDS * 1000));
      if (!correct && selected.trap) adjust(-base);
    } else setPartyScores((current) => current.map((value, player) => player === currentPlayer ? Math.max(0, value + (correct ? base : selected.trap ? -base : 0)) : value));
    setDone((current) => new Set([...current, selected.id]));
    setFeedback({ correct, message: `${message}${selected.trap && !correct ? ` ${t('Trap penalty: -{points} points.', { points: base })}` : ''}` });
    audio.play(correct ? 'correct' : 'wrong');
  }

  function choose(id: string) {
    if (selectedId || done.has(id) || feedback) return;
    setSelectedId(id); setEndsAt(Date.now() + ROUND_SECONDS * 1000);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!selected || !answer.trim() || feedback) return;
    const correct = isArcadeAnswerCorrect(selected, answer);
    resolve(correct, correct ? t('Correct! +{points} points.', { points: selected.value * 10 }) : t('The answer was {answer}.', { answer: selected.answer }));
  }

  function next() {
    if (!feedback) return;
    if (done.size >= board.length) { audio.play('podium'); return; }
    setSelectedId(null); setAnswer(''); setFeedback(null); setEndsAt(0);
    if (players > 1) setCurrentPlayer((value) => (value + 1) % players);
  }

  function replay() {
    reset(); setSelectedId(null); setDone(new Set()); setAnswer(''); setFeedback(null); setEndsAt(0); setCurrentPlayer(0);
    setPartyScores(Array.from({ length: players }, () => 0)); setBoardVersion((value) => value + 1); onReplay();
  }

  const shownScore = players === 1 ? score : partyScores.reduce((sum, value) => sum + value, 0);
  const categories = [...new Set(board.map((tile) => tile.category))];
  return <GameShell definition={GAME_DEFINITIONS.jeopardy} score={shownScore} streak={streak} seconds={selected ? seconds : null} round={done.size} total={board.length} onExit={onExit} onReplay={replay}>
    {finished ? <div className="arcade-results"><span className="eyebrow">{t('BOARD COMPLETE')}</span><h1>{t('Jeopardy champion!')}</h1><p>{t('You scored {score} points.', { score: shownScore.toLocaleString() })}</p><Button onClick={replay}><Icon name="play" size={17}/>{t('Play again')}</Button></div> : <>
      <div className="arcade-game-heading"><span className="eyebrow">{t('CHOOSE A TILE')}</span><h1>{players > 1 ? `${t('Player')} ${currentPlayer + 1}’s turn` : t('Build your score')}</h1><p>{t('Correct answers add points. Hidden traps subtract points on a miss.')}</p></div>
      {players > 1 && <div className="arcade-party-scores">{partyScores.map((value, player) => <span key={player} className={player === currentPlayer ? 'is-current' : ''}><small>{t('Player')} {player + 1}</small><strong>{value}</strong></span>)}</div>}
      <div className="jeopardy-board">{categories.map((category) => <div className="jeopardy-category" key={category}><h2>{category}</h2>{board.filter((tile) => tile.category === category).map((tile) => <button type="button" key={tile.id} disabled={done.has(tile.id) || Boolean(selectedId)} className={`${done.has(tile.id) ? 'is-done' : ''} ${selectedId === tile.id ? 'is-selected' : ''}`} onClick={() => choose(tile.id)} aria-label={`${category} ${tile.value}`}>{done.has(tile.id) ? <Icon name="check" size={17}/> : tile.value}</button>)}</div>)}</div>
      {selected && <section className="jeopardy-clue"><span className="eyebrow">{selected.category} · {selected.value}</span><h2>{selected.prompt}</h2><form className="arcade-answer-form" onSubmit={submit}><label htmlFor="jeopardy-answer">{t('Your answer')}</label><div><input id="jeopardy-answer" value={answer} onChange={(event) => setAnswer(event.target.value)} autoComplete="off" autoFocus maxLength={120}/><Button type="submit" disabled={!answer.trim() || Boolean(feedback)}>{t('Lock answer')}</Button></div></form></section>}
      <GameFeedback correct={feedback?.correct ?? null} message={feedback?.message ?? ''} onNext={next} last={done.size >= board.length} gameId="jeopardy"/>
    </>}
  </GameShell>;
}
