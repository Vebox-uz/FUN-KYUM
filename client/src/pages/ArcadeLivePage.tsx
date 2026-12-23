import { useEffect, useMemo, useRef, useState, type FormEvent, type TouchEvent } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import type { Socket } from 'socket.io-client';
import { BrandMark, Icon } from '../components/Icon';
import { Button, StatusBanner } from '../components/UI';
import { avatarThumbSrc, PLAYER_AVATARS, randomAvatarId } from '../data/avatars';
import { GAME_DEFINITIONS, getArcadeItems, isArcadeGameId, type ArcadeGameId } from '../data/arcadeContent';
import { useI18n } from '../i18n/useI18n';
import { validateNickname } from '../lib/gameRules';
import {
  arcadeEmit, clearArcadeSession, createArcadeSocket, readArcadeSession, saveArcadeSession,
  type ArcadeCreateResult, type ArcadeJoinResult, type ArcadeResumeResult,
  type ArcadeSession, type ArcadeSnapshot,
} from '../lib/arcadeSocket';
import { GameShell } from '../games/GameShell';
import { GameFeedback } from '../games/GameFeedback';
import { gameMascot, topicMascot } from '../games/gameVisuals';
import { useGameTimer } from '../games/useGameTimer';
import { ArcadeMascot } from '../components/ArcadeMascot';

type Mode = 'host' | 'player';

export default function ArcadeLivePage({ mode }: { mode: Mode }) {
  const params = useParams();
  const gameId = params.gameId;
  if (!isArcadeGameId(gameId)) return <Navigate to="/games" replace/>;
  return <ArcadeLiveContent key={`${mode}:${gameId}:${params.roomId ?? ''}:${params.pin ?? ''}`} mode={mode} gameId={gameId}/>;
}

