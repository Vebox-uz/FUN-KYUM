import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import useSWR from 'swr';
import { QRCodeSVG } from 'qrcode.react';
import type { Socket } from 'socket.io-client';
import { api } from '../lib/api';
import { useGame } from '../state/game';
import { clearLiveSession, createLiveSocket, emitAck, readLiveSession, saveLiveSession } from '../lib/socket';
import { audio } from '../lib/audio';
import { seedQuizzes } from '../data/seed';
import { isDemoQuiz } from '../data/demoArtwork';
import type { PlayerSummary, Quiz } from '../types';
import { Button, Countdown, CountUp, OptionBadge, RoundSettings } from '../components/UI';
import { CelebrationBurst } from '../components/Celebration';
import { ProgressiveImage } from '../components/Media';
import { usePrefetchImage } from '../lib/images';
import { BrandMark, Icon } from '../components/Icon';

export default function HostPage() {
  const { roomId = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const search = new URLSearchParams(location.search);
  const quizId = search.get('quizId') ?? '';
  const { data: quiz, isLoading: quizLoading } = useSWR<Quiz>(quizId ? `/quizzes/${quizId}` : null, async () => {
    try { return await api.quiz(quizId); }
    catch { return seedQuizzes.find((item) => item.id === quizId) ?? seedQuizzes[0]; }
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
    if (startAsNew) {
      const existing = readLiveSession();
      if (existing?.role === 'host') clearLiveSession();
      useGame.getState().reset();
    }
    const live = createLiveSocket({ resume: !startAsNew });
    socketRef.current = live.socket;

    const onLobby = (data: { answeredCount?: number; liveCount?: number; locked?: boolean; players?: PlayerSummary[] }) => {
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
    };
  }, []);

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
      useGame.getState().set({ error: error instanceof Error ? error.message : 'Could not create the room.' });
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  }, []);

  const command = async (event: string, payload: Record<string, unknown> = {}) => {
    const socket = socketRef.current; if (!socket) return;
    try { const currentSession = readLiveSession(); await emitAck(socket, event, { ...payload, hostToken: currentSession?.hostToken }); useGame.getState().set({ error: null }); }
    catch (error) { useGame.getState().set({ error: error instanceof Error ? error.message : 'The action could not be completed.' }); }
  };
  const start = () => { setAnswerCount(0); setDistribution([]); void command('host:start', {}); };
  const next = () => { setAnswerCount(0); setDistribution([]); void command('host:next', {}); };
  const skip = () => { setAnswerCount(0); setDistribution([]); void command('host:skip', {}); };
  const toggleLock = () => { const nextLock = !locked; setLocked(nextLock); void command('host:lock', { locked: nextLock }); };
  const kick = (playerId: string) => { if (window.confirm('Remove this player from the room?')) void command('host:kick', { playerId, ban: true }); };
  const end = () => { void command('host:end', {}); setConfirmEnd(false); };
  const copyLink = async () => { if (!pin) return; const url = `${window.location.origin}/join/${pin}`; try { await navigator.clipboard.writeText(url); } catch { /* QR remains available */ } };
  const shareLink = async () => { if (!pin) return; const url = `${window.location.origin}/join/${pin}`; if (navigator.share) await navigator.share({ title: 'Join my QuizBlast', text: `Use game PIN ${pin} to join`, url }); else await copyLink(); };
  const fullscreen = async () => { try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen(); else await document.exitFullscreen(); } catch { /* Fullscreen can be blocked by browser policy. */ } };

  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.code === 'Space' && game.phase === 'results') { event.preventDefault(); next(); } if (event.key.toLowerCase() === 'f') void fullscreen(); };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [game.phase]);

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
    ? 'Connected to the live game server.'
    : connectError
      ? `Having trouble reaching the live server (${connectError}). Retrying…`
      : hasConnected
        ? 'Reconnecting to the live game server…'
        : 'Connecting to the live game server…';

  if (isNewRoute) {
    return (
      <div className="host-setup">
        <Link to="/" className="game-brand"><BrandMark size={29}/> quizblast</Link>
        <div className="host-setup-card host-setup-card-wide">
          <span className="eyebrow">YOUR ROOM, YOUR RULES</span>
          <h1>Bring a quiz<br/><em>to the big screen.</em></h1>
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
                <p className="field-hint">This copy is offline-only. Reload once online to host a live room, or play Solo / Classroom mode right away.</p>
              )}
              <Button disabled={!connected || creating || totalQuestions < 1} onClick={() => void createRoom()}>
                {creating ? 'Setting up the room…' : !connected ? 'Connecting to server…' : <>Create live room <Icon name="arrow"/></>}
              </Button>
            </>
          ) : quizId && quizLoading ? (
            <p>Loading quiz details…</p>
          ) : (
            <>
              <p>Choose a quiz from Discover, then start a live room.</p>
              <Link to="/discover"><Button>Pick a quiz <Icon name="arrow"/></Button></Link>
            </>
          )}
          <span className={`host-connect-pill ${connected ? 'is-online' : ''}`} role="status">
            <i aria-hidden="true"/> {statusHint}
          </span>
          {game.error && <p className="form-error" role="alert">{game.error}</p>}
          <span className="field-hint">No account required to host a public round.</span>
        </div>
      </div>
    );
  }

  if (!pin && !connected) return <div className="host-waking"><BrandMark size={39}/><span className="eyebrow">HOST CONSOLE</span><h1>Waking up<br/>your room…</h1><p>{connectError ? `${connectError} Retrying automatically…` : 'Connecting to the game server. It may take a moment after a quiet spell.'}</p><div className="loading-mark"/></div>;

  const joinUrl = pin ? `${window.location.origin}/join/${pin}` : '';
  const players = game.players;
  const answered = answerCount;
  const activeQuestionTotal = game.questionCount || quiz?.questions.length || 0;
  return <div className={`host-console ${game.phase === 'question' ? 'host-live' : ''}`}>
    <CelebrationBurst trigger={podiumBurst} variant="podium" label="Champions!" />
    <header className="host-topbar"><Link to="/" className="game-brand"><BrandMark size={28}/><span>quizblast</span></Link><div className="host-room-meta"><span className={`host-status ${connected ? 'is-online' : ''}`}><i/>{connected ? 'LIVE ROOM' : 'RECONNECTING'}</span><span>{game.title || quiz?.title || 'QuizBlast game'}</span></div><div className="host-actions-top"><button className="icon-button" onClick={() => void fullscreen()} aria-label="Toggle fullscreen"><Icon name="spark"/></button><button className="icon-button" onClick={copyLink} aria-label="Copy room link"><Icon name="copy"/></button><button className="host-end-button" onClick={() => setConfirmEnd(true)}>End game <Icon name="close" size={16}/></button></div></header>
    {game.phase === 'lobby' || game.phase === 'idle' ? <div className="host-lobby-layout"><section className="host-lobby-main"><div className="host-lobby-title"><div><span className="eyebrow">THE ROOM IS OPEN</span><h1>Bring everyone<br/><em>into the game.</em></h1></div><span className="live-count"><Icon name="users" size={18}/><CountUp value={players.length}/><small>players</small></span></div><div className="pin-stage"><div><span className="pin-label">GAME PIN</span><strong className="giant-pin">{pin ?? '······'}</strong><p>Head to <strong>{window.location.host}/join</strong> or scan the code.</p></div><div className="qr-shell">{joinUrl && <QRCodeSVG value={joinUrl} size={154} level="M" bgColor="#fffdf7" fgColor="#1f2926" title={`Join QuizBlast room ${pin}`}/>}<span className="qr-corner qr-corner-a"/><span className="qr-corner qr-corner-b"/></div></div><div className="host-share-row"><button onClick={() => void copyLink()}><Icon name="copy" size={17}/> Copy join link</button><button onClick={() => void shareLink()}><Icon name="share" size={17}/> Share room</button><span>Room closes if nobody joins within 60 seconds.</span></div><div className="host-player-heading"><div><span className="eyebrow">THE LINEUP</span><h2>Players <span>{players.length}</span></h2></div><button className="lock-toggle" onClick={toggleLock} aria-pressed={locked}><Icon name={locked ? 'lock' : 'users'} size={17}/>{locked ? 'Room locked' : 'Lock room'}</button></div><div className="player-chip-grid">{players.length ? players.map((player, index) => <div className={`player-chip ${!player.connected ? 'player-offline' : ''}`} key={player.id}><span className={`player-chip-avatar avatar-color-${index % 6}`}>{player.nickname.slice(0, 1).toUpperCase()}</span><strong>{player.nickname}</strong><span className="player-connection-dot" title={player.connected ? 'Connected' : 'Disconnected'}/><button className="kick-player" onClick={() => kick(player.id)} aria-label={`Remove ${player.nickname}`}><Icon name="close" size={14}/></button></div>) : <div className="empty-lobby"><div className="empty-lobby-doodle">↙</div><strong>Waiting for the first player…</strong><span>Share the PIN. They’ll appear here when they join.</span></div>}</div></section><aside className="host-lobby-aside"><div className="ready-check"><div className="ready-check-icon"><Icon name="spark"/></div><span className="eyebrow">READY WHEN YOU ARE</span><h2>{locked ? 'Room is locked.' : `${players.length ? 'The room is filling up.' : 'Your room is open.'}`}</h2><p>Once everyone is in, start the round. Players can still join until the first question begins.</p><Button disabled={!connected || !players.length || locked} onClick={start}><Icon name="play"/> Start game</Button><small>Space to advance after results · F for fullscreen</small></div><div className="host-quiz-summary">{hostCover && <ProgressiveImage className="host-quiz-cover" src={hostCover} alt="" fit="cover"/>}<div><span className="eyebrow">UP NEXT</span><strong>{quiz?.title ?? game.title ?? 'Quiz round'}</strong><span>{activeQuestionTotal || '—'} questions · {quiz?.difficulty ?? 'Live'}</span></div></div><div className="host-room-note"><Icon name="lock" size={16}/> Host controls are protected by a separate room secret.</div></aside></div> : <div className="host-stage"><div className="host-stage-head"><div><span className="eyebrow">{game.phase === 'podium' ? 'FINAL SCORES' : `QUESTION ${game.questionIndex + 1} / ${game.questionCount}`}</span><h1>{game.phase === 'podium' ? 'And the room says…' : game.question?.prompt}</h1></div>{game.phase === 'question' && <Countdown endsAt={game.endsAt} serverOffset={game.serverOffset}/>}</div>{game.phase === 'question' && <div className="host-live-count"><div><strong>{answered}</strong><span> of {players.length} have answered</span></div><div className="answer-progress"><span style={{ width: `${players.length ? answered / players.length * 100 : 0}%` }}/></div><span>{players.length - answered} still thinking</span></div>}{game.phase !== 'podium' && game.question?.imageUrl && <ProgressiveImage className="host-question-image" src={game.question.imageUrl} thumbSrc={game.question.imageThumbUrl} alt="Question image" priority/>}
      {(game.phase === 'question' || game.phase === 'locked' || game.phase === 'results') && game.question?.options && <div className="host-answer-results">{game.question.options.map((option, index) => {
        const isCorrect = game.phase !== 'question' && (option.id === game.correctAnswer || (Array.isArray(game.correctAnswer) && game.correctAnswer.includes(option.id)));
        return <div className={`host-answer-option option-color-${index} ${isCorrect ? 'answer-correct' : ''}`} key={option.id}><OptionBadge index={index} shape={option.shape}/><span>{option.text}</span><strong>{distribution[index] ?? 0}</strong>{isCorrect && <Icon name="check" size={20}/>}</div>;
      })}</div>}
      {game.phase === 'question' && !game.question?.options && <div className="host-live-count"><div><strong>{answered}</strong><span> of {players.length} have answered</span></div></div>}
      {game.phase === 'results' && <><div className="host-explanation"><Icon name="spark"/><p>{game.explanation ?? 'Nice work, room. The next question is ready.'}</p></div><div className="host-top-five"><span className="eyebrow">LEADERBOARD</span>{game.leaderboard.slice(0, 5).map((player, index) => <div key={player.id}><span className={`leader-medal medal-${index + 1}`}>{index + 1}</span><strong>{player.nickname}</strong><span>{player.score.toLocaleString()} pts</span></div>)}</div></>}
      {game.phase === 'podium' && <div className="podium-list">{game.leaderboard.slice(0, 3).map((player, index) => <div className={`podium-place podium-${index + 1}`} key={player.id}><span className="podium-number">{index + 1}</span><strong>{player.nickname}</strong><span>{player.score.toLocaleString()} pts</span></div>)}</div>}
      <div className="host-stage-footer"><span><Icon name="users" size={16}/> {players.length} in room</span>{game.phase === 'question' && <Button variant="secondary" onClick={skip}>Skip question <Icon name="arrow"/></Button>}{game.phase === 'results' && <Button onClick={next}>Next question <Icon name="arrow"/></Button>}{game.phase === 'podium' && <Link to="/discover"><Button>Pick another quiz <Icon name="arrow"/></Button></Link>}</div>
    </div>}
    {game.error && <div className="host-error" role="status">{game.error}</div>}
    {confirmEnd && <div className="modal-backdrop" role="presentation" onClick={() => setConfirmEnd(false)}><section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="end-title" onClick={(event) => event.stopPropagation()}><span className="eyebrow">WRAP THIS UP?</span><h2 id="end-title">End the game for everyone?</h2><p>Players will see the final result and won’t be able to rejoin.</p><div><Button variant="secondary" onClick={() => setConfirmEnd(false)}>Keep playing</Button><Button variant="danger" onClick={end}>End game</Button></div></section></div>}
  </div>;
}
