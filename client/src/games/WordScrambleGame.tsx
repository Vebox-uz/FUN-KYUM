import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon';
import { Button } from '../components/UI';
import { audio } from '../lib/audio';
import { useI18n } from '../i18n/useI18n';
import { GAME_DEFINITIONS, isWordItem } from '../data/arcadeContent';
import { GameFeedback } from './GameFeedback';
import { GameShell } from './GameShell';
import { clampRatio, isArcadeAnswerCorrect, scrambleWord } from './engine';
import { useGameTimer } from './useGameTimer';
import { useScore } from './useScore';
import { topicMascot } from './gameVisuals';
import type { SoloGameProps } from './SoloGameProps';

const ROUND_SECONDS = 20;

export function WordScrambleGame({ items, onExit, onReplay }: SoloGameProps) {
  const { t } = useI18n();
  const rounds = items.filter(isWordItem).slice(0, 8);
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState('');
  const [endsAt, setEndsAt] = useState(0);
  const [feedback, setFeedback] = useState<{ correct: boolean; message: string } | null>(null);
  const [finished, setFinished] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [scrambleVersion, setScrambleVersion] = useState(0);
  const { score, streak, award, reset } = useScore();
  const item = rounds[index];
  const scrambled = useMemo(() => item && 'word' in item ? scrambleWord(item.word) : '', [item, scrambleVersion]);
  const { remaining } = useGameTimer(endsAt, 0, () => resolve(false, t('Time is up. The word was {word}.', { word: item?.word ?? '' })));

  useEffect(() => { setAnswer(''); setFeedback(null); setFinished(false); setShowHint(false); setEndsAt(Date.now() + ROUND_SECONDS * 1000); }, [index]);

  function resolve(correct: boolean, message: string) {
    if (feedback || finished) return;
    award(correct, 1000, clampRatio(remaining, ROUND_SECONDS * 1000));
    setFeedback({ correct, message }); audio.play(correct ? 'correct' : 'wrong');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!item || !answer.trim() || feedback) return;
    const correct = isArcadeAnswerCorrect(item, answer);
    resolve(correct, correct ? t('Correct! The word was {word}.', { word: item.word }) : t('The word was {word}.', { word: item.word }));
  }

  function next() {
    if (!feedback) return;
    if (index + 1 >= rounds.length) { setFinished(true); audio.play('podium'); return; }
    setIndex((value) => value + 1);
  }

  function replay() {
    reset(); setIndex(0); setAnswer(''); setFeedback(null); setFinished(false); setShowHint(false); setScrambleVersion((value) => value + 1); setEndsAt(Date.now() + ROUND_SECONDS * 1000); onReplay();
  }

  if (!item || !('word' in item)) return <p role="alert">{t('No word cards are available.')}</p>;
  return <GameShell definition={GAME_DEFINITIONS['word-scramble']} score={score} streak={streak} seconds={Math.ceil(remaining / 1000)} round={index + 1} total={rounds.length} onExit={onExit} onReplay={replay} mascotVariant={topicMascot(item.topic)}>
    {finished ? <div className="arcade-results"><span className="eyebrow">{t('ROUND COMPLETE')}</span><h1>{t('Scramble mastered!')}</h1><p>{t('You scored {score} points.', { score: score.toLocaleString() })}</p><Button onClick={replay}><Icon name="play" size={17}/>{t('Play again')}</Button></div> : <>
      <div className="arcade-game-heading"><span className="eyebrow">{item.topic} · {item.level}</span><h1>{t('Unscramble the word')}</h1><p>{t('Type the original word before time runs out.')}</p></div>
      <div className="scramble-card"><span>{t('Scrambled letters')}</span><strong>{scrambled.split('').join(' ')}</strong><button type="button" className="text-action" onClick={() => setShowHint((value) => !value)}><Icon name="info" size={16}/>{showHint ? t('Hide hint') : t('Show hint')}</button>{showHint && <p>{item.hint}</p>}</div>
      <form className="arcade-answer-form" onSubmit={submit}><label htmlFor="scramble-answer">{t('Your answer')}</label><div><input id="scramble-answer" value={answer} onChange={(event) => setAnswer(event.target.value)} autoComplete="off" autoFocus maxLength={80}/><Button type="submit" disabled={!answer.trim() || Boolean(feedback)}>{t('Check answer')}</Button></div></form>
      <GameFeedback correct={feedback?.correct ?? null} message={feedback?.message ?? ''} onNext={next} last={index + 1 >= rounds.length} gameId="word-scramble" mascotVariant={topicMascot(item.topic)}/>
    </>}
  </GameShell>;
}
