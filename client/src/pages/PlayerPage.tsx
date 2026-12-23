import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { Socket } from 'socket.io-client';
import { useGame } from '../state/game';
import { clearLiveSession, createLiveSocket, emitAck, readLiveSession, saveLiveSession } from '../lib/socket';
import { validateNickname } from '../lib/gameRules';
import { audio } from '../lib/audio';
import { Countdown, Button, OptionBadge, StatusBanner } from '../components/UI';
import { CelebrationBurst } from '../components/Celebration';
import { ProgressiveImage } from '../components/Media';
import { Icon, BrandMark } from '../components/Icon';
import { AutoPill } from '../components/AutoPill';
import { Loader3D } from '../components/Loader';
import { avatarThumbSrc, PLAYER_AVATARS, randomAvatarId } from '../data/avatars';
import type { MessageKey } from '../i18n/en';
import { useI18n } from '../i18n/useI18n';
import type { AnswerValue } from '../types';

export default function PlayerPage() {
  const { pin = '' } = useParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const [nickname, setNickname] = useState(readLiveSession()?.nickname ?? '');
  const [avatar, setAvatar] = useState(() => readLiveSession()?.avatar ?? randomAvatarId());
  const [connected, setConnected] = useState(false);
  const [hasConnected, setHasConnected] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  const [number, setNumber] = useState('');
  const [burstKey, setBurstKey] = useState(0);
  const [podiumBurst, setPodiumBurst] = useState(0);
  const [resuming, setResuming] = useState(() => {
    const existing = readLiveSession();
    return Boolean(existing && existing.role === 'player' && existing.pin === pin);
  });
  const socketRef = useRef<Socket | null>(null);
  const game = useGame();
  const session = readLiveSession();

  useEffect(() => {
    const currentSession = readLiveSession();
    const roomMatch = Boolean(currentSession && currentSession.role === 'player' && currentSession.pin === pin);
    if (roomMatch && currentSession) {
      setResuming(true);
      const state = useGame.getState();
      if (state.pin !== pin) {
        useGame.getState().reset();
      }
      useGame.getState().set({ pin, roomId: currentSession.roomId, nickname: currentSession.nickname ?? '', myAvatar: currentSession.avatar ?? null });
    } else {
      setResuming(false);
      useGame.getState().reset();
    }
    const live = createLiveSocket({ resume: roomMatch, role: 'player', pin });
    socketRef.current = live.socket;
    live.onConnection((isConnected, errMsg) => {
      setConnected(isConnected);
      if (isConnected) { setHasConnected(true); setConnectError(null); }
      else if (errMsg) setConnectError(errMsg);
    });
    return () => {
      live.disconnect();
      socketRef.current = null;
      const finalPhase = useGame.getState().phase;
      if (finalPhase === 'podium' || finalPhase === 'closed') {
        useGame.getState().reset();
      }
    };
  }, [pin]);

  useEffect(() => {
    if (!resuming) return;
    if (game.playerId || game.phase === 'closed' || game.phase === 'podium') {
      setResuming(false);
    }
  }, [resuming, game.playerId, game.phase]);

  useEffect(() => {
    setSelected([]);
    setTyped('');
    setNumber('');
  }, [game.questionIndex]);

  useEffect(() => {
    if (game.phase === 'lobby') audio.startMusic('lobby');
    else if (game.phase === 'question') audio.startMusic('question');
    else audio.stopMusic();
    if (game.phase === 'results') {
      if (game.wasCorrect) {
        audio.play(game.streak >= 3 ? 'streak' : 'correct');
        navigator.vibrate?.(game.streak >= 3 ? [30, 40, 50] : 35);
        setBurstKey((n) => n + 1);
      } else {
        audio.play('wrong');
      }
    }
    if (game.phase === 'podium') {
      audio.play('podium');
      setPodiumBurst((n) => n + 1);
    }
    return () => audio.stopMusic();
  }, [game.phase, game.wasCorrect, game.questionIndex]);

  const join = async (event: React.FormEvent) => {
    event.preventDefault();
    const checkedNickname = validateNickname(nickname);
    if (checkedNickname.error) { setError(checkedNickname.error); return; }
    const clean = checkedNickname.value;
    const socket = socketRef.current;
    if (!socket?.connected) { setError(t('Still connecting to the game server. Try again in a moment.')); return; }
    setJoining(true); setError('');
    try {
      const result = await emitAck<{ roomId: string; playerId: string; rejoinToken: string; title: string; coverImageUrl?: string; coverThumbUrl?: string }>(socket, 'player:join', { pin, nickname: clean, avatar });
      saveLiveSession({ role: 'player', pin, roomId: result.roomId, token: result.rejoinToken, nickname: clean, avatar });
      useGame.getState().set({ phase: 'lobby', pin, roomId: result.roomId, nickname: clean, playerId: result.playerId, title: result.title, coverImageUrl: result.coverImageUrl ?? null, coverThumbUrl: result.coverThumbUrl ?? null, myAvatar: avatar, error: null });
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('Could not join this game.')); }
    finally { setJoining(false); }
  };

  const answer = async (value: AnswerValue) => {
    const socket = socketRef.current; if (!socket || game.answered || !game.question) return;
    useGame.getState().set({ answered: true, myAnswer: value });
    try { await emitAck(socket, 'player:answer', { answer: value }); navigator.vibrate?.(20); }
    catch (cause) { useGame.getState().set({ answered: false, error: cause instanceof Error ? cause.message : t('Answer did not send.') }); }
  };
  const submitTyped = () => { if (typed.trim()) void answer(typed.trim()); };
  const submitNumber = () => { const value = Number(number); if (number !== '' && Number.isFinite(value)) void answer(value); };
  const toggleOption = (id: string) => setSelected((values) => values.includes(id) ? values.filter((value) => value !== id) : [...values, id]);
  const submitMulti = () => { if (selected.length) void answer(selected); };
  const leave = async () => {
    clearLiveSession();
    const socket = socketRef.current;
    if (socket?.connected) {
      await Promise.race([
        emitAck(socket, 'player:leave', {}).catch(() => undefined),
        new Promise((resolve) => window.setTimeout(resolve, 600))
      ]);
    }
    useGame.getState().reset();
    navigate('/', { replace: true });
  };

  const resetAndExit = () => {
    clearLiveSession();
    useGame.getState().reset();
  };

  const connectionMessage = connectError
    ? `Unable to reach the game server (${connectError}). Retrying…`
    : hasConnected
      ? t('Connection interrupted, reconnecting automatically.')
      : t('Connecting to the game server…');

  // Always show the final podium or closed notice even after clearLiveSession() removes sessionStorage.
  if (game.phase === 'closed') {
    return (
      <section className="player-join">
        <Link className="game-brand" to="/" onClick={resetAndExit}><BrandMark size={29}/> {t('quizblast')}</Link>
        <div className="player-podium">
          <span className="eyebrow">{t('ROOM CLOSED')}</span>
          <h1>{t('This round has wrapped up.')}</h1>
          <p>{game.error || 'Your host ended the game.'}</p>
          <Link to="/" onClick={resetAndExit}><Button>{t('Back to QuizBlast')}</Button></Link>
        </div>
      </section>
    );
  }

  if (game.phase === 'podium') {
    return (
      <section className="player-game">
        <CelebrationBurst trigger={podiumBurst} variant="podium" label={`${ordinal(game.rank)} place!`} />
        <header className="player-game-top"><Link className="game-brand" to="/" onClick={resetAndExit} aria-label={t('QuizBlast home')}><BrandMark size={29}/><span>{t('quizblast')}</span></Link><div/><Link className="leave-game" to="/" onClick={resetAndExit}>{t('Home')} <Icon name="close" size={16}/></Link></header>
        <div className="player-podium"><div className="podium-burst">✳</div><span className="eyebrow">{t('ROUND COMPLETE')}</span><h1>{t('What a finish.')}</h1><p>{t('You landed')} <strong>{ordinal(game.rank)}</strong> {t('with')} <strong>{game.score.toLocaleString()} {t('points.')}</strong></p><Link to="/discover" onClick={resetAndExit}><Button>{t('Find another round')} <Icon name="arrow"/></Button></Link></div>
      </section>
    );
  }

  if (resuming && !game.playerId) {
    return (
      <section className="player-join">
        <Link className="game-brand" to="/"><BrandMark size={29}/> {t('quizblast')}</Link>
        <StatusBanner online={connected} message={connectionMessage}/>
        <div className="player-join-card player-resuming">
          <span className="eyebrow">{t('ROOM')} {pin}</span>
          <h1>{t('Rejoining')}<br/><em>{t('your seat…')}</em></h1>
          <p>{t('Restoring your game state as')} <strong>{game.nickname || session?.nickname || 'player'}</strong>.</p>
          <Loader3D variant="ring" size={46} label={t('Rejoining your seat')} />
          {game.error && <p className="form-error" role="alert">{game.error}</p>}
          <Button variant="secondary" onClick={() => { clearLiveSession(); useGame.getState().reset(); setResuming(false); }}>{t('Join with a new name')}</Button>
        </div>
      </section>
    );
  }

  if (!session || session.role !== 'player' || session.pin !== pin || !game.playerId) return <section className="player-join"><Link className="game-brand" to="/"><BrandMark size={29}/> {t('quizblast')}</Link><StatusBanner online={connected} message={connectionMessage}/><div className="player-join-card"><span className="eyebrow">{t('ROOM')} {pin}</span><h1>{t('Pick a name.')}<br/><em>{t('Make it yours.')}</em></h1><p>{t('Keep it friendly, keep it short. Your host will see you pop in.')}</p><form className="player-name-form" onSubmit={(event) => void join(event)}>
            <div className="avatar-picker">
              <div className="avatar-picker-head">
                <span id="avatar-picker-label">{t('player.pickAvatar').toUpperCase()}</span>
                <button type="button" className="avatar-shuffle" onClick={() => setAvatar((current) => randomAvatarId(current))} aria-label={t('player.shuffleAvatar')}><Icon name="spark" size={15}/></button>
              </div>
              <div className="avatar-picker-grid" role="radiogroup" aria-labelledby="avatar-picker-label">
                {PLAYER_AVATARS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={avatar === option.id}
                    aria-label={t('player.avatarLabel', { name: t(`avatar.${option.id}` as MessageKey) })}
                    className={`avatar-option ${avatar === option.id ? 'is-selected' : ''}`}
                    style={{ backgroundColor: option.color }}
                    onClick={() => setAvatar(option.id)}
                  >
                    <img src={avatarThumbSrc(option.id)} alt="" width={40} height={40} loading="lazy" decoding="async"/>
                  </button>
                ))}
              </div>
            </div>
            <label htmlFor="nickname">{t('YOUR NICKNAME')}</label><input id="nickname" value={nickname} onChange={(event) => { setNickname(event.target.value.slice(0, 40)); setError(''); }} minLength={2} maxLength={40} autoComplete="nickname" placeholder={t('e.g. Curious Comet')}/><span className="field-hint">{t('2–20 characters · no account needed')}</span>{error && <p className="form-error" role="alert">{error}</p>}<Button disabled={!connected || joining}>{joining ? t('Finding your seat…') : !connected ? t('Connecting…') : <>{t('Join the room')} <Icon name="arrow"/></>}</Button></form><div className="player-join-foot"><Icon name="lock" size={15}/> {t('Your game identity is temporary and only for this room.')}</div></div></section>;

  const question = game.question;
  const isRevealed = game.phase === 'results';
  const isRightOption = (optionId: string) => isRevealed && (optionId === game.correctAnswer || (Array.isArray(game.correctAnswer) && game.correctAnswer.includes(optionId)));
  return <section className="player-game">
    <CelebrationBurst trigger={burstKey} label={t('That’s right!')} sublabel={game.streak >= 2 ? `${game.streak} streak!` : `${game.score.toLocaleString()} pts`} />
    <CelebrationBurst trigger={podiumBurst} variant="podium" label={`${ordinal(game.rank)} place!`} />
    <header className="player-game-top"><Link className="game-brand" to="/" aria-label={t('QuizBlast home')}><BrandMark size={29}/><span>{t('quizblast')}</span></Link><div className="player-top-score"><span className="streak-indicator"><Icon name="spark" size={15}/> {t('STREAK')}</span><strong>{game.streak}</strong></div><button className="leave-game" onClick={() => void leave()}>{t('Leave')} <Icon name="close" size={16}/></button></header>
    <StatusBanner online={connected} message={connectionMessage}/>
    {game.phase === 'lobby' && <div className="player-waiting">{(game.coverThumbUrl || game.coverImageUrl) ? <div className="waiting-cover-wrap"><ProgressiveImage src={game.coverThumbUrl || game.coverImageUrl!} alt="" fit="cover" className="waiting-cover"/></div> : <div className="waiting-radar"><span/><span/><BrandMark size={36}/></div>}<span className="eyebrow">{t('YOU’RE IN · ROOM')} {pin}</span><h1>{t('Good to go,')}<br/><em>{game.nickname || nickname}.</em></h1>{game.autoMode && <AutoPill autoAt={null} label={t('player.autoHint')} tone="dark" />}<p>{game.title ? `Playing “${game.title}”. ` : ''}{t('Keep this screen open. Your host is getting the room ready.')}</p><div className="waiting-player-list"><span>{game.players.length} {game.players.length === 1 ? 'player' : 'players'} {t('here')}</span><div>{game.players.slice(0, 8).map((player) => <span key={player.id} className="mini-player-avatar" title={player.nickname}>{player.avatar ? <img src={avatarThumbSrc(player.avatar)} alt={player.nickname} width={36} height={36} loading="lazy" decoding="async"/> : player.nickname.slice(0, 1).toUpperCase()}</span>)}</div></div><div className="waiting-tip"><Icon name="info" size={17}/> {t('Get ready to tap fast, the next question appears here.')}</div></div>}
    {game.phase === 'countdown' && <div className="player-countdown-screen"><span className="eyebrow">{t('GET READY')}</span><h1>{t('The round')}<br/>{t('starts in')}</h1><Countdown endsAt={game.endsAt} serverOffset={game.serverOffset}/></div>}
    {(game.phase === 'question' || game.phase === 'locked' || game.phase === 'results') && question && <div className="player-question-screen"><div className="player-question-meta"><span className="eyebrow">{game.title || 'LIVE ROUND'}</span><span>{t('QUESTION')} {game.questionIndex + 1} <i>/</i> {game.questionCount}</span></div><div className="player-question-progress"><i style={{ width: `${(game.questionIndex / Math.max(1, game.questionCount)) * 100}%` }}/></div><div className="player-question-layout"><div className={`player-question-main ${isRevealed ? (game.wasCorrect ? 'card-correct' : 'card-wrong') : ''}`}><div className="player-prompt-wrap"><Countdown endsAt={game.phase === 'question' ? game.endsAt : null} serverOffset={game.serverOffset}/><h1>{question.prompt}</h1></div>{question.imageUrl && <ProgressiveImage className="live-question-image" src={question.imageUrl} thumbSrc={question.imageThumbUrl} alt={t('Question')} priority/>}
        {(question.type === 'multiple_choice' || question.type === 'image' || question.type === 'true_false') && <div className="answer-grid live-answer-grid">{question.options?.map((option, index) => {
          const picked = game.myAnswer === option.id;
          const right = isRightOption(option.id);
          return <button key={option.id} className={`answer-button option-color-${index} ${picked ? 'answer-selected' : ''} ${right ? 'answer-correct' : isRevealed && picked ? 'answer-wrong' : isRevealed ? 'answer-dim' : ''}`} disabled={game.answered || game.phase !== 'question'} onClick={() => void answer(option.id)}><OptionBadge index={index} shape={option.shape}/><span>{option.text}</span>{right && <Icon name="check"/>}</button>;
        })}</div>}
        {question.type === 'multi_select' && <><div className="answer-grid live-answer-grid">{question.options?.map((option, index) => {
          const picked = selected.includes(option.id);
          const right = isRightOption(option.id);
          return <button key={option.id} className={`answer-button option-color-${index} ${picked ? 'answer-selected' : ''} ${right ? 'answer-correct' : isRevealed && picked ? 'answer-wrong' : isRevealed ? 'answer-dim' : ''}`} disabled={game.answered || game.phase !== 'question'} onClick={() => toggleOption(option.id)}><OptionBadge index={index} shape={option.shape}/><span>{option.text}</span>{(picked || right) && <Icon name="check"/>}</button>;
        })}</div><Button className="multi-submit" disabled={!selected.length || game.answered || game.phase !== 'question'} onClick={submitMulti}>{t('Lock in answers')}</Button></>}
        {question.type === 'type_answer' && <div className="live-typed-answer"><input value={typed} onChange={(event) => setTyped(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') submitTyped(); }} maxLength={120} disabled={game.answered || game.phase !== 'question'} placeholder={t('Type your answer')}/><Button disabled={!typed.trim() || game.answered || game.phase !== 'question'} onClick={submitTyped}>{t('Send')} <Icon name="arrow"/></Button></div>}
        {question.type === 'number_guess' && <div className="live-typed-answer"><input type="number" value={number} onChange={(event) => setNumber(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') submitNumber(); }} disabled={game.answered || game.phase !== 'question'} placeholder={t('Make a number guess')}/><Button disabled={!number || game.answered || game.phase !== 'question'} onClick={submitNumber}>{t('Send guess')} <Icon name="arrow"/></Button></div>}
        {game.answered && game.phase === 'question' && <div className="answer-sent"><Icon name="check" size={18}/> {t('Answer received. Hang tight while everyone else plays.')}</div>}
        {game.phase !== 'question' && <div className={`answer-feedback-panel ${isRevealed ? (game.wasCorrect ? 'feedback-correct' : 'feedback-wrong') : ''}`} role="status"><span className="feedback-mark"><Icon name={isRevealed && game.wasCorrect ? 'check' : 'spark'}/></span><div className="answer-feedback-copy"><div className="answer-feedback-heading"><strong>{game.phase === 'locked' ? t('Answers are in.') : game.wasCorrect ? t('That’s right!') : t('Question closed.')}</strong>{game.phase === 'results' && <span className="score-chip">{game.score.toLocaleString()} {t('pts')}</span>}</div><p>{game.explanation ?? (game.phase === 'results' ? `You’re in ${ordinal(game.rank)} place with ${game.score.toLocaleString()} points.` : t('Results are coming up.'))}</p></div>{game.phase === 'results' && game.autoMode && <AutoPill autoAt={game.autoAt} serverOffset={game.serverOffset} label={t('host.autoNextIn')} tone="dark" compact />}</div>}
      </div><aside className="player-side-card"><div className="side-score"><span>{t('YOUR SCORE')}</span><strong>{game.score.toLocaleString()}</strong><small>{t('points')}</small></div><div className="side-rank"><span>{t('YOUR RANK')}</span><strong>#{game.rank || '0'}</strong><span>{game.streak > 1 ? `${game.streak} in a row` : t('Find your rhythm')}</span></div><div className="side-help"><Icon name="info" size={16}/><span>{t('Speed matters, but a correct answer always counts.')}</span></div></aside></div></div>}
    {game.error && <p className="floating-game-error" role="status">{game.error}</p>}
  </section>;
}
function ordinal(rank: number) { return rank === 1 ? '1st' : rank === 2 ? '2nd' : rank === 3 ? '3rd' : `${rank || '0'}th`; }
