import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import useSWR from 'swr';
import { ServerWakeNotice } from '../components/NetworkBoundary';
import { BrandMark, Icon } from '../components/Icon';
import { Button, QuizCard, SkeletonCard } from '../components/UI';
import { ScanModal } from '../components/ScanModal';
import { useI18n } from '../i18n/useI18n';
import { api } from '../lib/api';
import { loadSeedQuizzes } from '../data/seedLibrary';
import type { ApiList, Quiz } from '../types';

export default function LandingPage() {
  const [pin, setPin] = useState('');
  const [scanOpen, setScanOpen] = useState(false);
  const navigate = useNavigate();
  const { t } = useI18n();
  const { data } = useSWR<ApiList<Quiz>>('/quizzes?sort=popular&limit=4', async () => {
    try { return await api.quizzes('?sort=popular&limit=4'); }
    catch { return { items: (await loadSeedQuizzes()).slice(0, 4), nextCursor: null }; }
  }, { revalidateOnFocus: true });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const clean = pin.replace(/\D/g, '').slice(0, 6);
    if (clean.length === 6) navigate(`/join/${clean}`);
  };
  return <>
    <ServerWakeNotice/>
    <section className="hero-section">
      <div className="hero-copy"><div className="hero-kicker"><span className="kicker-mark"><BrandMark size={19}/></span> {t('THE ROOM IS YOURS')} <span className="kicker-line"/></div>
        <h1>{t('Less lecture.')}<br/><span>{t('More “wait,')}</span><br/><em>{t('what was that?”')}</em></h1>
        <p>{t('Make a quiz, throw it on the big screen, and let everyone jump in. No downloads. No awkward warm-up.')}</p>
        <div className="hero-actions"><Link to="/discover"><Button>{t('Explore quizzes')} <Icon name="arrow"/></Button></Link><Link to="/join"><Button variant="secondary">{t('nav.join')} <Icon name="arrow" size={16}/></Button></Link><Link to="/create" className="text-action">{t('Build your own')} <Icon name="arrow" size={16}/></Link></div>
        <div className="hero-proof"><div className="proof-dots"><i/><i/><i/><i/></div><span><strong>{t('One room.')}</strong> {t('Everyone in.')}</span><span className="proof-rule"/><span>{t('No account to play')}</span></div>
      </div>
      <div className="hero-visual" aria-label={t('Join a QuizBlast game')}>
        <div className="hero-sticker sticker-left">{t('MAKE SOME')}<br/>{t('NOISE')} <span>↗</span></div>
        <div className="play-card-shadow"/><div className="play-card">
          <div className="play-card-top"><span className="live-dot"/> {t('LIVE ROOM')} <span className="card-wave">〰</span></div>
          <div className="play-card-title">{t('Ready when')}<br/>{t('you are.')}</div>
          <div className="mini-answers"><span className="mini-option coral"><i>▲</i></span><span className="mini-option teal"><i>◆</i></span><span className="mini-option yellow"><i>●</i></span><span className="mini-option blue"><i>■</i></span></div>
          <form className="join-form" onSubmit={submit}><label htmlFor="home-pin">{t('ENTER GAME PIN')}</label><div className="pin-input-wrap"><input id="home-pin" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" placeholder={t('6-digit code')} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))}/><button type="submit" aria-label={t('Join game')} disabled={pin.length !== 6}><Icon name="arrow"/></button></div><span className="join-hint">{t('Got a code? Your seat is waiting.')}</span>
            <button type="button" className="hero-scan-button" onClick={() => setScanOpen(true)}><Icon name="qr" size={16}/> {t('join.scan')}</button>
            <Link to="/join" className="hero-join-page-link">{t('nav.join')} <Icon name="arrow" size={14}/></Link>
          </form>
        </div>
        <div className="hero-sticker sticker-right"><span className="sticker-spark">✳</span> {t('GOOD')}<br/>{t('ENERGY')}</div>
        <div className="visual-caption"><span>01</span> {t('A better kind of pop quiz')} <span className="caption-dot"/></div>
      </div>
    </section>
    <ScanModal
      open={scanOpen}
      onClose={() => setScanOpen(false)}
      onDetected={(found) => { setScanOpen(false); navigate(`/join/${found}`); }}
    />
    <section className="quick-strip" aria-label={t('How it works')}><div><span className="strip-number">01</span><strong>{t('Pick a quiz')}</strong><span>{t('Find one or make your own.')}</span></div><div><span className="strip-number">02</span><strong>{t('Share the PIN')}</strong><span>{t('One big screen, every phone.')}</span></div><div><span className="strip-number">03</span><strong>{t('Let the room play')}</strong><span>{t('Fast, fair, and a little loud.')}</span></div><Link to="/discover" className="strip-link">{t('See how fun gets made')} <Icon name="arrow" size={17}/></Link></section>
    <section className="featured-section"><div className="section-heading"><div><p className="eyebrow">{t('A GOOD PLACE TO START')}</p><h2>{t('Fresh questions.')}<br/><span>{t('Bright minds.')}</span></h2></div><Link className="text-action" to="/discover">{t('Browse the library')} <Icon name="arrow"/></Link></div>
      <div className="quiz-grid">{data?.items.slice(0, 4).map((quiz) => <QuizCard key={quiz.id} quiz={quiz}/>)}{!data && [0, 1, 2, 3].map((item) => <SkeletonCard key={item}/>)}</div>
    </section>
    <section className="homework-banner" aria-labelledby="homework-heading">
      <div className="homework-banner-copy">
        <p className="eyebrow">{t('landing.homeworkEyebrow')}</p>
        <h2 id="homework-heading">{t('landing.homeworkTitle')}</h2>
        <p>{t('landing.homeworkBody')}</p>
        <Link to="/discover"><Button variant="secondary">{t('landing.homeworkCta')} <Icon name="arrow"/></Button></Link>
      </div>
      <div className="homework-banner-art" aria-hidden="true">
        <span className="hw-card hw-card-1"><Icon name="book" size={22}/><i>01</i></span>
        <span className="hw-card hw-card-2"><Icon name="timer" size={22}/><i>∞</i></span>
        <span className="hw-card hw-card-3"><Icon name="check" size={22}/><i>✓</i></span>
      </div>
    </section>
    <section className="home-cta"><div className="cta-shape" aria-hidden="true">✳</div><div><p className="eyebrow">{t('YOUR TURN TO HOST')}</p><h2>{t('Make a moment')}<br/>{t('out of a question.')}</h2><p>{t('Build a round that gets your people talking, guessing, and cheering for the next one.')}</p><Link to="/create"><Button>{t('Start creating')} <Icon name="arrow"/></Button></Link></div><div className="cta-stamp"><span>{t('NO')}<br/>{t('SIGN-UP')}<br/>{t('TO PLAY')}</span><Icon name="spark" size={18}/></div></section>
    <section className="home-stats"><div><strong>04</strong><span>{t('ways to play')}</span></div><div><strong>06</strong><span>{t('question styles')}</span></div><div><strong>∞</strong><span>{t('good guesses')}</span></div><p>{t('Competition is optional.')}<br/>{t('Curiosity isn’t.')}</p></section>
  </>;
}