function ArcadeLiveContent({ mode, gameId }: { mode: Mode; gameId: ArcadeGameId }) {
  const { roomId = '', pin: routePin = '' } = useParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const definition = GAME_DEFINITIONS[gameId];
  const [snapshot, setSnapshot] = useState<ArcadeSnapshot | null>(null);
  const [session, setSession] = useState<ArcadeSession | null>(() => matchingSession(mode, gameId, roomId, routePin));
  const [connected, setConnected] = useState(false);
  const [hasConnected, setHasConnected] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [nickname, setNickname] = useState(() => readArcadeSession()?.nickname ?? '');
  const [avatar, setAvatar] = useState(() => readArcadeSession()?.avatar ?? randomAvatarId());
  const [pinInput, setPinInput] = useState(routePin);
  const [serverOffset, setServerOffset] = useState(0);
  const socketRef = useRef<Socket | null>(null);
  const sessionRef = useRef<ArcadeSession | null>(session);
  const snapshotRef = useRef<ArcadeSnapshot | null>(null);
  const mountedRef = useRef(0);
  const { seconds } = useGameTimer(snapshot?.endsAt ?? null, serverOffset);

  const updateSession = (next: ArcadeSession | null) => {
    sessionRef.current = next; setSession(next);
    if (next) saveArcadeSession(next); else clearArcadeSession();
  };
  const applySnapshot = (next: ArcadeSnapshot) => {
    if (next.gameId !== gameId) return;
    snapshotRef.current = next; setSnapshot(next); setServerOffset(next.serverNow - Date.now()); setError('');
  };
  const resetSession = () => {
    updateSession(null); setSnapshot(null); snapshotRef.current = null; setError('');
  };

  useEffect(() => {
    const generation = ++mountedRef.current;
    const existing = matchingSession(mode, gameId, roomId, routePin);
    updateSession(existing); setSnapshot(null); snapshotRef.current = null; setError('');
    const socket = createArcadeSocket(); socketRef.current = socket;
    let disposed = false;
    let resumeRunning = false;
    let clockDeadline: number | null = null;
    const syncClock = async (deadline: number) => {
      if (clockDeadline === deadline) return;
      clockDeadline = deadline;
      const clientSent = Date.now();
      try {
        const response = await arcadeEmit<{ serverNow: number }>(socket, 'arcade:ping:sync', { clientSent });
        if (disposed || generation !== mountedRef.current || !Number.isFinite(response?.serverNow)) return;
        // Use the middle of the request round trip to reduce timer skew.
        const receivedAt = Date.now();
        setServerOffset(Math.round(response.serverNow - (clientSent + receivedAt) / 2));
      } catch {
        // Snapshot timestamps remain a safe fallback if sync is unavailable.
      }
    };
    const resume = async () => {
      const current = sessionRef.current;
      if (disposed || resumeRunning || !current || current.role !== mode || current.gameId !== gameId) return;
      if (mode === 'host' && roomId === 'new') return;
      if (mode === 'player' && routePin && current.pin !== routePin) return;
      resumeRunning = true;
      try {
        const restored = await arcadeEmit<ArcadeResumeResult>(socket, 'arcade:session:resume', { roomId: current.roomId, token: current.token, role: current.role, gameId });
        if (disposed || generation !== mountedRef.current) return;
        applySnapshot(restored.snapshot);
        if (restored.snapshot.endsAt) void syncClock(restored.snapshot.endsAt);
      } catch (cause) {
        if (disposed || generation !== mountedRef.current) return;
        const code = cause instanceof Error && 'code' in cause ? String(cause.code) : '';
        if (['not_found', 'room_not_found', 'unauthorized', 'forbidden'].includes(code)) {
          updateSession(null); setSnapshot(null); snapshotRef.current = null; setError(cause instanceof Error ? cause.message : t('Could not restore this room.'));
        } else setError(cause instanceof Error ? cause.message : t('Connection interrupted, reconnecting automatically.'));
      } finally { resumeRunning = false; }
    };
    const onSnapshot = (data: ArcadeSnapshot) => {
      if (disposed || generation !== mountedRef.current) return;
      applySnapshot(data);
      if (data.endsAt) void syncClock(data.endsAt);
    };
    const onClosed = (data: { reason?: string; code?: string }) => {
      if (disposed) return;
      setError(data.reason ?? t('This game has ended.'));
      setSnapshot((current) => current ? { ...current, state: 'closed' } : current);
    };
    const onReplaced = () => {
      if (disposed) return;
      updateSession(null); setSnapshot(null); snapshotRef.current = null; setError(t('This session was resumed in another tab.'));
    };
    const onConnect = () => {
      if (disposed) return;
      setConnected(true); setHasConnected(true); setConnectError(null); void resume();
    };
    const onDisconnect = () => { if (!disposed) setConnected(false); };
    const onConnectError = (cause: Error) => { if (!disposed) { setConnected(false); setConnectError(cause.message); } };
    socket.on('arcade:snapshot', onSnapshot); socket.on('arcade:room:closed', onClosed); socket.on('arcade:session:replaced', onReplaced);
    socket.on('connect', onConnect); socket.on('disconnect', onDisconnect); socket.on('connect_error', onConnectError);
    socket.connect();
    return () => {
      disposed = true; mountedRef.current += 1;
      socket.off('arcade:snapshot', onSnapshot); socket.off('arcade:room:closed', onClosed); socket.off('arcade:session:replaced', onReplaced);
      socket.off('connect', onConnect); socket.off('disconnect', onDisconnect); socket.off('connect_error', onConnectError);
      socket.disconnect(); if (socketRef.current === socket) socketRef.current = null;
    };
  }, [gameId, mode, roomId, routePin]);

  const createRoom = async () => {
    const socket = socketRef.current;
    if (!socket?.connected || busy) { setError(t('Still connecting to the game server. Try again in a moment.')); return; }
    setBusy(true); setError('');
    try {
      const result = await arcadeEmit<ArcadeCreateResult>(socket, 'arcade:host:create', { gameId });
      const next: ArcadeSession = { role: 'host', gameId, pin: result.pin, roomId: result.roomId, token: result.rejoinToken, hostToken: result.hostToken };
      updateSession(next); applySnapshot(result.snapshot);
      navigate(`/games/${gameId}/host/${result.roomId}`, { replace: true });
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('Could not create the room.')); }
    finally { setBusy(false); }
  };

  const joinRoom = async (event: FormEvent) => {
    event.preventDefault();
    const pin = (routePin || pinInput).replace(/\D/g, '').slice(0, 6);
    const checked = validateNickname(nickname);
    if (checked.error) { setError(checked.error); return; }
    if (pin.length !== 6) { setError(t('Enter the six-digit game PIN.')); return; }
    const socket = socketRef.current;
    if (!socket?.connected || busy) { setError(t('Still connecting to the game server. Try again in a moment.')); return; }
    setBusy(true); setError('');
    try {
      const result = await arcadeEmit<ArcadeJoinResult>(socket, 'arcade:player:join', { pin, nickname: checked.value, avatar, gameId });
      if (result.gameId !== gameId) throw new Error(t('This PIN belongs to a different game.'));
      const next: ArcadeSession = { role: 'player', gameId, pin, roomId: result.roomId, token: result.rejoinToken, nickname: checked.value, avatar };
      updateSession(next); applySnapshot(result.snapshot);
      if (!routePin) navigate(`/games/${gameId}/play/${pin}`, { replace: true });
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('Could not join this game.')); }
    finally { setBusy(false); }
  };

  const command = async (event: string, payload: Record<string, unknown> = {}) => {
    const socket = socketRef.current; const current = sessionRef.current;
    if (!socket?.connected || !current?.hostToken) { setError(t('The host session is not connected.')); return; }
    try { await arcadeEmit(socket, event, { ...payload, hostToken: current.hostToken }); setError(''); }
    catch (cause) { setError(cause instanceof Error ? cause.message : t('The action could not be completed.')); }
  };
  const answer = async (value: string | boolean) => {
    const socket = socketRef.current;
    if (!socket?.connected) { setError(t('Connection interrupted, reconnecting automatically.')); return; }
    try { await arcadeEmit(socket, 'arcade:player:answer', { answer: value }); setError(''); }
    catch (cause) { setError(cause instanceof Error ? cause.message : t('Answer did not send.')); }
  };
  const chooseTile = async (tileId: string) => {
    const socket = socketRef.current; if (!socket?.connected) return;
    try { await arcadeEmit(socket, 'arcade:player:choose', { tileId }); setError(''); }
    catch (cause) { setError(cause instanceof Error ? cause.message : t('Could not choose this tile.')); }
  };
  const leave = async () => {
    const socket = socketRef.current;
    const role = sessionRef.current?.role;
    clearArcadeSession(); sessionRef.current = null; setSession(null);
    // Host cleanup is handled by disconnect; player:leave would otherwise
    // remove the host's session without marking its room disconnected.
    if (socket?.connected && role === 'player') await Promise.race([arcadeEmit(socket, 'arcade:player:leave', {}).catch(() => undefined), new Promise((resolve) => window.setTimeout(resolve, 600))]);
    navigate(`/games/${gameId}`, { replace: true });
  };
  const end = async () => {
    const current = sessionRef.current;
    if (current?.hostToken) await command('arcade:host:end');
    updateSession(null); setSnapshot(null); snapshotRef.current = null; navigate(`/games/${gameId}`, { replace: true });
  };
  const joinUrl = `${window.location.origin}/games/${gameId}/play/${snapshot?.pin ?? session?.pin ?? ''}`;
  const copyLink = async () => { try { await navigator.clipboard.writeText(joinUrl); } catch { /* QR remains available. */ } };
  const shareLink = async () => { if (navigator.share) { try { await navigator.share({ title: t(definition.title), text: t('Join my QuizBlast arcade game'), url: joinUrl }); } catch { /* User cancelled. */ } } else await copyLink(); };

  const connectionMessage = connectError ? `Unable to reach the game server (${connectError}). Retrying…` : hasConnected ? t('Connection interrupted, reconnecting automatically.') : t('Connecting to the game server…');
  const commonProps = { snapshot, session, connected, connectionMessage, error, busy, seconds, gameId, definition, t, createRoom, joinRoom, command, answer, chooseTile, leave, end, resetSession, copyLink, shareLink, joinUrl, nickname, setNickname, avatar, setAvatar, pinInput, setPinInput };
  return mode === 'host' ? <HostView {...commonProps}/> : <PlayerView {...commonProps}/>;
}

