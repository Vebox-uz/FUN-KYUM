import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { Button } from '../components/UI';
import { audio } from '../lib/audio';
import { useI18n } from '../i18n/useI18n';
import { GAME_DEFINITIONS, isTriviaItem } from '../data/arcadeContent';
import { GameFeedback } from './GameFeedback';
import { GameShell } from './GameShell';
import { isArcadeAnswerCorrect } from './engine';
import { useGameTimer } from './useGameTimer';
import { useScore } from './useScore';
import type { SoloGameProps } from './SoloGameProps';

const RUSH_SECONDS = 60;

export function TrueFalseRushGame({ items, onExit, onReplay }: SoloGameProps) {
  const { t } = useI18n();
  const rounds = items.filter(isTriviaItem).slice(0, 12);
  const [index, setIndex] = useState(0);
  const [endsAt, setEndsAt] = useState(() => Date.now() + RUSH_SECONDS * 1000);
  const [feedback, setFeedback] = useState<{ correct: boolean; message: string } | null>(null);
  const [finished, setFinished] = useState(false);
  const advanceTimer = useRef<number | null>(null);
  const pointerStart = useRef<number | null>(null);
  const { score, streak, award, reset } = useScore();
  const item = rounds[index];
  const { seconds } = useGameTimer(endsAt, 0, () => { setFinished(true); audio.play('podium'); });

  useEffect(() => () => { if (advanceTimer.current !== null) window.clearTimeout(advanceTimer.current); }, []);

  function advance() {
    if (advanceTimer.current !== null) window.clearTimeout(advanceTimer.current);
    advanceTimer.current = null;
    if (index + 1 >= rounds.length) { setFinished(true); audio.play('podium'); return; }
    setIndex((value) => value + 1); setFeedback(null);
  }

  function answer(value: boolean) {
    if (!item || feedback || finished) return;
    const correct = isArcadeAnswerCorrect(item, value, true);
    award(correct, 750);
    setFeedback({ correct, message: correct ? t('Correct! Keep the streak going.') : t('The statement was {answer}.', { answer: item.isTrue ? t('True') : t('False') }) });
    audio.play(correct ? (streak >= 2 ? 'streak' : 'correct') : 'wrong');
    advanceTimer.current = window.setTimeout(advance, 800);
  }

  function replay() {
    if (advanceTimer.current !== null) window.clearTimeout(advanceTimer.current);
    advanceTimer.current = null; reset(); setIndex(0); setFeedback(null); setFinished(false); setEndsAt(Date.now() + RUSH_SECONDS * 1000); onReplay();
  }

  if (!item || !('statement' in item)) return <p role="alert">{t('No true or false cards are available.')}</p>;
  return <GameShell definition={GAME_DEFINITIONS['true-false-rush']} score={score} streak={streak} seconds={seconds} round={index + 1} total={rounds.length} onExit={onExit} onReplay={replay}>
    {finished ? <div className="arcade-results"><span className="eyebrow">{t('TIME’S UP')}</span><h1>{t('Rush complete!')}</h1><p>{t('You scored {score} points.', { score: score.toLocaleString() })}</p><Button onClick={replay}><Icon name="play" size={17}/>{t('Play again')}</Button></div> : <>
      <div className="arcade-game-heading"><span className="eyebrow">{item.category}</span><h1>{t('True or false?')}</h1><p>{t('Swipe right for true, left for false — or use the buttons.')}</p></div>
      <div className="rush-statement" onPointerDown={(event) => { pointerStart.current = event.clientX; }} onPointerUp={(event) => { if (pointerStart.current !== null && Math.abs(event.clientX - pointerStart.current) > 50) answer(event.clientX > pointerStart.current); pointerStart.current = null; }} onKeyDown={(event) => { if (event.key === 'ArrowRight') answer(true); if (event.key === 'ArrowLeft') answer(false); }} tabIndex={0} role="group" aria-label={t('True or false statement')}>
        <span className="eyebrow">{t('STATEMENT')}</span><p>{item.statement}</p><small>{t('Swipe or use arrow keys')}</small>
      </div>
      <div className="rush-actions"><Button type="button" variant="secondary" onClick={() => answer(false)} disabled={Boolean(feedback)}><Icon name="close" size={18}/>{t('False')}</Button><Button type="button" onClick={() => answer(true)} disabled={Boolean(feedback)}><Icon name="check" size={18}/>{t('True')}</Button></div>
      <GameFeedback correct={feedback?.correct ?? null} message={feedback?.message ?? ''} onNext={advance} last={index + 1 >= rounds.length} gameId="true-false-rush"/>
    </>}
  </GameShell>;
}
