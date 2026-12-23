import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Icon } from '../components/Icon';
import { Button } from '../components/UI';
import { audio } from '../lib/audio';
import { useI18n } from '../i18n/useI18n';
import { GAME_DEFINITIONS, isWordItem } from '../data/arcadeContent';
import { GameShell } from './GameShell';
import { GameFeedback } from './GameFeedback';
import { createMemoryDeck } from './engine';
import { useScore } from './useScore';
import type { SoloGameProps } from './SoloGameProps';

export function MemoryMatchGame({ items, partySize = 1, onExit, onReplay }: SoloGameProps) {
  const { t } = useI18n();
  const words = useMemo(() => items.filter(isWordItem), [items]);
  const players = Math.max(1, Math.min(4, partySize));
  const [deckVersion, setDeckVersion] = useState(0);
  const deck = useMemo(() => createMemoryDeck(words, 6), [words, deckVersion]);
  const [flipped, setFlipped] = useState<string[]>([]);
  const [matched, setMatched] = useState<Set<string>>(new Set());
  const [currentPlayer, setCurrentPlayer] = useState(0);
  const [wrongMatch, setWrongMatch] = useState(false);
  const [partyScores, setPartyScores] = useState<number[]>(() => Array.from({ length: players }, () => 0));
  const { score, award, reset } = useScore();
  const pairCount = deck.length / 2;
  const finished = pairCount > 0 && matched.size === pairCount;

  useEffect(() => {
    if (flipped.length !== 2) return;
    const first = deck.find((card) => card.id === flipped[0]);
    const second = deck.find((card) => card.id === flipped[1]);
    if (!first || !second) { setFlipped([]); return; }
    if (first.pairId === second.pairId) {
      setWrongMatch(false);
      setMatched((current) => new Set([...current, first.pairId]));
      if (players === 1) award(true, 500); else setPartyScores((current) => current.map((value, index) => index === currentPlayer ? value + 1 : value));
      setFlipped([]); audio.play('correct');
      return;
    }
    audio.play('wrong');
    setWrongMatch(true);
    const timer = window.setTimeout(() => {
      setFlipped([]);
      setWrongMatch(false);
      if (players > 1) setCurrentPlayer((value) => (value + 1) % players);
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [flipped, deck, players, currentPlayer, award]);

  function flip(id: string) {
    if (finished || flipped.length >= 2 || flipped.includes(id)) return;
    setWrongMatch(false);
    const card = deck.find((item) => item.id === id);
    if (!card || matched.has(card.pairId)) return;
    setFlipped((current) => [...current, id]);
  }

  function replay() {
    reset(); setFlipped([]); setMatched(new Set()); setWrongMatch(false); setCurrentPlayer(0); setPartyScores(Array.from({ length: players }, () => 0)); setDeckVersion((value) => value + 1); onReplay();
  }

  const playerName = (index: number) => players === 1 ? t('You') : `${t('Player')} ${index + 1}`;
  const leader = players === 1 ? score : Math.max(...partyScores);

  return <GameShell definition={GAME_DEFINITIONS['memory-match']} score={leader} seconds={null} onExit={onExit} onReplay={replay}>
    {finished ? <div className="arcade-results"><span className="eyebrow">{t('ROUND COMPLETE')}</span><h1>{t('All pairs found!')}</h1><div className="arcade-party-scores">{partyScores.map((value, index) => <span key={index}><small>{playerName(index)}</small><strong>{players === 1 ? score : value}</strong></span>)}</div><Button onClick={replay}><Icon name="play" size={17}/>{t('Play again')}</Button></div> : <>
      <div className="arcade-game-heading"><span className="eyebrow">{t('MEMORY MATCH')}</span><h1>{players === 1 ? t('Find all the pairs') : `${playerName(currentPlayer)}’s turn`}</h1><p>{t('Flip two cards. Matching words stay face up.')}</p></div>
      <div className="arcade-party-scores">{Array.from({ length: players }, (_, index) => <span key={index} className={index === currentPlayer && players > 1 ? 'is-current' : ''}><small>{playerName(index)}</small><strong>{players === 1 ? score : partyScores[index]}</strong></span>)}</div>
      <div className="memory-grid" style={{ '--memory-pairs': pairCount } as CSSProperties}>{deck.map((card, index) => {
        const faceUp = matched.has(card.pairId) || flipped.includes(card.id);
        return <button type="button" key={card.id} className={`memory-card ${faceUp ? 'is-flipped' : ''} ${matched.has(card.pairId) ? 'is-matched' : ''}`} onClick={() => flip(card.id)} disabled={faceUp || flipped.length >= 2} aria-label={faceUp ? `${t('Card')} ${index + 1}: ${card.label}` : `${t('Card')} ${index + 1}`}>
          <span aria-hidden="true">{faceUp ? card.label : '?'}</span>
        </button>;
      })}</div>
      {wrongMatch && <GameFeedback correct={false} message={t('solo.wrong')} gameId="memory-match"/>}
      <p className="arcade-muted">{t('Pairs found')}: {matched.size} / {pairCount}</p>
    </>}
  </GameShell>;
}