function matchingSession(mode: Mode, gameId: ArcadeGameId, roomId: string, routePin: string): ArcadeSession | null {
  const current = readArcadeSession();
  if (!current || current.gameId !== gameId || current.role !== mode) return null;
  if (mode === 'host') return roomId !== 'new' && (current.roomId === roomId || current.pin === roomId) ? current : null;
  return !routePin || current.pin === routePin ? current : null;
}

interface ViewProps {
  snapshot: ArcadeSnapshot | null;
  session: ArcadeSession | null;
  connected: boolean;
  connectionMessage: string;
  error: string;
  busy: boolean;
  seconds: number;
  gameId: ArcadeGameId;
  definition: (typeof GAME_DEFINITIONS)[ArcadeGameId];
  t: (key: string, vars?: Record<string, string | number>) => string;
  createRoom: () => Promise<void>;
  joinRoom: (event: FormEvent) => Promise<void>;
  command: (event: string, payload?: Record<string, unknown>) => Promise<void>;
  answer: (value: string | boolean) => Promise<void>;
  chooseTile: (tileId: string) => Promise<void>;
  leave: () => Promise<void>;
  end: () => Promise<void>;
  resetSession: () => void;
  copyLink: () => Promise<void>;
  shareLink: () => Promise<void>;
  joinUrl: string;
  nickname: string;
  setNickname: (value: string) => void;
  avatar: string;
  setAvatar: (value: string) => void;
  pinInput: string;
  setPinInput: (value: string) => void;
}

function ViewHeader({ snapshot, title, pin, connected, message, onLeave }: { snapshot?: ArcadeSnapshot | null; title: string; pin?: string; connected: boolean; message: string; onLeave: () => void }) {
  const { t } = useI18n();
  const params = useParams();
  const gameId = snapshot?.gameId ?? params.gameId;
  const roundTopic = snapshot?.round?.topic ?? snapshot?.round?.category;
  const mascotVariant = isArcadeGameId(gameId) ? gameMascot(gameId, roundTopic) : 'cat';
  return <><header className="arcade-live-top"><Link to="/games" className="game-brand" onClick={onLeave}><ArcadeMascot variant={mascotVariant} className="arcade-live-mascot"/><BrandMark size={28}/><span>{title}</span></Link><div className="arcade-live-connection"><StatusBanner online={connected} message={message}/>{pin && <span className="arcade-pin-small">{t('PIN')} {pin}</span>}<button type="button" className="leave-game" onClick={onLeave}>{t('Leave')} <Icon name="close" size={15}/></button></div></header></>;
}

