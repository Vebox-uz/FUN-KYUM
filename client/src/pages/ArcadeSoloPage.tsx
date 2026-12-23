import { useMemo, useState, type ComponentType } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { CustomSelect, type SelectOption } from '../components/CustomSelect';
import { Button } from '../components/UI';
import { useI18n } from '../i18n/useI18n';
import {
  ARCADE_LEVELS, ARCADE_TOPICS, GAME_DEFINITIONS, getArcadeItems, isArcadeGameId, isWordItem,
  type ArcadeGameId, type ArcadeLevel, type ArcadeTopic,
} from '../data/arcadeContent';
import { DrawGuessGame } from '../games/DrawGuessGame';
import { HangmanGame } from '../games/HangmanGame';
import { JeopardyGame } from '../games/JeopardyGame';
import { MemoryMatchGame } from '../games/MemoryMatchGame';
import { TrueFalseRushGame } from '../games/TrueFalseRushGame';
import { TugOfWarGame } from '../games/TugOfWarGame';
import { WordScrambleGame } from '../games/WordScrambleGame';
import type { SoloGameProps } from '../games/SoloGameProps';
import { shuffle } from '../games/engine';
import { ArcadeMascot } from '../components/ArcadeMascot';
import { gameMascot, topicMascot } from '../games/gameVisuals';

const GAME_COMPONENTS: Record<ArcadeGameId, ComponentType<SoloGameProps>> = {
  hangman: HangmanGame,
  'word-scramble': WordScrambleGame,
  'memory-match': MemoryMatchGame,
  'tug-of-war': TugOfWarGame,
  'true-false-rush': TrueFalseRushGame,
  'draw-guess': DrawGuessGame,
  jeopardy: JeopardyGame
};
const WORD_GAME_IDS: ArcadeGameId[] = ['hangman', 'word-scramble', 'memory-match', 'draw-guess'];
type LevelFilter = ArcadeLevel | 'all';
type TopicFilter = ArcadeTopic | 'all';

export default function ArcadeSoloPage() {
  const { gameId } = useParams();
  if (!isArcadeGameId(gameId)) return <Navigate to="/games" replace/>;
  return <ArcadeSoloContent key={gameId} gameId={gameId}/>;
}

function ArcadeSoloContent({ gameId }: { gameId: ArcadeGameId }) {
  const { t } = useI18n();
  const levelOptions: ReadonlyArray<SelectOption<LevelFilter>> = [
    { value: 'all', label: t('discover.anyLevel') },
    ...ARCADE_LEVELS.map((value) => ({ value, label: value })),
  ];
  const topicOptions: ReadonlyArray<SelectOption<TopicFilter>> = [
    { value: 'all', label: t('discover.allTopics') },
    ...ARCADE_TOPICS.map((value) => ({ value, label: value })),
  ];
  const definition = GAME_DEFINITIONS[gameId];
  const allItems = getArcadeItems(gameId);
  const wordGame = WORD_GAME_IDS.includes(gameId);
  const [level, setLevel] = useState<ArcadeLevel | 'all'>('all');
  const [topic, setTopic] = useState<ArcadeTopic | 'all'>('all');
  const [playing, setPlaying] = useState(false);
  const [partySize, setPartySize] = useState(1);
  const [runId, setRunId] = useState(0);
  const [reaction, setReaction] = useState(0);
  const sourceItems = useMemo(() => {
    if (!wordGame) return allItems;
    return allItems.filter(isWordItem).filter((item) =>
      (level === 'all' || item.level === level) && (topic === 'all' || item.topic === topic));
  }, [allItems, wordGame, level, topic]);
  // Shuffle once per run, not once per render. Starting or replaying creates a
  // new deck so the opening questions and order change every time.
  const items = useMemo(() => shuffle(sourceItems), [sourceItems, runId]);
  const GameComponent = GAME_COMPONENTS[gameId];
  const start = (players: number) => { setPartySize(players); setRunId((value) => value + 1); setPlaying(true); };

  if (!playing) return <section className={`arcade-setup arcade-${definition.accent}`} onMouseEnter={() => setReaction((value) => value + 1)} onClickCapture={() => setReaction((value) => value + 1)}>
    <Link to="/games" className="back-link"><Icon name="back" size={17}/>{t('All games')}</Link>
    <div className="arcade-setup-hero"><ArcadeMascot variant={wordGame && topic !== 'all' ? topicMascot(topic) : gameMascot(gameId)} playKey={reaction} className="arcade-setup-mascot"/><div className="arcade-setup-icon"><Icon name={definition.icon} size={38}/></div><span className="eyebrow">{t(definition.eyebrow)}</span><h1>{t(definition.title)}</h1><p>{t(definition.description)}</p></div>
    <div className="arcade-rules-card"><h2>{t('How to play')}</h2><p>{t(definition.rules)}</p><span><Icon name="clock" size={16}/>{t('A round takes less than two minutes.')}</span><span><Icon name="trophy" size={16}/>{t('{count} cards in the bank', { count: items.length })}</span></div>
    {wordGame && <div className="arcade-word-filters" aria-label={t('Word filters')}>
      <CustomSelect
        label={t('discover.level')}
        value={level}
        options={levelOptions}
        onChange={setLevel}
        className="filter-select"
      />
      <CustomSelect
        label={t('discover.topic')}
        value={topic}
        options={topicOptions}
        onChange={setTopic}
        className="filter-select"
      />
    </div>}
    {wordGame && items.length === 0 && <p className="form-error" role="alert">{t('No word cards match these filters.')}</p>}
    <div className="arcade-setup-actions"><Button disabled={items.length === 0} onClick={() => start(1)}><Icon name="play" size={17}/>{t('Play solo')}</Button>{definition.party && <div className="arcade-party-picker"><span>{t('Pass & play')}</span><div>{[2, 3, 4].map((count) => <button type="button" key={count} className={partySize === count ? 'is-active' : ''} aria-pressed={partySize === count} onClick={() => setPartySize(count)}>{count}</button>)}<Button variant="secondary" disabled={items.length === 0} onClick={() => start(partySize)}>{t('Start')}</Button></div></div>}{definition.live && <Link to={`/games/${gameId}/host/new`}><Button variant="secondary"><Icon name="users" size={17}/>{t('Host live room')}</Button></Link>}{definition.live && <Link to={`/games/${gameId}/play`} className="text-action">{t('Join with PIN')} <Icon name="arrow" size={16}/></Link>}</div>
    <p className="arcade-muted">{t('No account needed. Progress and scores stay on this device in solo mode.')}</p>
  </section>;

  return <GameComponent key={runId} items={items} partySize={partySize} onExit={() => setPlaying(false)} onReplay={() => setRunId((value) => value + 1)}/>;
}
