import { Icon } from '../components/Icon';
import { Button } from '../components/UI';
import { useI18n } from '../i18n/useI18n';
import { ArcadeMascot, type ArcadeMascotVariant } from '../components/ArcadeMascot';
import type { ArcadeGameId } from '../data/arcadeContent';
import { gameMascot, MISTAKE_KEYS } from './gameVisuals';

export function GameFeedback({ correct, message, onNext, last = false, gameId, mascotVariant }: { correct: boolean | null; message: string; onNext?: () => void; last?: boolean; gameId: ArcadeGameId; mascotVariant?: ArcadeMascotVariant }) {
  const { t } = useI18n();
  if (correct === null) return null;
  return <div className={`arcade-feedback arcade-feedback-${gameId} ${correct ? 'is-correct' : 'is-wrong'}`} role="status">
    <ArcadeMascot variant={mascotVariant ?? (correct ? 'starfish' : gameMascot(gameId))} playKey={1} className="arcade-feedback-mascot"/>
    <span className="arcade-feedback-mark"><Icon name={correct ? 'check' : 'close'} size={20}/></span>
    <div><strong>{correct ? t('Nice work!') : t(MISTAKE_KEYS[gameId])}</strong><p>{message}{!correct && ` ${t('mistake.encouragement')}`}</p></div>
    {onNext && <Button type="button" onClick={onNext}>{last ? t('See results') : t('Next round')} <Icon name="arrow" size={16}/></Button>}
  </div>;
}