function HostView(props: ViewProps) {
  const { t } = useI18n(); const { snapshot, session, connected, connectionMessage, error, busy, gameId, definition } = props;
  if (!snapshot) return <section className="arcade-live arcade-host-setup"><ViewHeader snapshot={snapshot} title={t(definition.title)} connected={connected} message={connectionMessage} onLeave={() => void props.leave()}/><div className="host-setup-card arcade-host-card"><span className="eyebrow">{t('LIVE ARCADE')}</span><h1>{t(definition.title)}</h1><p>{t(definition.description)}</p><p>{t('{count} cards in the bank', { count: getArcadeItems(gameId).length })}</p>{error && <p className="form-error" role="alert">{error}</p>}<Button disabled={!connected || busy} onClick={() => void props.createRoom()}>{busy ? t('Setting up the room…') : !connected ? t('Connecting to server…') : <>{t('Create live room')} <Icon name="arrow" size={17}/></>}</Button><Link to={`/games/${gameId}`} className="text-action">{t('Play solo instead')}</Link></div></section>;
  const pin = snapshot.pin;
  return <section className={`arcade-live arcade-host arcade-${definition.accent}`}><ViewHeader snapshot={snapshot} title={t(definition.title)} pin={pin} connected={connected} message={connectionMessage} onLeave={() => void props.end()}/>{error && <p className="floating-game-error" role="alert">{error}</p>}
    {snapshot.state === 'lobby' && <div className="host-lobby-layout arcade-lobby"><div className="host-lobby-main"><div className="host-lobby-title"><div><span className="eyebrow">{t('LIVE ROOM')}</span><h1>{t('Bring your players in.')}</h1></div><span className="live-count"><Icon name="users" size={20}/><span>{snapshot.liveCount}</span><small>{t('players')}</small></span></div><div className="pin-stage"><div><span className="pin-label">{t('GAME PIN')}</span><strong className="giant-pin">{pin}</strong><p>{t('Open the game link or scan the QR code.')}</p><div className="host-share-row"><button type="button" onClick={() => void props.copyLink()}><Icon name="copy" size={15}/>{t('Copy link')}</button><button type="button" onClick={() => void props.shareLink()}><Icon name="share" size={15}/>{t('Share')}</button></div></div><div className="qr-shell"><QRCodeSVG value={props.joinUrl} size={150} level="M"/><i className="qr-corner qr-corner-a"/><i className="qr-corner qr-corner-b"/></div></div><HostPlayers snapshot={snapshot} onKick={(id) => void props.command('arcade:host:kick', { playerId: id, ban: true })}/></div><aside className="host-side-card"><h2>{t('Room controls')}</h2><Button disabled={!snapshot.canStart} onClick={() => void props.command('arcade:host:start')}>{t('Start game')} <Icon name="play" size={16}/></Button><Button variant="secondary" onClick={() => void props.command('arcade:host:lock', { locked: !snapshot.locked })}>{snapshot.locked ? t('Unlock room') : t('Lock room')}</Button><Button variant="danger" onClick={() => void props.end()}>{t('End game')}</Button><p>{snapshot.canStart ? t('Start when everyone is ready.') : t('At least one player is needed.')}</p></aside></div>}
    {snapshot.state === 'board' && <HostBoard snapshot={snapshot}/>}
    {(snapshot.state === 'question' || snapshot.state === 'results' || snapshot.state === 'paused') && <HostRound snapshot={snapshot} seconds={props.seconds} onCommand={props.command}/>}
    {snapshot.state === 'podium' && <HostPodium snapshot={snapshot} onReplay={() => void props.command('arcade:host:replay')} onEnd={() => void props.end()}/>}
    {snapshot.state === 'closed' && <div className="arcade-results"><h1>{t('This room has closed.')}</h1><p>{error || t('You can start a new room from the games catalog.')}</p><Link to="/games"><Button>{t('Back to games')}</Button></Link></div>}
    {session?.role === 'host' && snapshot.state !== 'lobby' && snapshot.state !== 'closed' && <div className="arcade-host-controls"><Button variant="secondary" onClick={() => void props.command(snapshot.state === 'paused' ? 'arcade:host:resume' : 'arcade:host:pause')} disabled={!['question', 'board', 'paused'].includes(snapshot.state)}>{snapshot.state === 'paused' ? t('Resume') : t('Pause')}</Button>{snapshot.state === 'question' && <Button variant="secondary" onClick={() => void props.command('arcade:host:skip')}>{t('Reveal answer')}</Button>}{snapshot.state === 'results' && <Button onClick={() => void props.command('arcade:host:next')}>{t('Next round')} <Icon name="arrow" size={16}/></Button>}</div>}
  </section>;
}

