import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { Button } from '../components/UI';
import { audio } from '../lib/audio';
import { useI18n } from '../i18n/useI18n';
import { GAME_DEFINITIONS, isTriviaItem } from '../data/arcadeContent';
import { GameFeedback } from './GameFeedback';
import { GameShell } from './GameShell';
import { clampRatio } from './engine';
import { useGameTimer } from './useGameTimer';
import { useScore } from './useScore';
import type { SoloGameProps } from './SoloGameProps';

const ROUND_SECONDS = 20;

export function TugOfWarGame({ items, partySize = 1, onExit, onReplay }: SoloGameProps) {
  const { t } = useI18n();
  const rounds = items.filter(isTriviaItem).slice(0, 8);
  const isParty = partySize > 1;
  const [index, setIndex] = useState(0);
  const [endsAt, setEndsAt] = useState(0);
  const [feedback, setFeedback] = useState<{ correct: boolean; message: string } | null>(null);
  const [finished, setFinished] = useState(false);
  const [teamScores, setTeamScores] = useState<[number, number]>([0, 0]);
  const { score, streak, award, reset } = useScore();
  const item = rounds[index];
  const currentTeam = index % 2;
  const { remaining } = useGameTimer(endsAt, 0, () => resolve(false, t('Time is up. The answer was {answer}.', { answer: item?.isTrue ? t('True') : t('False') })));

  useEffect(() => { setFeedback(null); setFinished(false); setEndsAt(Date.now() + ROUND_SECONDS * 1000); }, [index]);

  function resolve(correct: boolean, message: string) {
    if (feedback || finished || !item) return;
    if (isParty) {
      if (correct) setTeamScores((current) => current.map((value, team) => team === currentTeam ? value + 1 : value) as [number, number]);
    } else award(correct, 1000, clampRatio(remaining, ROUND_SECONDS * 1000));
    setFeedback({ correct, message }); audio.play(correct ? 'correct' : 'wrong');
  }

  function answer(value: boolean) {
    if (!item || feedback || finished) return;
    const correct = value === item.isTrue;
    const answerLabel = item.isTrue ? t('True') : t('False');
    resolve(correct, correct ? t('Correct! {answer} is right.', { answer: answerLabel }) : t('The statement was {answer}.', { answer: answerLabel }));
  }

  function next() {
    if (!feedback) return;
    if (index + 1 >= rounds.length) { setFinished(true); audio.play('podium'); return; }
    setIndex((value) => value + 1);
  }

  if (!item) return <p role="alert">{t('No trivia cards are available.')}</p>;
  const total = teamScores[0] + teamScores[1];
  const ropePosition = total ? (teamScores[0] / total) * 100 : 50;
  function replay() {
    reset(); setIndex(0); setFeedback(null); setFinished(false); setTeamScores([0, 0]); setEndsAt(Date.now() + ROUND_SECONDS * 1000); onReplay();
  }

  const shownScore = isParty ? total : score;

  return <GameShell definition={GAME_DEFINITIONS['tug-of-war']} score={shownScore} streak={streak} seconds={Math.ceil(remaining / 1000)} round={index + 1} total={rounds.length} onExit={onExit} onReplay={replay}>
    {finished ? <div className="arcade-results"><span className="eyebrow">{t('ROUND COMPLETE')}</span><h1>{isParty ? (teamScores[0] === teamScores[1] ? t('It’s a tie!') : teamScores[0] > teamScores[1] ? t('Team Coral wins!') : t('Team Teal wins!')) : t('Team pulled!')}</h1><p>{isParty ? `${t('Coral')}: ${teamScores[0]} · ${t('Teal')}: ${teamScores[1]}` : t('You scored {score} points.', { score: score.toLocaleString() })}</p><Button onClick={replay}><Icon name="play" size={17}/>{t('Play again')}</Button></div> : <>
      <div className="arcade-game-heading"><span className="eyebrow">{item.category}</span><h1>{isParty ? `${currentTeam === 0 ? t('Team Coral') : t('Team Teal')}, your turn` : t('Pull your team forward')}</h1><p>{item.statement}</p></div>
      <div className="tug-scoreboard"><span className={currentTeam === 0 && isParty ? 'is-current' : ''}><small>{t('Coral')}</small><strong>{isParty ? teamScores[0] : score}</strong></span><div className="tug-rope" aria-label={t('Tug of war rope')}><i style={{ left: `${ropePosition}%` }}/></div><span className={currentTeam === 1 && isParty ? 'is-current' : ''}><small>{t('Teal')}</small><strong>{isParty ? teamScores[1] : '—'}</strong></span></div>
      <div className="rush-actions"><Button type="button" variant="secondary" disabled={Boolean(feedback)} onClick={() => answer(false)}><Icon name="close" size={18}/>{t('False')}</Button><Button type="button" disabled={Boolean(feedback)} onClick={() => answer(true)}><Icon name="check" size={18}/>{t('True')}</Button></div>
      <GameFeedback correct={feedback?.correct ?? null} message={feedback?.message ?? ''} onNext={next} last={index + 1 >= rounds.length} gameId="tug-of-war"/>
    </>}
  </GameShell>;
}
