import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Button, PageTitle } from '../components/UI';
import { ARCADE_GAME_IDS, GAME_DEFINITIONS, arcadeContent } from '../data/arcadeContent';
import { useI18n } from '../i18n/useI18n';
import { ArcadeMascot } from '../components/ArcadeMascot';
import { gameMascot } from '../games/gameVisuals';

export default function GamesPage() {
  const { t } = useI18n();
  const [reactions, setReactions] = useState<Record<string, number>>({});
  const react = (id: string) => setReactions((current) => ({ ...current, [id]: (current[id] ?? 0) + 1 }));
  return <section className="games-page">
    <PageTitle eyebrow="QUIZBLAST ARCADE" title={t('Pick your next game.')} description={t('Seven quick ways to play together. Choose solo, pass the device, or open a live room with a PIN.')} action={<div className="page-title-actions"><Link to="/join"><Button variant="secondary">{t('nav.join')} <Icon name="arrow" size={16}/></Button></Link><Link to="/discover"><Button variant="secondary">{t('Browse quizzes')} <Icon name="arrow" size={16}/></Button></Link></div>}/>
    <div className="arcade-library-meta"><span><strong>7</strong> {t('games')}</span><span><strong>{arcadeContent.words.length}</strong> {t('word cards')}</span><span><strong>{arcadeContent.trivia.length}</strong> {t('trivia cards')}</span></div>
    <div className="arcade-catalog-grid">{ARCADE_GAME_IDS.map((id) => {
      const game = GAME_DEFINITIONS[id];
      return <article className={`arcade-catalog-card arcade-${game.accent} arcade-catalog-${id}`} key={id} onMouseEnter={() => react(id)} onClickCapture={() => react(id)}>
        <ArcadeMascot variant={gameMascot(id)} playKey={reactions[id] ?? 0} className="arcade-catalog-mascot"/>
        <div className="arcade-catalog-icon"><Icon name={game.icon} size={28}/></div>
        <span className="eyebrow">{t(game.eyebrow)}</span><h2>{t(game.title)}</h2><p>{t(game.description)}</p>
        <div className="arcade-card-tags"><span>{t('Solo')}</span><span>{game.live ? t('Live PIN') : t('Pass & play')}</span>{game.party && <span>{t('2–4 players')}</span>}</div>
        <div className="arcade-card-actions"><Link to={`/games/${id}`}><Button>{t('Play')} <Icon name="arrow" size={16}/></Button></Link>{game.live && <Link to={`/games/${id}/host/new`} className="text-action">{t('Host live')}</Link>}{game.live && <Link to={`/games/${id}/play`} className="text-action">{t('Join with PIN')}</Link>}</div>
      </article>;
    })}</div>
    <div className="arcade-library-note"><Icon name="info" size={18}/><p>{t('Live games use the same PIN/QR room system as quizzes. Solo and pass-and-play games work without an account.')}</p></div>
  </section>;
}