function HostPlayers({ snapshot, onKick }: { snapshot: ArcadeSnapshot; onKick: (id: string) => void }) {
  const { t } = useI18n();
  return <><div className="host-player-heading"><h2>{t('Players')} <span>{snapshot.players.length}</span></h2><span>{t('Scores update live')}</span></div><div className="player-chip-grid">{snapshot.players.map((player) => <span className={`player-chip ${player.connected ? '' : 'player-offline'}`} key={player.id}><span className="player-chip-avatar">{player.nickname.slice(0, 1).toUpperCase()}</span><strong>{player.nickname}</strong><small>{player.team === 'coral' ? t('Coral') : t('Teal')} · {player.score}</small><button type="button" className="kick-player" aria-label={t('Remove player')} onClick={() => onKick(player.id)}><Icon name="close" size={13}/></button></span>)}{snapshot.players.length === 0 && <p className="empty-lobby">{t('Waiting for players…')}</p>}</div></>;
}
function HostBoard({ snapshot }: { snapshot: ArcadeSnapshot }) {
  const { t } = useI18n();
  return <div className="arcade-host-round"><span className="eyebrow">{t('TEAM BOARD')}</span><h1>{t('Choose a tile on a player device.')}</h1><TeamScores snapshot={snapshot}/><JeopardyBoard snapshot={snapshot} interactive={false}/><p>{t('Traps and bonus values stay hidden until the answer is revealed.')}</p></div>;
}
function HostRound({ snapshot, seconds, onCommand }: { snapshot: ArcadeSnapshot; seconds: number; onCommand: (event: string, payload?: Record<string, unknown>) => Promise<void> }) {
  const { t } = useI18n(); const round = snapshot.round; const revealed = snapshot.state === 'results';
  return <div className="arcade-host-round"><div className="arcade-game-heading"><span className="eyebrow">{round.topic || round.category || snapshot.title}{round.level ? ` · ${round.level}` : ''}</span><h1>{round.prompt || round.statement || (snapshot.gameId === 'true-false-rush' ? t('60-second rush') : snapshot.gameId === 'hangman' ? t('Guess the hidden word') : t('Unscramble the word'))}</h1><p>{round.hint || (revealed ? t('The answer is revealed.') : t('Players are answering on their devices.'))}</p></div><div className="arcade-host-timer"><Icon name="timer" size={22}/><strong>{seconds}</strong><span>{t('seconds')}</span></div><TeamScores snapshot={snapshot}/>{revealed && <div className="arcade-feedback is-correct"><Icon name="check" size={20}/><div><strong>{t('Answer')}: {String(round.correctAnswer ?? snapshot.results?.correctAnswer ?? '')}</strong><p>{round.explanation || snapshot.results?.explanation}{round.trap ? ` ${t('Trap tile')}` : ''}</p></div></div>}<HostPlayers snapshot={snapshot} onKick={() => undefined}/><div className="arcade-host-controls">{snapshot.state === 'question' && <Button variant="secondary" onClick={() => void onCommand('arcade:host:skip')}>{t('Reveal answer')}</Button>}{snapshot.state === 'results' && <Button onClick={() => void onCommand('arcade:host:next')}>{t('Next round')} <Icon name="arrow" size={16}/></Button>}</div></div>;
}
function HostPodium({ snapshot, onReplay, onEnd }: { snapshot: ArcadeSnapshot; onReplay: () => void; onEnd: () => void }) {
  const { t } = useI18n();
  return <div className="arcade-results"><ArcadeMascot variant={gameMascot(snapshot.gameId, snapshot.round?.topic ?? snapshot.round?.category)} className="arcade-podium-mascot"/><span className="eyebrow">{t('ROUND COMPLETE')}</span><h1>{t('What a finish.')}</h1><Leaderboard players={snapshot.players}/><div className="arcade-card-actions"><Button onClick={onReplay}><Icon name="play" size={16}/>{t('Play again')}</Button><Button variant="secondary" onClick={onEnd}>{t('Close room')}</Button></div></div>;
}
function Leaderboard({ players }: { players: ArcadeSnapshot['players'] }) {
  const { t } = useI18n();
  return <div className="arcade-leaderboard">{players.map((player) => <div key={player.id}><span>#{player.rank}</span><strong>{player.nickname}</strong><small>{player.team === 'coral' ? t('Coral') : t('Teal')}</small><b>{player.score.toLocaleString()}</b></div>)}</div>;
}
function TeamScores({ snapshot }: { snapshot: ArcadeSnapshot }) {
  const { t } = useI18n();
  return <div className="tug-scoreboard"><span className={snapshot.you?.team === 'coral' ? 'is-current' : ''}><small>{t('Coral')}</small><strong>{snapshot.teamScores[0].toLocaleString()}</strong></span><div className="tug-rope" aria-label={t('Tug of war rope')}><i style={{ left: `${snapshot.ropePosition}%` }}/></div><span className={snapshot.you?.team === 'teal' ? 'is-current' : ''}><small>{t('Teal')}</small><strong>{snapshot.teamScores[1].toLocaleString()}</strong></span></div>;
}

function PlayerView(props: ViewProps) {
  const { t } = useI18n(); const { snapshot, session, connected, connectionMessage, error, definition } = props;
  if (snapshot?.state === 'closed') return <section className="arcade-live"><ViewHeader snapshot={snapshot} title={t(definition.title)} connected={connected} message={connectionMessage} onLeave={() => void props.leave()}/><div className="arcade-results"><h1>{t('This round has wrapped up.')}</h1><p>{error || t('Your host ended the game.')}</p><Link to="/games"><Button>{t('Back to games')}</Button></Link></div></section>;
  if (snapshot?.state === 'podium') return <section className="arcade-live"><ViewHeader snapshot={snapshot} title={t(definition.title)} pin={snapshot.pin} connected={connected} message={connectionMessage} onLeave={() => void props.leave()}/><div className="arcade-results"><span className="eyebrow">{t('ROUND COMPLETE')}</span><h1>{t('What a finish.')}</h1><p>{t('You scored {score} points.', { score: (snapshot.you?.score ?? 0).toLocaleString() })}</p><Leaderboard players={snapshot.players}/><p>{t('Waiting for the host to start a replay.')}</p><Button variant="secondary" onClick={() => void props.leave()}>{t('Leave room')}</Button></div></section>;
  if (!session || !snapshot?.you) return <PlayerJoin {...props}/>;
  if (snapshot.state === 'lobby') return <section className="arcade-live"><ViewHeader snapshot={snapshot} title={t(definition.title)} pin={snapshot.pin} connected={connected} message={connectionMessage} onLeave={() => void props.leave()}/><div className="player-waiting arcade-waiting"><span className="eyebrow">{t('YOU’RE IN · ROOM')} {snapshot.pin}</span><h1>{t('Good to go,')} <em>{snapshot.you.nickname}.</em></h1><p>{t('Keep this screen open. Your host is getting the game ready.')}</p><div className="arcade-party-scores"><span className="is-current"><small>{t('Team')}</small><strong>{snapshot.you.team === 'coral' ? t('Coral') : t('Teal')}</strong></span><span><small>{t('Score')}</small><strong>{snapshot.you.score}</strong></span></div><HostPlayers snapshot={snapshot} onKick={() => undefined}/><div className="waiting-tip"><Icon name="info" size={17}/>{t('Get ready to play, the next round appears here.')}</div></div>{error && <p className="floating-game-error">{error}</p>}</section>;
  return <PlayerGame {...props} snapshot={snapshot}/>;
}

function PlayerJoin(props: ViewProps) {
  const { t } = useI18n(); const { gameId, definition, snapshot, connected, connectionMessage, error, busy } = props;
  const [showNewName, setShowNewName] = useState(!props.session);
  if (props.session && !showNewName) return <section className="arcade-live"><ViewHeader snapshot={snapshot} title={t(definition.title)} connected={connected} message={connectionMessage} onLeave={() => void props.leave()}/><div className="host-setup-card"><span className="eyebrow">{t('RECONNECTING')}</span><h1>{t('Restoring your seat…')}</h1><p>{t('We are bringing back your score and the current round.')}</p>{error && <p className="form-error">{error}</p>}<Button variant="secondary" onClick={() => { props.resetSession(); setShowNewName(true); }}>{t('Join with a new name')}</Button></div></section>;
  return <section className="arcade-live arcade-player-join"><ViewHeader snapshot={snapshot} title={t(definition.title)} connected={connected} message={connectionMessage} onLeave={() => void props.leave()}/><div className="player-join-card"><span className="eyebrow">{t('LIVE ARCADE')}</span><h1>{t('Pick a name.')}<br/><em>{t('Make it yours.')}</em></h1><p>{t(definition.description)}</p><form className="player-name-form" onSubmit={(event) => void props.joinRoom(event)}>{!props.snapshot && <><label htmlFor="arcade-pin">{t('GAME PIN')}</label><input id="arcade-pin" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={props.pinInput} onChange={(event) => props.setPinInput(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="••••••"/></>}<div className="avatar-picker-grid" role="radiogroup" aria-label={t('player.pickAvatar')}>{PLAYER_AVATARS.map((option) => <button type="button" role="radio" aria-checked={props.avatar === option.id} aria-label={option.id} key={option.id} className={`avatar-option ${props.avatar === option.id ? 'is-selected' : ''}`} style={{ backgroundColor: option.color }} onClick={() => props.setAvatar(option.id)}><img src={avatarThumbSrc(option.id)} alt="" width={40} height={40}/></button>)}</div><label htmlFor="arcade-nickname">{t('YOUR NICKNAME')}</label><input id="arcade-nickname" value={props.nickname} onChange={(event) => props.setNickname(event.target.value.slice(0, 40))} minLength={2} maxLength={40} autoComplete="nickname" placeholder={t('e.g. Curious Comet')}/><span className="field-hint">{t('2–20 characters · no account needed')}</span>{error && <p className="form-error" role="alert">{error}</p>}<Button disabled={!connected || busy}>{busy ? t('Finding your seat…') : !connected ? t('Connecting…') : <>{t('Join the room')} <Icon name="arrow" size={16}/></>}</Button></form><Link to={`/games/${gameId}`} className="text-action">{t('Play solo instead')}</Link></div></section>;
}

function PlayerGame(props: ViewProps & { snapshot: ArcadeSnapshot }) {
  const { t } = useI18n(); const { snapshot, gameId, definition, seconds } = props; const [answerText, setAnswerText] = useState(''); const touchStart = useRef<number | null>(null);
  const you = snapshot.you!; const round = snapshot.round; const active = snapshot.state === 'question'; const revealed = snapshot.state === 'results';
  useEffect(() => { setAnswerText(''); }, [snapshot.roundIndex, snapshot.activeTile, snapshot.state]);
  const submitText = (event: FormEvent) => { event.preventDefault(); if (answerText.trim()) void props.answer(answerText.trim()); };
  const doneTiles = snapshot.board?.filter((tile) => tile.status === 'done').length ?? 0;
  const roundNumber = gameId === 'jeopardy' ? doneTiles : gameId === 'true-false-rush' ? (round.index ?? 0) + 1 : snapshot.roundIndex + 1;
  const total = gameId === 'jeopardy' ? snapshot.board?.length ?? 0 : gameId === 'true-false-rush' ? round.total : snapshot.roundCount;
  const content = <>
    <div className="arcade-game-heading"><span className="eyebrow">{round.topic || round.category || t(definition.eyebrow)}{round.level ? ` · ${round.level}` : ''}</span><h1>{gameId === 'hangman' ? t('Guess the word') : gameId === 'word-scramble' ? t('Unscramble the word') : gameId === 'tug-of-war' ? t('Pull for your team') : gameId === 'true-false-rush' ? t('True or False Rush') : gameId === 'jeopardy' ? (active || revealed ? t('Answer the clue') : t('Choose a tile')) : t(definition.title)}</h1><p>{round.hint || (gameId === 'jeopardy' && !active && !revealed ? t('Pick a category and value. Hidden traps can change your score.') : t('Answer on your device. The server keeps score.'))}</p></div>
    {gameId === 'tug-of-war' && <TeamScores snapshot={snapshot}/>}
    {gameId === 'jeopardy' && <><TeamScores snapshot={snapshot}/><JeopardyBoard snapshot={snapshot} interactive={snapshot.state === 'board'} onChoose={(id) => void props.chooseTile(id)}/></>}
    {gameId === 'hangman' && <HangmanRound snapshot={snapshot} answer={answerText} setAnswer={setAnswerText} onAnswer={props.answer} onSubmit={submitText}/>}
    {gameId === 'word-scramble' && <WordScrambleRound snapshot={snapshot} answer={answerText} setAnswer={setAnswerText} onSubmit={submitText}/>}
    {gameId === 'tug-of-war' && <TugRound snapshot={snapshot} onAnswer={props.answer}/>}
    {gameId === 'true-false-rush' && <RushRound snapshot={snapshot} onAnswer={props.answer} touchStart={touchStart}/>}
    {gameId === 'jeopardy' && <JeopardyRound snapshot={snapshot} answer={answerText} setAnswer={setAnswerText} onSubmit={submitText}/>}
    {snapshot.state === 'paused' && <StatusBanner online={connectedStatus(props)} message={t('The host paused the game. Reconnecting will restore this round.')}/>}
    {errorMessage(props.error)}
  </>;
  return <GameShell definition={definition} score={you.score} streak={you.streak} seconds={snapshot.endsAt && snapshot.state !== 'paused' ? seconds : null} round={roundNumber} total={total} onExit={() => void props.leave()} mascotVariant={gameMascot(gameId, round.topic ?? round.category)}>{content}</GameShell>;
}
function connectedStatus(props: ViewProps) { return props.connected; }
function errorMessage(error: string) { return error ? <p className="floating-game-error" role="alert">{error}</p> : null; }

function HangmanRound({ snapshot, answer, setAnswer, onAnswer, onSubmit }: { snapshot: ArcadeSnapshot; answer: string; setAnswer: (value: string) => void; onAnswer: (value: string | boolean) => Promise<void>; onSubmit: (event: FormEvent) => void }) {
  const { t } = useI18n(); const round = snapshot.round; const active = snapshot.state === 'question'; const disabled = !active || snapshot.you?.answered;
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  return <><div className="hangman-layout"><div className="hangman-drawing" aria-hidden="true"><svg viewBox="0 0 160 180"><path d="M20 170h120M45 170V20h75v25M45 20l-20 20M120 45v25" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round"/>{Array.from({ length: 6 - (round.chances ?? 6) }, (_, index) => <circle key={index} cx="120" cy={82 + index * 13} r="7" fill="none" stroke="currentColor" strokeWidth="3"/>)}</svg></div><div className="hangman-board"><div className="hangman-word" aria-label={t('Hidden word')}>{round.masked || '· · ·'}</div><span className="arcade-chances">{t('Chances')}: {round.chances ?? 6} · {round.wordLength ?? 0} {t('letters')}</span></div></div><div className="arcade-letter-grid">{letters.map((letter) => <button type="button" key={letter} disabled={disabled || (round.guessed ?? []).includes(letter.toLowerCase())} className={(round.guessed ?? []).includes(letter.toLowerCase()) ? 'is-used' : ''} onClick={() => void onAnswer(letter)}>{letter}</button>)}</div><form className="arcade-answer-form" onSubmit={onSubmit}><label htmlFor="hangman-answer">{t('Or type the whole word')}</label><div><input id="hangman-answer" value={answer} onChange={(event) => setAnswer(event.target.value)} disabled={disabled} maxLength={120} autoComplete="off"/><Button type="submit" disabled={disabled || !answer.trim()}>{t('Guess')}</Button></div></form><RoundResult snapshot={snapshot}/></>;
}
function WordScrambleRound({ snapshot, answer, setAnswer, onSubmit }: { snapshot: ArcadeSnapshot; answer: string; setAnswer: (value: string) => void; onSubmit: (event: FormEvent) => void }) {
  const { t } = useI18n(); const active = snapshot.state === 'question'; const disabled = !active || snapshot.you?.answered;
  return <><div className="scramble-card"><span>{t('SCRAMBLED WORD')}</span><strong>{snapshot.round.scrambled || '—'}</strong><p>{snapshot.round.wordLength ?? 0} {t('letters')}</p></div><form className="arcade-answer-form" onSubmit={onSubmit}><label htmlFor="scramble-answer">{t('Your answer')}</label><div><input id="scramble-answer" value={answer} onChange={(event) => setAnswer(event.target.value)} disabled={disabled} maxLength={120} autoComplete="off" autoFocus/><Button type="submit" disabled={disabled || !answer.trim()}>{t('Lock answer')}</Button></div></form><RoundResult snapshot={snapshot}/></>;
}
function TugRound({ snapshot, onAnswer }: { snapshot: ArcadeSnapshot; onAnswer: (value: string | boolean) => Promise<void> }) {
  const { t } = useI18n(); const disabled = snapshot.state !== 'question' || snapshot.you?.answered;
  return <><div className="rush-statement"><span className="eyebrow">{t('IS THIS STATEMENT TRUE?')}</span><p>{snapshot.round.statement || snapshot.round.prompt}</p></div><div className="rush-actions"><Button variant="secondary" disabled={disabled} onClick={() => void onAnswer(true)}>{t('True')}</Button><Button variant="secondary" disabled={disabled} onClick={() => void onAnswer(false)}>{t('False')}</Button></div><RoundResult snapshot={snapshot}/></>;
}
function RushRound({ snapshot, onAnswer, touchStart }: { snapshot: ArcadeSnapshot; onAnswer: (value: string | boolean) => Promise<void>; touchStart: React.MutableRefObject<number | null> }) {
  const { t } = useI18n(); const active = snapshot.state === 'question'; const reveal = snapshot.you?.lastReveal;
  const endTouch = (event: TouchEvent<HTMLDivElement>) => { const start = touchStart.current; touchStart.current = null; if (!active || start === null) return; const delta = event.changedTouches[0].clientX - start; if (Math.abs(delta) >= 45) void onAnswer(delta > 0); };
  return <><div className="rush-statement" onTouchStart={(event) => { touchStart.current = event.changedTouches[0].clientX; }} onTouchEnd={endTouch}><span className="eyebrow">{t('SWIPE RIGHT FOR TRUE · LEFT FOR FALSE')}</span><p>{snapshot.round.statement || '—'}</p><small>{t('Statement')} {(snapshot.round.index ?? 0) + 1}</small></div><div className="rush-actions"><Button disabled={!active} onClick={() => void onAnswer(true)}>{t('True')}</Button><Button disabled={!active} onClick={() => void onAnswer(false)}>{t('False')}</Button></div>{reveal && <GameFeedback correct={reveal.correct} message={t('The statement was {answer}.', { answer: reveal.answer ? t('True') : t('False') })} gameId="true-false-rush"/>}</>;
}
function JeopardyBoard({ snapshot, interactive, onChoose }: { snapshot: ArcadeSnapshot; interactive: boolean; onChoose?: (id: string) => void }) {
  const categories = useMemo(() => [...new Set((snapshot.board ?? []).map((tile) => tile.category))], [snapshot.board]);
  return <div className="jeopardy-board">{categories.map((category) => <div className="jeopardy-category" key={category}><h2>{category}</h2>{(snapshot.board ?? []).filter((tile) => tile.category === category).map((tile) => <button type="button" key={tile.id} disabled={!interactive || tile.status === 'done' || snapshot.state !== 'board'} className={`${tile.status === 'done' ? 'is-done' : ''} ${snapshot.activeTile === tile.id ? 'is-selected' : ''}`} onClick={() => onChoose?.(tile.id)} aria-label={`${category} ${tile.value}`}>{tile.status === 'done' ? <Icon name="check" size={17}/> : tile.value}</button>)}</div>)}</div>;
}
function JeopardyRound({ snapshot, answer, setAnswer, onSubmit }: { snapshot: ArcadeSnapshot; answer: string; setAnswer: (value: string) => void; onSubmit: (event: FormEvent) => void }) {
  const { t } = useI18n(); const active = snapshot.state === 'question'; const revealed = snapshot.state === 'results'; const round = snapshot.round;
  if (snapshot.state === 'board') return <p className="arcade-muted">{t('Choose a tile above. Your team can answer together.')}</p>;
  return <section className="jeopardy-clue"><span className="eyebrow">{round.category} · {round.value}</span><h2>{round.prompt}</h2>{!revealed ? <form className="arcade-answer-form" onSubmit={onSubmit}><label htmlFor="jeopardy-live-answer">{t('Your team answer')}</label><div><input id="jeopardy-live-answer" value={answer} onChange={(event) => setAnswer(event.target.value)} disabled={!active || snapshot.you?.answered} autoComplete="off" maxLength={120}/><Button type="submit" disabled={!active || snapshot.you?.answered || !answer.trim()}>{t('Lock answer')}</Button></div></form> : <RoundResult snapshot={snapshot}/>}</section>;
}
function RoundResult({ snapshot }: { snapshot: ArcadeSnapshot }) {
  const { t } = useI18n(); if (snapshot.state !== 'results') return null; const correct = snapshot.you?.lastCorrect; const answer = snapshot.round.correctAnswer ?? snapshot.results?.correctAnswer;
  const message = `${t('The answer was {answer}.', { answer: String(answer ?? '') })} ${snapshot.round.explanation || snapshot.results?.explanation || ''}${snapshot.round.trap ? ` ${t('Trap penalty applied.')}` : ''}`;
  return <GameFeedback correct={correct ?? null} message={message} gameId={snapshot.gameId} mascotVariant={snapshot.gameId === 'hangman' || snapshot.gameId === 'word-scramble' ? topicMascot(snapshot.round.topic ?? snapshot.round.category) : undefined}/>;
}
