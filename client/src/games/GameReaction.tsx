import { ArcadeMascot, type ArcadeMascotVariant } from '../components/ArcadeMascot';
import { Icon } from '../components/Icon';
import { GAME_DEFINITIONS, type ArcadeGameId } from '../data/arcadeContent';
import { gameMascot } from './gameVisuals';

/** A short, non-looping celebration triggered by a game interaction. */
export function GameReaction({ gameId, mascotVariant }: { gameId: ArcadeGameId; mascotVariant?: ArcadeMascotVariant }) {
  const definition = GAME_DEFINITIONS[gameId];
  return <div className={`arcade-reaction arcade-reaction-${gameId}`} aria-hidden="true">
    <span className="arcade-reaction-spark arcade-reaction-spark-a">✦</span>
    <span className="arcade-reaction-spark arcade-reaction-spark-b">✧</span>
    <ArcadeMascot variant={mascotVariant ?? gameMascot(gameId)} playKey={1} className="arcade-reaction-mascot"/>
    <span className="arcade-reaction-icon"><Icon name={definition.icon} size={22}/></span>
  </div>;
}
