import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import useSWR from 'swr';
import { QRCodeSVG } from 'qrcode.react';
import type { Socket } from 'socket.io-client';
import { api } from '../lib/api';
import { useGame } from '../state/game';
import { clearLiveSession, createLiveSocket, emitAck, readLiveSession, saveLiveSession } from '../lib/socket';
import { audio } from '../lib/audio';
import { loadSeedQuizzes } from '../data/seedLibrary';
import { isDemoQuiz } from '../data/demoArtwork';
import type { PlayerSummary, Quiz } from '../types';
import { Button, Countdown, CountUp, OptionBadge, RoundSettings } from '../components/UI';
import { CelebrationBurst } from '../components/Celebration';
import { ProgressiveImage } from '../components/Media';
import { usePrefetchImage } from '../lib/images';
import { BrandMark, Icon } from '../components/Icon';
import { AutoPill } from '../components/AutoPill';
import { Loader3D } from '../components/Loader';
import { avatarThumbSrc } from '../data/avatars';
import { useI18n } from '../i18n/useI18n';

export default function HostPage() {
  const { roomId = '' } = useParams();
  const { t } = useI18n();
  const location = useLocation();
  const navigate = useNavigate();
  const search = new URLSearchParams(location.search);
  const quizId = search.get('quizId') ?? '';
  const { data: quiz, isLoading: quizLoading } = useSWR<Quiz>(quizId ? `/quizzes/${quizId}` : null, async () => {
    try { return await api.quiz(quizId); }
    catch {
      const seeded = await loadSeedQuizzes();
      return seeded.find((item) => item.id === quizId) ?? seeded[0];
    }
  });
  const totalQuestions = quiz?.questions.length ?? quiz?.questionCount ?? 0;
  const [connected, setConnected] = useState(false);
  const [hasConnected, setHasConnected] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [locked, setLocked] = useState(false);
  const [answerCount, setAnswerCount] = useState(0);
  const [distribution, setDistribution] = useState<number[]>([]);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [roundCount, setRoundCount] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [podiumBurst, setPodiumBurst] = useState(0);

  const socketRef = useRef<Socket | null>(null);
  const creatingRef = useRef(false);
  const commandBusyRef = useRef(false);
  const initialRoomIdRef = useRef(roomId);
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const quizRef = useRef(quiz);
  quizRef.current = quiz;
  const quizIdRef = useRef(quizId);
  quizIdRef.current = quizId;
  const roundCountRef = useRef(roundCount);
  roundCountRef.current = roundCount;
  const shuffleRef = useRef(shuffle);
  shuffleRef.current = shuffle;

  const game = useGame();
  const session = readLiveSession();
  const isNewRoute = roomId === 'new';
  const pin = isNewRoute ? null : (game.pin ?? (session?.role === 'host' && (session.pin === roomId || session.roomId === roomId) ? session.pin : null));
  const hostCover = quiz?.coverThumbUrl || quiz?.coverImageUrl || game.coverThumbUrl || game.coverImageUrl;
  usePrefetchImage(quiz?.questions[game.phase === 'lobby' ? 0 : game.questionIndex + 1]?.imageUrl);

  useEffect(() => {
    if (totalQuestions > 0) {
      setRoundCount((prev) => (prev > 0 && prev <= totalQuestions ? prev : totalQuestions));
    }
  }, [totalQuestions]);

  useEffect(() => {
    const startAsNew = initialRoomIdRef.current === 'new';
    const existing = readLiveSession();
    const matchesExistingHost = Boolean(
      existing && existing.role === 'host' && (existing.pin === initialRoomIdRef.current || existing.roomId === initialRoomIdRef.current)
    );
    if (startAsNew) {
      if (existing?.role === 'host') clearLiveSession();
      useGame.getState().reset();
    } else if (!matchesExistingHost && useGame.getState().pin !== initialRoomIdRef.current) {
      useGame.getState().reset();
    }
    const live = createLiveSocket({
      resume: !startAsNew && matchesExistingHost,
      role: 'host',
      pin: startAsNew ? undefined : initialRoomIdRef.current
    });
    socketRef.current = live.socket;

    const onLobby = (data: { answeredCount?: number; liveCount?: number; locked?: boolean; players?: PlayerSummary[] }) => {
      const phase = useGame.getState().phase;
      if (phase === 'closed' || phase === 'podium') return;
      setAnswerCount(data.answeredCount ?? 0);
      setLocked(data.locked ?? false);
      if (data.players) useGame.getState().set({ players: data.players });
    };
    const onDistribution = (data: { distribution?: number[]; answeredCount?: number; leaderboard?: PlayerSummary[] }) => {
      setDistribution(data.distribution ?? []);
      setAnswerCount(data.answeredCount ?? 0);
      if (data.leaderboard) useGame.getState().set({ leaderboard: data.leaderboard });
    };
    live.socket.on('lobby:update', onLobby);
    live.socket.on('question:results', onDistribution);
    live.socket.on('question:locked', onDistribution);

    live.onConnection((isConnected, errMsg) => {
      setConnected(isConnected);
      if (isConnected) {
        setHasConnected(true);
        setConnectError(null);
      } else if (errMsg) {
        setConnectError(errMsg);
      }
    });

    return () => {
      live.socket.off('lobby:update', onLobby);
      live.socket.off('question:results', onDistribution);
      live.socket.off('question:locked', onDistribution);
      live.disconnect();
      socketRef.current = null;
      const finalPhase = useGame.getState().phase;
      if (finalPhase === 'podium' || finalPhase === 'closed') {
        useGame.getState().reset();
      }
    };
  }, []);

  useEffect(() => {
    if (roomId !== 'new') return;
    const existing = readLiveSession();
    const state = useGame.getState();
    if (existing?.role === 'host') clearLiveSession();
    if (state.pin || state.phase !== 'idle') {
      useGame.getState().reset();
      setLocked(false);
      setAnswerCount(0);
      setDistribution([]);
      setConfirmEnd(false);
    }
  }, [roomId]);

  const createRoom = useCallback(async () => {
    const socket = socketRef.current;
    const targetQuizId = quizRef.current?.id ?? quizIdRef.current;
    if (!socket?.connected || !targetQuizId || creatingRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    useGame.getState().set({ error: null });
    try {
      const available = quizRef.current?.questions.length ?? quizRef.current?.questionCount ?? 0;
      const desiredCount = available > 0 && roundCountRef.current > 0 ? Math.min(roundCountRef.current, available) : undefined;
      const payload: { quizId: string; questionCount?: number; shuffle?: boolean } = { quizId: targetQuizId };
      if (desiredCount !== undefined && desiredCount < available) payload.questionCount = desiredCount;
      if (shuffleRef.current) payload.shuffle = true;
      const result = await emitAck<{ roomId: string; pin: string; hostToken: string; rejoinToken: string; title: string; questionCount?: number; coverImageUrl?: string; coverThumbUrl?: string }>(socket, 'host:create', payload);
      saveLiveSession({ role: 'host', pin: result.pin, roomId: result.roomId, token: result.rejoinToken, hostToken: result.hostToken });
      useGame.getState().set({
        phase: 'lobby',
        pin: result.pin,
        roomId: result.roomId,
        title: result.title,
        questionCount: result.questionCount ?? desiredCount ?? available,
        coverImageUrl: result.coverImageUrl ?? null,
        coverThumbUrl: result.coverThumbUrl ?? null,
        error: null
      });
      navigateRef.current(`/host/${result.pin}`, { replace: true });
    } catch (error) {
      useGame.getState().set({ error: error instanceof Error ? error.message : t('Could not create the room.') });
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  }, []);

  const command = async (event: string, payload: Record<string, unknown> = {}, guardBusy = false) => {
    const socket = socketRef.current;
    if (!socket || (guardBusy && commandBusyRef.current)) return;
    if (guardBusy) commandBusyRef.current = true;
    try {
      const currentSession = readLiveSession();
      await emitAck(socket, event, { ...payload, hostToken: currentSession?.hostToken });
      useGame.getState().set({ error: null });
    } catch (error) {
      useGame.getState().set({ error: error instanceof Error ? error.message : t('The action could not be completed.') });
    } finally {
      if (guardBusy) commandBusyRef.current = false;
    }
  };
  const start = () => { setAnswerCount(0); setDistribution([]); void command('host:start', {}, true); };
  const next = () => { setAnswerCount(0); setDistribution([]); void command('host:next', {}, true); };
  const skip = () => { setAnswerCount(0); setDistribution([]); void command('host:skip', {}, true); };
  const toggleLock = () => { const nextLock = !locked; setLocked(nextLock); void command('host:lock', { locked: nextLock }); };
  const toggleAuto = () => { void command('host:auto', { autoMode: !game.autoMode }, true); };
  const kick = (playerId: string) => { if (window.confirm(t('Remove this player from the room?'))) void command('host:kick', { playerId, ban: true }); };
  const end = async () => {
    setConfirmEnd(false);
    const currentSession = readLiveSession();
    const socket = socketRef.current;
    const currentPhase = useGame.getState().phase;
    const hadStarted = currentPhase !== 'lobby' && currentPhase !== 'idle' && currentPhase !== 'closed';
    clearLiveSession();
    if (socket?.connected && currentSession?.hostToken) {
      try {
        await Promise.race([
          emitAck(socket, 'host:end', { hostToken: currentSession.hostToken }),
          new Promise((resolve) => window.setTimeout(resolve, 4000))
        ]);
      } catch {
        /* Room is already cleared locally so the host cannot be pulled back in. */
      }
    }
    const latestPhase = useGame.getState().phase;
    if (latestPhase !== 'podium' && latestPhase !== 'closed') {
      useGame.getState().set({
        phase: hadStarted ? 'podium' : 'closed',
        error: hadStarted ? null : t('You ended this game.')
      });
    } else if (!hadStarted && latestPhase === 'closed' && !useGame.getState().error) {
      useGame.getState().set({ error: 'You ended this game.' });
    }
  };
  const copyLink = async () => { if (!pin) return; const url = `${window.location.origin}/join/${pin}`; try { await navigator.clipboard.writeText(url); } catch { /* QR remains available */ } };
  const shareLink = async () => { if (!pin) return; const url = `${window.location.origin}/join/${pin}`; if (navigator.share) await navigator.share({ title: t('Join my QuizBlast'), text: t('Use game PIN {pin} to join', { pin }), url }); else await copyLink(); };
  const fullscreen = async () => { try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen(); else await document.exitFullscreen(); } catch { /* Fullscreen can be blocked by browser policy. */ } };

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (event.code === 'Space' && game.phase === 'results' && !game.autoMode) { event.preventDefault(); next(); }
      if (event.key.toLowerCase() === 'a' && !event.metaKey && !event.ctrlKey) { void command('host:auto', { autoMode: !useGame.getState().autoMode }, true); }
      if (event.key.toLowerCase() === 'f') void fullscreen();
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [game.phase, game.autoMode]);

  useEffect(() => {
    if (game.phase === 'lobby' && !isNewRoute) audio.startMusic('lobby');
    else if (game.phase === 'question') audio.startMusic('question');
    else audio.stopMusic();
    if (game.phase === 'podium') {
      audio.play('podium');
      setPodiumBurst((n) => n + 1);
    }
    return () => audio.stopMusic();
  }, [game.phase, game.questionIndex, isNewRoute]);

  const offlineDemo = Boolean(quiz && isDemoQuiz(quiz.id));
  const statusHint = connected
    ? t('Connected to the live game server.')
    : connectError
      ? `Having trouble reaching the live server (${connectError}). Retrying…`
      : hasConnected
        ? t('Reconnecting to the live game server…')
        : t('Connecting to the live game server…');

  if (isNewRoute) {
    return (
      <div className="host-setup">
        <Link to="/" className="game-brand"><BrandMark size={29}/> {t('quizblast')}</Link>
        <div className="host-setup-card host-setup-card-wide">
          <span className="eyebrow">{t('YOUR ROOM, YOUR RULES')}</span>
          <h1>{t('Bring a quiz')}<br/><em>{t('to the big screen.')}</em></h1>
          {quiz ? (
            <>
              <div className="host-setup-quiz">
                {hostCover && <ProgressiveImage className="host-quiz-cover" src={hostCover} alt="" fit="cover"/>}
                <div>
                  <strong>{quiz.title}</strong>
                  <span>{totalQuestions} {totalQuestions === 1 ? 'question' : 'questions'} · {quiz.category} · {quiz.difficulty}</span>
                </div>
              </div>
              <RoundSettings
                total={totalQuestions}
                count={roundCount || totalQuestions}
                shuffle={shuffle}
                onChange={({ count, shuffle: nextShuffle }) => { setRoundCount(count); setShuffle(nextShuffle); }}
              />
              {offlineDemo && (
                <p className="field-hint">{t('This copy is offline-only. Reload once online to host a live room, or play Solo / Classroom mode right away.')}</p>
              )}
              <Button disabled={!connected || creating || totalQuestions < 1} onClick={() => void createRoom()}>
                {creating ? t('Setting up the room…') : !connected ? t('Connecting to server…') : <>{t('Create live room')} <Icon name="arrow"/></>}
              </Button>
            </>
          ) : quizId && quizLoading ? (
            <p>{t('Loading quiz details…')}</p>
          ) : (
            <>
              <p>{t('Choose a quiz from Discover, then start a live room.')}</p>
              <Link to="/discover"><Button>{t('Pick a quiz')} <Icon name="arrow"/></Button></Link>
            </>
          )}
          <span className={`host-connect-pill ${connected ? 'is-online' : ''}`} role="status">
            <i aria-hidden="true"/> {statusHint}
          </span>
          {game.error && <p className="form-error" role="alert">{game.error}</p>}
          <span className="field-hint">{t('No account required to host a public round.')}</span>
        </div>
      </div>
    );
  }

  if (game.phase !== 'podium' && game.phase !== 'closed' && !pin && !connected) return <div className="host-waking"><BrandMark size={39}/><span className="eyebrow">{t('HOST CONSOLE')}</span><h1>{t('Waking up')}<br/>{t('your room…')}</h1><p>{connectError ? `${connectError} Retrying automatically…` : t('Connecting to the game server. It may take a moment after a quiet spell.')}</p><Loader3D variant="grid" size={54} label={t('Connecting to the game server')} /></div>;

  const isEnded = game.phase === 'podium' || game.phase === 'closed';
  const missingHostRoom = game.phase === 'closed' || (!pin && connected && game.phase === 'idle');
  const joinUrl = pin ? `${window.location.origin}/join/${pin}` : '';
  const players = game.players;
  const answered = answerCount;
  const activeQuestionTotal = game.questionCount || quiz?.questions.length || 0;
  const hasOptions = Boolean(game.question?.options && game.question.options.length > 0);
  const formattedCorrectAnswer = Array.isArray(game.correctAnswer)
    ? game.correctAnswer.join(', ')
    : game.correctAnswer !== null && game.correctAnswer !== undefined
      ? String(game.correctAnswer)
      : '';
  return <div className={`host-console ${game.phase === 'question' ? 'host-live' : ''}`}>
    <CelebrationBurst trigger={podiumBurst} variant="podium" label={t('Champions!')} />
    <header className="host-topbar"><Link to="/" className="game-brand"><BrandMark size={28}/><span>{t('quizblast')}</span></Link><div className="host-room-meta"><span className={`host-status ${connected && !isEnded ? 'is-online' : ''}`}><i/>{isEnded ? t('ENDED') : connected ? t('LIVE ROOM') : t('RECONNECTING')}</span><span>{game.title || quiz?.title || 'QuizBlast game'}</span></div><div className="host-actions-top"><button className="icon-button" onClick={() => void fullscreen()} aria-label={t('Toggle fullscreen')}><Icon name="spark"/></button>{!isEnded && pin && <button className="icon-button" onClick={copyLink} aria-label={t('Copy room link')}><Icon name="copy"/></button>}{!isEnded && !missingHostRoom && <button className="host-end-button" onClick={() => setConfirmEnd(true)}>{t('End game')} <Icon name="close" size={16}/></button>}</div></header>
    {missingHostRoom ? (
      <div className="host-state-card">
        <span className="eyebrow">{t('ROOM CLOSED')}</span>
        <h1>{t('This game has ended.')}</h1>
        <p>{game.error || 'This room is no longer active or your host session has expired.'}</p>
        <div className="host-state-actions">
          <Link to="/discover" onClick={() => { clearLiveSession(); useGame.getState().reset(); }}><Button>{t('Pick another quiz')} <Icon name="arrow"/></Button></Link>
          <Link to="/" onClick={() => { clearLiveSession(); useGame.getState().reset(); }}><Button variant="secondary">{t('Back home')}</Button></Link>
        </div>
      </div>
    ) : game.phase === 'lobby' || game.phase === 'idle' ? <div className="host-lobby-layout"><section className="host-lobby-main"><div className="host-lobby-title"><div><span className="eyebrow">{t('THE ROOM IS OPEN')}</span><h1>{t('Bring everyone')}<br/><em>{t('into the game.')}</em></h1></div><span className="live-count"><Icon name="users" size={18}/><CountUp value={players.length}/><small>{t('players')}</small></span></div><div className="pin-stage"><div><span className="pin-label">{t('GAME PIN')}</span><strong className="giant-pin">{pin ?? '······'}</strong><p>{t('Head to')} <strong>{window.location.host}{t('/join')}</strong> {t('or scan the code.')}</p></div><div className="qr-shell">{joinUrl && <QRCodeSVG value={joinUrl} size={154} level="M" bgColor="#fffdf7" fgColor="#1f2926" title={t('Join QuizBlast room {pin}', { pin: pin ?? '' })}/>}<span className="qr-corner qr-corner-a"/><span className="qr-corner qr-corner-b"/></div></div><div className="host-share-row"><button onClick={() => void copyLink()}><Icon name="copy" size={17}/> {t('Copy join link')}</button><button onClick={() => void shareLink()}><Icon name="share" size={17}/> {t('Share room')}</button><span>{t('Room closes if nobody joins within 60 seconds.')}</span></div><div className="host-player-heading"><div><span className="eyebrow">{t('THE LINEUP')}</span><h2>{t('Players')} <span>{players.length}</span></h2></div><button className="lock-toggle" onClick={toggleLock} aria-pressed={locked}><Icon name={locked ? 'lock' : 'users'} size={17}/>{locked ? t('Room locked') : t('Lock room')}</button></div><div className="player-chip-grid">{players.length ? players.map((player, index) => <div className={`player-chip ${!player.connected ? 'player-offline' : ''}`} key={player.id}><span className={`player-chip-avatar avatar-color-${index % 6}`}>{player.avatar ? <img src={avatarThumbSrc(player.avatar)} alt="" width={40} height={40} loading="lazy" decoding="async"/> : player.nickname.slice(0, 1).toUpperCase()}</span><strong>{player.nickname}</strong><span className="player-connection-dot" title={player.connected ? t('Connected') : t('Disconnected')}/><button className="kick-player" onClick={() => kick(player.id)} aria-label={t('Remove {name}', { name: player.nickname })}><Icon name="close" size={14}/></button></div>) : <div className="empty-lobby"><div className="empty-lobby-doodle">↙</div><strong>{t('Waiting for the first player…')}</strong><span>{t('Share the PIN. They’ll appear here when they join.')}</span></div>}</div></section><aside className="host-lobby-aside"><div className="ready-check"><div className="ready-check-icon"><Icon name="spark"/></div><span className="eyebrow">{t('READY WHEN YOU ARE')}</span><h2>{locked ? t('Room is locked.') : `${players.length ? t('The room is filling up.') : t('Your room is open.')}`}</h2><p>{locked ? t('New players cannot join while locked. Start whenever you are ready.') : t('Once everyone is in, start the round. Players can still join until the first question begins.')}</p><Button disabled={!connected || !players.length} onClick={start}><Icon name="play"/> {t('Start game')}</Button>
              <button type="button" className={`auto-switch ${game.autoMode ? 'is-on' : ''}`} onClick={toggleAuto} aria-pressed={game.autoMode} disabled={!connected}>
                <span className="auto-switch-track" aria-hidden="true"><i/></span>
                <span><strong>{game.autoMode ? t('host.autoModeOn') : t('host.autoMode')}</strong><small>{t('host.autoHint')}</small></span>
              </button>
              <small>{t('Space to advance after results · A for auto mode · F for fullscreen')}</small></div><div className="host-quiz-summary">{hostCover && <ProgressiveImage className="host-quiz-cover" src={hostCover} alt="" fit="cover"/>}<div><span className="eyebrow">{t('UP NEXT')}</span><strong>{quiz?.title ?? game.title ?? 'Quiz round'}</strong><span>{activeQuestionTotal || '0'} {t('questions ·')} {quiz?.difficulty ?? 'Live'}</span></div></div><div className="host-room-note"><Icon name="lock" size={16}/> {t('Host controls are protected by a separate room secret.')}</div></aside></div> : game.phase === 'countdown' ? (
      <div className="host-state-card host-countdown-stage">
        <span className="eyebrow">{t('GET READY')}</span>
        <h1>{activeQuestionTotal ? `Question ${game.questionIndex + 1} of ${activeQuestionTotal}` : t('Starting now…')}</h1>
        <p>{t('Eyes on the screen, the question is about to appear.')}</p>
        <Countdown endsAt={game.endsAt} serverOffset={game.serverOffset}/>
        {game.autoMode && <AutoPill autoAt={game.autoAt} serverOffset={game.serverOffset} label={t('host.autoNextIn')} tone="dark" />}
      </div>
    ) : <div className="host-stage"><div className="host-stage-head"><div><span className="eyebrow">{game.phase === 'podium' ? t('FINAL SCORES') : `QUESTION ${game.questionIndex + 1} / ${activeQuestionTotal}`}</span><h1>{game.phase === 'podium' ? t('And the room says…') : game.question?.prompt}</h1></div>{game.phase === 'question' && <Countdown endsAt={game.endsAt} serverOffset={game.serverOffset}/>}</div>{game.phase === 'question' && <div className="host-live-count"><div><strong>{answered}</strong><span> {t('of')} {players.length} {t('have answered')}</span></div><div className="answer-progress"><span style={{ width: `${players.length ? answered / players.length * 100 : 0}%` }}/></div><span>{Math.max(0, players.length - answered)} {t('still thinking')}</span></div>}{game.phase !== 'podium' && game.question?.imageUrl && <ProgressiveImage className="host-question-image" src={game.question.imageUrl} thumbSrc={game.question.imageThumbUrl} alt={t('Question image')} priority/>}
      {(game.phase === 'question' || game.phase === 'locked' || game.phase === 'results') && hasOptions && <div className="host-answer-results">{game.question!.options!.map((option, index) => {
        const isCorrect = game.phase !== 'question' && (option.id === game.correctAnswer || (Array.isArray(game.correctAnswer) && game.correctAnswer.includes(option.id)));
        return <div className={`host-answer-option option-color-${index} ${isCorrect ? 'answer-correct' : ''}`} key={option.id}><OptionBadge index={index} shape={option.shape}/><span>{option.text}</span><strong>{distribution[index] ?? 0}</strong>{isCorrect && <Icon name="check" size={20}/>}</div>;
      })}</div>}
      {game.phase === 'results' && !hasOptions && formattedCorrectAnswer && <div className="host-correct-banner"><Icon name="check" size={18}/><span>{t('Correct answer:')} <strong>{formattedCorrectAnswer}</strong></span></div>}
      {game.phase === 'results' && <><div className="host-explanation"><Icon name="spark"/><p>{game.explanation || 'Nice work, room. The next question is ready.'}</p></div><div className="host-top-five"><span className="eyebrow">{t('LEADERBOARD')}</span>{game.leaderboard.slice(0, 5).map((player, index) => <div key={player.id}>{player.avatar && <img className="leader-avatar" src={avatarThumbSrc(player.avatar)} alt="" width={30} height={30} loading="lazy" decoding="async"/>}<span className={`leader-medal medal-${index + 1}`}>{index + 1}</span><strong>{player.nickname}</strong><span>{player.score.toLocaleString()} {t('pts')}</span></div>)}</div></>}
      {game.phase === 'podium' && (game.leaderboard.length ? <div className="podium-list">{game.leaderboard.slice(0, 3).map((player, index) => <div className={`podium-place podium-${index + 1}`} key={player.id}>{player.avatar && <img className="podium-avatar" src={avatarThumbSrc(player.avatar)} alt="" width={48} height={48} loading="lazy" decoding="async"/>}<span className="podium-number">{index + 1}</span><strong>{player.nickname}</strong><span>{player.score.toLocaleString()} {t('pts')}</span></div>)}</div> : <p className="field-hint">{t('No player scores were recorded for this round.')}</p>)}
      <div className="host-stage-footer">
        <span><Icon name="users" size={16}/> {players.length} {t('in room')}</span>
        {game.phase !== 'podium' && (
          <button type="button" className={`auto-switch auto-switch-inline ${game.autoMode ? 'is-on' : ''}`} onClick={toggleAuto} aria-pressed={game.autoMode} disabled={!connected}>
            <span className="auto-switch-track" aria-hidden="true"><i/></span>
            <span><strong>{game.autoMode ? t('host.autoModeOn') : t('host.autoMode')}</strong></span>
          </button>
        )}
        {game.phase === 'results' && game.autoMode && <AutoPill autoAt={game.autoAt} serverOffset={game.serverOffset} label={t('host.autoNextIn')} tone="dark" />}
        {game.phase === 'question' && <Button variant="secondary" onClick={skip}>{t('Skip question')} <Icon name="arrow"/></Button>}
        {game.phase === 'results' && !game.autoMode && <Button onClick={next}>{t('Next question')} <Icon name="arrow"/></Button>}
        {game.phase === 'podium' && <Link to="/discover" onClick={() => { clearLiveSession(); useGame.getState().reset(); }}><Button>{t('Pick another quiz')} <Icon name="arrow"/></Button></Link>}
      </div>
    </div>}
    {game.error && !missingHostRoom && <div className="host-error" role="status">{game.error}</div>}
    {confirmEnd && <div className="modal-backdrop" role="presentation" onClick={() => setConfirmEnd(false)}><section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="end-title" onClick={(event) => event.stopPropagation()}><span className="eyebrow">{t('WRAP THIS UP?')}</span><h2 id="end-title">{t('End the game for everyone?')}</h2><p>{t('Players will see the final result and won’t be able to rejoin.')}</p><div><Button variant="secondary" onClick={() => setConfirmEnd(false)}>{t('Keep playing')}</Button><Button variant="danger" onClick={() => void end()}>{t('End game')}</Button></div></section></div>}
  </div>;
}
