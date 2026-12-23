use base64::Engine;
use chrono::{DateTime, Utc};
use dashmap::DashMap;
use rand::{rngs::OsRng, seq::SliceRandom, Rng, RngCore};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use socketioxide::{extract::SocketRef, socket::Sid, SocketIo};
use sqlx::PgPool;
use std::{collections::{HashMap, HashSet}, sync::{Arc, OnceLock}, time::Duration};
use subtle::ConstantTimeEq;
use tokio::sync::Mutex;
use unicode_normalization::UnicodeNormalization;
use uuid::Uuid;
use crate::error::{AppError, AppResult};

const MAX_PLAYERS: usize = 200;
const LOBBY_TTL: Duration = Duration::from_secs(900);
const START_TTL: Duration = Duration::from_secs(1800);
const HOST_GRACE: Duration = Duration::from_secs(90);
const HOST_CLOSE_TTL: Duration = Duration::from_secs(300);
const PODIUM_TTL: Duration = Duration::from_secs(600);
const CLOSED_TTL: Duration = Duration::from_secs(60);
const STANDARD_ROUNDS: usize = 10;
const RUSH_SECONDS: i64 = 60;
const QUESTION_SECONDS: i64 = 20;
const HANGMAN_SECONDS: i64 = 45;
const JEOPARDY_SECONDS: i64 = 25;

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum GameId {
    Hangman,
    WordScramble,
    MemoryMatch,
    TugOfWar,
    TrueFalseRush,
    DrawGuess,
    Jeopardy,
}
impl GameId {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Hangman => "hangman",
            Self::WordScramble => "word-scramble",
            Self::MemoryMatch => "memory-match",
            Self::TugOfWar => "tug-of-war",
            Self::TrueFalseRush => "true-false-rush",
            Self::DrawGuess => "draw-guess",
            Self::Jeopardy => "jeopardy",
        }
    }
    fn title(self) -> &'static str {
        match self {
            Self::Hangman => "Hangman",
            Self::WordScramble => "Word Scramble",
            Self::MemoryMatch => "Memory Match",
            Self::TugOfWar => "Tug of War",
            Self::TrueFalseRush => "True or False Rush",
            Self::DrawGuess => "Draw & Guess",
            Self::Jeopardy => "Jeopardy",
        }
    }
    fn live(self) -> bool { !matches!(self, Self::MemoryMatch | Self::DrawGuess) }
    fn words(self) -> bool { matches!(self, Self::Hangman | Self::WordScramble) }
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SessionRole { Host, Player }
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Phase { Lobby, Board, Question, Results, Podium, Paused, Closed }
impl Phase {
    fn as_str(self) -> &'static str {
        match self {
            Self::Lobby => "lobby", Self::Board => "board", Self::Question => "question",
            Self::Results => "results", Self::Podium => "podium", Self::Paused => "paused", Self::Closed => "closed",
        }
    }
}

#[derive(Debug, Deserialize)]
struct ArcadeContent { words: Vec<WordItem>, trivia: Vec<TriviaItem> }
#[derive(Clone, Debug, Deserialize)]
struct WordItem { id: String, word: String, level: String, topic: String, hint: String }
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TriviaItem {
    id: String, category: String, prompt: String, answer: String, statement: String,
    is_true: bool, explanation: String, value: i64, trap: bool,
}
static CONTENT: OnceLock<ArcadeContent> = OnceLock::new();
fn content() -> &'static ArcadeContent {
    CONTENT.get_or_init(|| serde_json::from_str(include_str!("../../shared/arcade-content.json"))
        .expect("shared arcade content must be valid JSON"))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PinKind { Quiz, Arcade }
static PIN_REGISTRY: OnceLock<DashMap<String, (PinKind, Uuid)>> = OnceLock::new();
fn pins() -> &'static DashMap<String, (PinKind, Uuid)> { PIN_REGISTRY.get_or_init(DashMap::new) }
pub fn reserve_pin(pin: &str, id: Uuid, kind: PinKind) -> bool {
    use dashmap::mapref::entry::Entry;
    match pins().entry(pin.to_owned()) {
        Entry::Vacant(entry) => { entry.insert((kind, id)); true }
        Entry::Occupied(entry) => entry.get().0 == kind && entry.get().1 == id,
    }
}
pub fn release_pin(pin: &str, id: Uuid) {
    let owned = pins().get(pin).is_some_and(|entry| entry.value().1 == id);
    if owned { pins().remove(pin); }
}

#[derive(Clone)]
pub struct ArcadeRoomManager { inner: Arc<Inner> }
struct Inner {
    rooms: DashMap<Uuid, Arc<Mutex<ArcadeRoom>>>,
    pins: DashMap<String, Uuid>,
    socket_sessions: DashMap<String, (Uuid, String, SessionRole)>,
    host_sockets: DashMap<String, Uuid>,
    host_key_rooms: DashMap<String, Uuid>,
    create_lock: Mutex<()>,
    io: SocketIo,
    pool: PgPool,
}

struct ArcadeRoom {
    id: Uuid,
    pin: String,
    game_id: GameId,
    phase: Phase,
    created_at: DateTime<Utc>,
    started_at: Option<DateTime<Utc>>,
    podium_at: Option<DateTime<Utc>>,
    closed_at: Option<DateTime<Utc>>,
    host_sid: String,
    host_key_hash: String,
    host_token_hash: Vec<u8>,
    host_rejoin_hash: Vec<u8>,
    host_disconnected_at: Option<DateTime<Utc>>,
    paused_at: Option<DateTime<Utc>>,
    resume_phase: Option<Phase>,
    ends_at_ms: Option<i64>,
    generation: u64,
    locked: bool,
    history_saved: bool,
    round_index: usize,
    round_count: usize,
    round_items: Vec<usize>,
    players: HashMap<String, ArcadePlayer>,
    player_order: Vec<String>,
    blocked_names: HashSet<String>,
    blocked_ip_hashes: HashSet<String>,
    team_scores: [i64; 2],
    board: Vec<BoardTile>,
    active_tile: Option<String>,
    results: Option<RoundResult>,
}
struct ArcadePlayer {
    id: String,
    nickname: String,
    avatar: Option<String>,
    sid: String,
    rejoin_hash: Vec<u8>,
    ip_hash: String,
    connected: bool,
    score: i64,
    streak: u32,
    team: usize,
    answered: bool,
    answer: Option<Value>,
    answer_at_ms: Option<i64>,
    disconnected_at: Option<DateTime<Utc>>,
    position: usize,
    guessed: HashSet<String>,
    chances: u8,
    last_correct: Option<bool>,
    last_reveal: Option<Value>,
}
#[derive(Clone)]
struct BoardTile { id: String, item_id: String, category: String, value: i64, done: bool }
struct RoundResult {
    correct_answer: Option<Value>,
    trap: Option<bool>,
    explanation: String,
    timed_out: bool,
    answered_by: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateRoomResult {
    pub room_id: String, pub pin: String, pub host_token: String, pub rejoin_token: String,
    pub game_id: GameId, pub title: String, pub question_count: usize, pub snapshot: Value,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinRoomResult {
    pub room_id: String, pub player_id: String, pub rejoin_token: String,
    pub game_id: GameId, pub title: String, pub snapshot: Value,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResumeResult {
    pub player_id: Option<String>, pub pin: String, pub room_id: String,
    pub game_id: GameId, pub title: String, pub state: String, pub snapshot: Value,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicRoom {
    pub pin: String, pub game_id: GameId, pub quiz_title: String,
    pub player_count: usize, pub locked: bool, pub state: String,
}

impl ArcadeRoomManager {
    pub fn new(io: SocketIo, pool: PgPool) -> Self {
        Self { inner: Arc::new(Inner {
            rooms: DashMap::new(), pins: DashMap::new(), socket_sessions: DashMap::new(),
            host_sockets: DashMap::new(), host_key_rooms: DashMap::new(), create_lock: Mutex::new(()), io, pool,
        }) }
    }

    pub async fn create_room(&self, sid: &str, game_id: GameId, host_key_hash: &str) -> AppResult<CreateRoomResult> {
        if !game_id.live() { return Err(AppError::Validation("This arcade game uses pass-and-play mode.".into())); }
        if self.inner.host_sockets.contains_key(sid) || self.inner.host_key_rooms.contains_key(host_key_hash) {
            return Err(AppError::Conflict("This session already hosts an active room.".into()));
        }
        let _guard = self.inner.create_lock.lock().await;
        if self.inner.host_key_rooms.contains_key(host_key_hash) { return Err(AppError::Conflict("This session already hosts an active room.".into())); }
        let id = Uuid::new_v4();
        let pin = self.unique_pin(id);
        let host_token = random_token();
        let rejoin_token = random_token();
        let round_count = if game_id == GameId::TrueFalseRush { 1 } else if game_id == GameId::Jeopardy { 18 } else { STANDARD_ROUNDS };
        let mut room = ArcadeRoom {
            id, pin: pin.clone(), game_id, phase: Phase::Lobby, created_at: Utc::now(), started_at: None,
            podium_at: None, closed_at: None, host_sid: sid.to_owned(), host_key_hash: host_key_hash.to_owned(),
            host_token_hash: token_hash(&host_token), host_rejoin_hash: token_hash(&rejoin_token),
            host_disconnected_at: None, paused_at: None, resume_phase: None, ends_at_ms: None, generation: 0,
            locked: false, history_saved: false, round_index: 0, round_count, round_items: make_round_items(game_id),
            players: HashMap::new(), player_order: Vec::new(), blocked_names: HashSet::new(), blocked_ip_hashes: HashSet::new(),
            team_scores: [0, 0], board: if game_id == GameId::Jeopardy { make_board() } else { Vec::new() }, active_tile: None, results: None,
        };
        if game_id == GameId::Jeopardy { room.round_count = room.board.len(); }
        let Some(socket) = self.socket_by_sid(sid) else {
            release_pin(&pin, id);
            return Err(AppError::Unavailable);
        };
        if socket.join(room_socket(id)).is_err() {
            release_pin(&pin, id);
            return Err(AppError::Unavailable);
        }
        let snapshot = snapshot(&room, Viewer::Host);
        self.inner.rooms.insert(id, Arc::new(Mutex::new(room)));
        self.inner.pins.insert(pin.clone(), id);
        self.inner.host_key_rooms.insert(host_key_hash.to_owned(), id);
        self.inner.host_sockets.insert(sid.to_owned(), id);
        self.inner.socket_sessions.insert(sid.to_owned(), (id, "host".into(), SessionRole::Host));
        Ok(CreateRoomResult {
            room_id: id.to_string(), pin, host_token, rejoin_token, game_id, title: game_id.title().to_owned(),
            question_count: snapshot["roundCount"].as_u64().unwrap_or(round_count as u64) as usize, snapshot,
        })
    }

    fn unique_pin(&self, id: Uuid) -> String {
        let mut rng = OsRng;
        loop {
            let pin = rng.gen_range(100_000..1_000_000).to_string();
            if reserve_pin(&pin, id, PinKind::Arcade) { return pin; }
        }
    }

    pub async fn join_player(&self, sid: &str, pin: &str, nickname: &str, avatar: Option<&str>, ip_hash: &str, expected_game: Option<GameId>) -> AppResult<JoinRoomResult> {
        if pin.len() != 6 || !pin.bytes().all(|byte| byte.is_ascii_digit()) { return Err(AppError::NotFound); }
        let room_id = self.inner.pins.get(pin).map(|entry| *entry).ok_or(AppError::NotFound)?;
        let handle = self.inner.rooms.get(&room_id).map(|entry| entry.value().clone()).ok_or(AppError::NotFound)?;
        let clean = normalize_nickname(nickname)?;
        let avatar = normalize_avatar(avatar)?;
        let mut room = handle.lock().await;
        if expected_game.is_some_and(|expected| room.game_id != expected) {
            return Err(AppError::Conflict("This PIN belongs to a different game.".into()));
        }
        if room.phase != Phase::Lobby || room.locked { return Err(AppError::Conflict("This room is no longer accepting players.".into())); }
        let normalized = clean.to_lowercase();
        if room.blocked_names.contains(&normalized) || room.blocked_ip_hashes.contains(ip_hash) { return Err(AppError::Forbidden); }
        let socket = self.socket_by_sid(sid).ok_or(AppError::Unavailable)?;
        if let Some((existing_room, player_id, role)) = self.inner.socket_sessions.get(sid).map(|entry| entry.value().clone()) {
            if existing_room == room.id && role == SessionRole::Player {
                if let Some(existing) = room.players.get_mut(&player_id) {
                    if existing.nickname.to_lowercase() == normalized {
                        let token = random_token();
                        existing.sid = sid.to_owned(); existing.rejoin_hash = token_hash(&token);
                        existing.avatar = avatar.clone(); existing.connected = true; existing.disconnected_at = None;
                        socket.join(room_socket(room.id)).map_err(|_| AppError::Unavailable)?;
                        let result_snapshot = snapshot(&room, Viewer::Player(&player_id));
                        self.broadcast(&room);
                        return Ok(JoinRoomResult { room_id: room.id.to_string(), player_id, rejoin_token: token, game_id: room.game_id, title: room.game_id.title().to_owned(), snapshot: result_snapshot });
                    }
                }
            }
        }
        // A socket represents one seat. Do not leave two players (or a host and
        // a player) sharing the same socket when a different name is submitted.
        if self.inner.socket_sessions.contains_key(sid) {
            return Err(AppError::Conflict("This session is already in a game.".into()));
        }
        let same_name = room.players.iter().find(|(_, player)| player.nickname.to_lowercase() == normalized).map(|(key, player)| (key.clone(), player.connected));
        if same_name.as_ref().is_some_and(|(_, connected)| *connected) { return Err(AppError::Conflict("That nickname is already in this room. Try a small variation.".into())); }
        if same_name.is_none() && room.players.len() >= MAX_PLAYERS { return Err(AppError::Conflict("This room has reached its 200-player limit.".into())); }
        let (id, token, reclaimed) = match same_name {
            Some((existing_id, false)) => {
                let token = random_token();
                if let Some(player) = room.players.get_mut(&existing_id) {
                    player.sid = sid.to_owned(); player.rejoin_hash = token_hash(&token); player.avatar = avatar.clone();
                    player.connected = true; player.disconnected_at = None;
                }
                (existing_id, token, true)
            }
            _ => (Uuid::new_v4().to_string(), random_token(), false),
        };
        if !reclaimed {
            let team = if room.players.values().map(|player| player.team).filter(|team| *team == 0).count() <= room.players.values().map(|player| player.team).filter(|team| *team == 1).count() { 0 } else { 1 };
            let player = ArcadePlayer {
                id: id.clone(), nickname: clean.clone(), avatar: avatar.clone(), sid: sid.to_owned(), rejoin_hash: token_hash(&token),
                ip_hash: ip_hash.to_owned(), connected: true, score: 0, streak: 0, team, answered: false, answer: None,
                answer_at_ms: None, disconnected_at: None, position: 0, guessed: HashSet::new(), chances: 6,
                last_correct: None, last_reveal: None,
            };
            room.players.insert(id.clone(), player); room.player_order.push(id.clone());
        }
        let result_snapshot = snapshot(&room, Viewer::Player(&id));
        self.inner.socket_sessions.insert(sid.to_owned(), (room_id, id.clone(), SessionRole::Player));
        socket.join(room_socket(room.id)).map_err(|_| AppError::Unavailable)?;
        self.broadcast(&room);
        Ok(JoinRoomResult { room_id: room.id.to_string(), player_id: id, rejoin_token: token, game_id: room.game_id, title: room.game_id.title().to_owned(), snapshot: result_snapshot })
    }

    pub async fn resume(&self, sid: &str, room_id: &str, raw_token: &str, role: SessionRole, expected_game: GameId) -> AppResult<ResumeResult> {
        let id = Uuid::parse_str(room_id).map_err(|_| AppError::Unauthorized)?;
        let handle = self.inner.rooms.get(&id).map(|entry| entry.value().clone()).ok_or(AppError::NotFound)?;
        let mut room = handle.lock().await;
        if room.phase == Phase::Closed { return Err(AppError::NotFound); }
        if room.game_id != expected_game { return Err(AppError::Forbidden); }
        let socket = self.socket_by_sid(sid).ok_or(AppError::Unavailable)?;
        let provided = token_hash(raw_token);
        let player_id = match role {
            SessionRole::Host => {
                if provided.ct_eq(&room.host_rejoin_hash).unwrap_u8() != 1 { return Err(AppError::Unauthorized); }
                self.ensure_resume_session(sid, id, SessionRole::Host, "host")?;
                if !room.host_sid.is_empty() && room.host_sid != sid {
                    self.emit_to(&room.host_sid, "arcade:session:replaced", &json!({}));
                    self.leave_room_socket(&room.host_sid, id);
                    if self.inner.host_sockets.get(&room.host_sid).is_some_and(|entry| *entry == id) { self.inner.host_sockets.remove(&room.host_sid); }
                    if self.inner.socket_sessions.get(&room.host_sid).is_some_and(|entry| entry.value().0 == id && entry.value().2 == SessionRole::Host) { self.inner.socket_sessions.remove(&room.host_sid); }
                }
                room.host_sid = sid.to_owned(); room.host_disconnected_at = None;
                self.inner.host_sockets.insert(sid.to_owned(), id);
                if room.phase == Phase::Paused {
                    if let Some(paused_at) = room.paused_at.take() {
                        let offset = (Utc::now() - paused_at).num_milliseconds();
                        if let Some(end) = room.ends_at_ms.as_mut() { *end += offset; }
                    }
                    room.phase = room.resume_phase.take().unwrap_or(Phase::Lobby);
                    self.schedule_timer(&mut room);
                }
                None
            }
            SessionRole::Player => {
                let target_id = room.players.values().find(|player| provided.ct_eq(&player.rejoin_hash).unwrap_u8() == 1).map(|player| player.id.clone()).ok_or(AppError::Unauthorized)?;
                self.ensure_resume_session(sid, id, SessionRole::Player, &target_id)?;
                let player = room.players.get_mut(&target_id).ok_or(AppError::Unauthorized)?;
                if player.sid != sid {
                    self.emit_to(&player.sid, "arcade:session:replaced", &json!({}));
                    self.leave_room_socket(&player.sid, id);
                    if self.inner.socket_sessions.get(&player.sid).is_some_and(|entry| entry.value().0 == id && entry.value().1.as_str() == target_id.as_str() && entry.value().2 == SessionRole::Player) { self.inner.socket_sessions.remove(&player.sid); }
                }
                player.sid = sid.to_owned(); player.connected = true; player.disconnected_at = None;
                Some(target_id)
            }
        };
        let identity = player_id.clone().unwrap_or_else(|| "host".into());
        self.inner.socket_sessions.insert(sid.to_owned(), (id, identity, role));
        socket.join(room_socket(id)).map_err(|_| AppError::Unavailable)?;
        let viewer = player_id.as_deref().map(Viewer::Player).unwrap_or(Viewer::Host);
        let result_snapshot = snapshot(&room, viewer);
        self.broadcast(&room);
        Ok(ResumeResult { player_id, pin: room.pin.clone(), room_id: id.to_string(), game_id: room.game_id, title: room.game_id.title().to_owned(), state: room.phase.as_str().to_owned(), snapshot: result_snapshot })
    }

    fn ensure_resume_session(&self, sid: &str, room_id: Uuid, role: SessionRole, identity: &str) -> AppResult<()> {
        if let Some((existing_room, existing_identity, existing_role)) = self.inner.socket_sessions.get(sid).map(|entry| entry.value().clone()) {
            if existing_room != room_id || existing_role != role || existing_identity.as_str() != identity {
                return Err(AppError::Conflict("This session is already in a game.".into()));
            }
        }
        if self.inner.host_sockets.get(sid).is_some_and(|entry| *entry != room_id || role != SessionRole::Host) {
            return Err(AppError::Conflict("This session is already in a game.".into()));
        }
        Ok(())
    }

    pub async fn host_command(&self, sid: &str, host_token: &str, command: HostCommand) -> AppResult<()> {
        let (room_id, identity, role) = self.inner.socket_sessions.get(sid).map(|entry| entry.value().clone()).ok_or(AppError::Unauthorized)?;
        if role != SessionRole::Host || identity != "host" { return Err(AppError::Forbidden); }
        let handle = self.inner.rooms.get(&room_id).map(|entry| entry.value().clone()).ok_or(AppError::NotFound)?;
        let mut room = handle.lock().await;
        if room.host_sid != sid || token_hash(host_token).ct_eq(&room.host_token_hash).unwrap_u8() != 1 { return Err(AppError::Forbidden); }
        match command {
            HostCommand::Start => {
                if room.phase != Phase::Lobby { return Err(AppError::Conflict("The game needs at least one player and an open lobby.".into())); }
                if room.players.is_empty() { return Err(AppError::Conflict("The game needs at least one player and an open lobby.".into())); }
                if matches!(room.game_id, GameId::TugOfWar | GameId::Jeopardy) && !both_teams_present(&room) {
                    return Err(AppError::Conflict("Both teams need at least one player.".into()));
                }
                self.begin_room(&mut room);
            }
            HostCommand::Next => self.next_room(&mut room)?,
            HostCommand::Skip => self.skip_room(&mut room)?,
            HostCommand::Pause => {
                if !matches!(room.phase, Phase::Question | Phase::Board) { return Err(AppError::Conflict("This game cannot be paused right now.".into())); }
                self.pause_room(&mut room, Utc::now());
            }
            HostCommand::Resume => {
                if room.phase != Phase::Paused { return Err(AppError::Conflict("The game is not paused.".into())); }
                let elapsed = room.paused_at.take().map(|at| (Utc::now() - at).num_milliseconds()).unwrap_or(0);
                if let Some(end) = room.ends_at_ms.as_mut() { *end += elapsed; }
                room.phase = room.resume_phase.take().unwrap_or(Phase::Question); self.schedule_timer(&mut room);
            }
            HostCommand::Lock(locked) => room.locked = locked,
            HostCommand::Kick { player_id, ban } => {
                let player = room.players.remove(&player_id).ok_or(AppError::NotFound)?;
                room.player_order.retain(|id| id != &player_id);
                if ban { room.blocked_names.insert(player.nickname.to_lowercase()); }
                self.emit_to(&player.sid, "arcade:room:closed", &json!({"reason":"The host removed you from this room.","code":"removed_by_host"}));
                self.leave_room_socket(&player.sid, room.id); self.inner.socket_sessions.remove(&player.sid);
                if room.phase == Phase::Question && all_answered(&room) { self.finalize_standard(&mut room); }
            }
            HostCommand::End => {
                if room.phase == Phase::Closed { return Err(AppError::Conflict("The room is already closed.".into())); }
                room.generation = room.generation.wrapping_add(1); room.ends_at_ms = None;
                if room.started_at.is_some() && room.phase != Phase::Podium { self.show_podium(&mut room); }
                else { room.phase = Phase::Closed; room.closed_at = Some(Utc::now()); }
            }
            HostCommand::Replay => {
                if room.phase != Phase::Podium { return Err(AppError::Conflict("The game is not ready to replay.".into())); }
                self.reset_to_lobby(&mut room);
            }
        }
        self.broadcast(&room);
        Ok(())
    }

    pub async fn player_answer(&self, sid: &str, answer: Value) -> AppResult<()> {
        validate_answer_payload(&answer)?;
        let (room_id, player_id, role) = self.inner.socket_sessions.get(sid).map(|entry| entry.value().clone()).ok_or(AppError::Unauthorized)?;
        if role != SessionRole::Player { return Err(AppError::Forbidden); }
        let handle = self.inner.rooms.get(&room_id).map(|entry| entry.value().clone()).ok_or(AppError::NotFound)?;
        let mut room = handle.lock().await;
        if room.phase != Phase::Question { return Err(AppError::Conflict("The question is closed.".into())); }
        let now = now_ms();
        if room.ends_at_ms.is_some_and(|end| now > end) {
            self.timeout_room(&mut room); self.broadcast(&room); return Err(AppError::Conflict("Time is up for this question.".into()));
        }
        let player = room.players.get(&player_id).ok_or(AppError::Unauthorized)?;
        if !player.connected || player.sid != sid { return Err(AppError::Unauthorized); }
        match room.game_id {
            GameId::TrueFalseRush => self.answer_rush(&mut room, &player_id, answer)?,
            GameId::Jeopardy => self.answer_jeopardy(&mut room, &player_id, answer)?,
            GameId::Hangman => self.answer_hangman(&mut room, &player_id, answer)?,
            _ => self.answer_standard(&mut room, &player_id, answer)?,
        }
        self.broadcast(&room);
        Ok(())
    }

    pub async fn choose_tile(&self, sid: &str, tile_id: &str) -> AppResult<()> {
        let (room_id, player_id, role) = self.inner.socket_sessions.get(sid).map(|entry| entry.value().clone()).ok_or(AppError::Unauthorized)?;
        if role != SessionRole::Player { return Err(AppError::Forbidden); }
        let handle = self.inner.rooms.get(&room_id).map(|entry| entry.value().clone()).ok_or(AppError::NotFound)?;
        let mut room = handle.lock().await;
        if room.game_id != GameId::Jeopardy || room.phase != Phase::Board { return Err(AppError::Conflict("Choose a tile when the board is open.".into())); }
        if !room.players.get(&player_id).is_some_and(|player| player.connected && player.sid == sid) {
            return Err(AppError::Unauthorized);
        }
        let tile = room.board.iter().find(|tile| tile.id == tile_id).ok_or(AppError::NotFound)?;
        if tile.done { return Err(AppError::Conflict("This tile has already been played.".into())); }
        room.active_tile = Some(tile_id.to_owned()); room.phase = Phase::Question; room.results = None;
        room.generation = room.generation.wrapping_add(1); room.ends_at_ms = Some(now_ms() + JEOPARDY_SECONDS * 1000);
        for player in room.players.values_mut() { player.answered = false; player.answer = None; player.answer_at_ms = None; player.last_correct = None; }
        self.schedule_timer(&mut room); self.broadcast(&room);
        Ok(())
    }

    pub async fn leave_player(&self, sid: &str) -> Option<Uuid> {
        let Some((room_id, player_id, role)) = self.inner.socket_sessions.get(sid).map(|entry| entry.value().clone()) else { return None; };
        if role != SessionRole::Player { return None; }
        self.inner.socket_sessions.remove(sid);
        if let Some(handle) = self.inner.rooms.get(&room_id).map(|entry| entry.value().clone()) {
            let mut room = handle.lock().await;
            if room.phase == Phase::Lobby { room.players.remove(&player_id); room.player_order.retain(|id| id != &player_id); }
            else if let Some(player) = room.players.get_mut(&player_id) { player.connected = false; player.disconnected_at = Some(Utc::now()); }
            if room.phase == Phase::Question && all_answered(&room) { self.finalize_standard(&mut room); }
            self.broadcast(&room);
        }
        Some(room_id)
    }

    pub async fn disconnect(&self, sid: &str) {
        let Some((room_id, identity, role)) = self.inner.socket_sessions.remove(sid).map(|(_, value)| value) else { return; };
        if let Some(handle) = self.inner.rooms.get(&room_id).map(|entry| entry.value().clone()) {
            let mut room = handle.lock().await;
            match role {
                SessionRole::Host if room.host_sid == sid => {
                    self.inner.host_sockets.remove(sid);
                    if !matches!(room.phase, Phase::Closed | Phase::Podium) { room.host_disconnected_at = Some(Utc::now()); }
                }
                SessionRole::Player => if let Some(player) = room.players.get_mut(&identity) {
                    if player.sid == sid { player.connected = false; player.disconnected_at = Some(Utc::now()); }
                },
                _ => {}
            }
            if room.phase == Phase::Question && all_answered(&room) { self.finalize_standard(&mut room); }
            self.broadcast(&room);
        }
    }

    pub async fn public_info(&self, pin: &str) -> Option<PublicRoom> {
        let id = self.inner.pins.get(pin).map(|entry| *entry)?;
        let handle = self.inner.rooms.get(&id).map(|entry| entry.value().clone())?;
        let room = handle.lock().await;
        Some(PublicRoom { pin: room.pin.clone(), game_id: room.game_id, quiz_title: room.game_id.title().to_owned(), player_count: room.players.len(), locked: room.locked, state: room.phase.as_str().into() })
    }

    pub async fn sweeper(&self) {
        let mut interval = tokio::time::interval(Duration::from_secs(5));
        loop {
            interval.tick().await;
            let rooms: Vec<(Uuid, Arc<Mutex<ArcadeRoom>>)> = self.inner.rooms.iter().map(|entry| (*entry.key(), entry.value().clone())).collect();
            for (id, handle) in rooms {
                let mut remove = false;
                {
                    let mut room = handle.lock().await;
                    let now = Utc::now();
                    let age = now - room.created_at;
                    if room.phase == Phase::Closed && room.closed_at.is_some_and(|at| now - at >= chrono::Duration::from_std(CLOSED_TTL).unwrap()) { remove = true; }
                    else if room.phase == Phase::Podium && room.podium_at.is_some_and(|at| now - at >= chrono::Duration::from_std(PODIUM_TTL).unwrap()) { remove = true; }
                    else if room.phase == Phase::Lobby && ((room.players.is_empty() && age >= chrono::Duration::from_std(LOBBY_TTL).unwrap()) || (room.started_at.is_none() && age >= chrono::Duration::from_std(START_TTL).unwrap())) {
                        room.phase = Phase::Closed; room.closed_at = Some(now);
                    } else if room.phase != Phase::Closed && room.phase != Phase::Podium && room.host_disconnected_at.is_some_and(|at| now - at >= chrono::Duration::from_std(HOST_CLOSE_TTL).unwrap()) {
                        room.generation = room.generation.wrapping_add(1); room.ends_at_ms = None;
                        room.phase = Phase::Closed; room.closed_at = Some(now);
                    } else if matches!(room.phase, Phase::Question | Phase::Board) && room.host_disconnected_at.is_some_and(|at| now - at >= chrono::Duration::from_std(HOST_GRACE).unwrap()) {
                        self.pause_room(&mut room, now);
                    } else if room.phase == Phase::Question && room.ends_at_ms.is_some_and(|end| now_ms() > end) {
                        self.timeout_room(&mut room);
                    }
                    if room.phase == Phase::Lobby {
                        let grace = chrono::Duration::seconds(45);
                        room.players.retain(|_, player| player.connected || player.disconnected_at.is_none_or(|at| now - at < grace));
                        let valid_ids: HashSet<String> = room.players.keys().cloned().collect();
                        room.player_order.retain(|id| valid_ids.contains(id));
                    }
                    if !remove { self.broadcast(&room); }
                }
                if remove { self.remove_room(id); }
            }
            if self.inner.socket_sessions.len() > 50_000 { self.inner.socket_sessions.retain(|_, (room_id, _, _)| self.inner.rooms.contains_key(room_id)); }
        }
    }

    fn remove_room(&self, id: Uuid) {
        self.inner.rooms.remove(&id);
        self.inner.pins.retain(|_, room_id| *room_id != id);
        self.inner.host_sockets.retain(|_, room_id| *room_id != id);
        self.inner.host_key_rooms.retain(|_, room_id| *room_id != id);
        self.inner.socket_sessions.retain(|_, (room_id, _, _)| *room_id != id);
        release_pin_for_id(id);
    }

    fn begin_room(&self, room: &mut ArcadeRoom) {
        room.started_at = Some(Utc::now()); room.podium_at = None; room.closed_at = None; room.history_saved = false;
        room.round_index = 0; room.results = None; room.active_tile = None; room.ends_at_ms = None; room.team_scores = [0, 0];
        for player in room.players.values_mut() {
            player.score = 0; player.streak = 0; player.answered = false; player.answer = None; player.answer_at_ms = None;
            player.position = 0; player.guessed.clear(); player.chances = 6; player.last_correct = None; player.last_reveal = None;
        }
        for tile in &mut room.board { tile.done = false; }
        match room.game_id {
            GameId::Jeopardy => { room.phase = Phase::Board; room.round_index = 0; }
            GameId::TrueFalseRush => self.begin_rush(room),
            _ => self.start_standard(room),
        }
    }

    fn start_standard(&self, room: &mut ArcadeRoom) {
        room.phase = Phase::Question; room.results = None; room.active_tile = None;
        room.generation = room.generation.wrapping_add(1);
        let seconds = match room.game_id { GameId::Hangman => HANGMAN_SECONDS, _ => QUESTION_SECONDS };
        room.ends_at_ms = Some(now_ms() + seconds * 1000);
        for player in room.players.values_mut() {
            player.answered = false; player.answer = None; player.answer_at_ms = None; player.last_correct = None; player.last_reveal = None;
            if room.game_id == GameId::Hangman { player.guessed.clear(); player.chances = 6; }
        }
        self.schedule_timer(room);
    }

    fn begin_rush(&self, room: &mut ArcadeRoom) {
        room.phase = Phase::Question; room.results = None; room.round_index = 0;
        room.generation = room.generation.wrapping_add(1); room.ends_at_ms = Some(now_ms() + RUSH_SECONDS * 1000);
        for player in room.players.values_mut() { player.position = 0; player.streak = 0; player.answered = false; player.answer = None; player.last_correct = None; player.last_reveal = None; }
        self.schedule_timer(room);
    }

    fn next_room(&self, room: &mut ArcadeRoom) -> AppResult<()> {
        if room.phase != Phase::Results { return Err(AppError::Conflict("The next round is not ready yet.".into())); }
        if room.game_id == GameId::Jeopardy {
            room.active_tile = None; room.results = None; room.ends_at_ms = None; room.generation = room.generation.wrapping_add(1);
            if room.board.iter().all(|tile| tile.done) { self.show_podium(room); } else { room.phase = Phase::Board; }
            return Ok(());
        }
        room.round_index += 1;
        if room.round_index >= room.round_count { self.show_podium(room); } else { self.start_standard(room); }
        Ok(())
    }

    fn skip_room(&self, room: &mut ArcadeRoom) -> AppResult<()> {
        if room.phase != Phase::Question { return Err(AppError::Conflict("There is no open question to skip.".into())); }
        self.timeout_room(room); Ok(())
    }

    fn timeout_room(&self, room: &mut ArcadeRoom) {
        match room.game_id {
            GameId::TrueFalseRush => self.show_podium(room),
            GameId::Jeopardy => self.resolve_jeopardy_timeout(room),
            _ => self.finalize_standard(room),
        }
    }

    fn answer_standard(&self, room: &mut ArcadeRoom, player_id: &str, answer: Value) -> AppResult<()> {
        if room.game_id == GameId::TugOfWar && !answer.is_boolean() { return Err(AppError::Validation("Tug of War answers must be true or false.".into())); }
        if room.game_id == GameId::WordScramble && !answer.is_string() { return Err(AppError::Validation("Word Scramble answers must be text.".into())); }
        let player = room.players.get_mut(player_id).ok_or(AppError::Unauthorized)?;
        if player.answered { return Err(AppError::Conflict("Your answer has already been received.".into())); }
        player.answered = true; player.answer = Some(answer); player.answer_at_ms = Some(now_ms());
        if all_answered(room) { self.finalize_standard(room); }
        Ok(())
    }

    fn answer_hangman(&self, room: &mut ArcadeRoom, player_id: &str, answer: Value) -> AppResult<()> {
        let given = answer.as_str().ok_or_else(|| AppError::Validation("Answer must be a letter or the whole word.".into()))?.trim().to_owned();
        if given.is_empty() || given.chars().count() > 120 { return Err(AppError::Validation("Answer must be a letter or the whole word.".into())); }
        let word = room.current_word().ok_or(AppError::NotFound)?.word.clone();
        let player = room.players.get_mut(player_id).ok_or(AppError::Unauthorized)?;
        if player.answered { return Err(AppError::Conflict("Your answer has already been received.".into())); }
        if normalize_answer(&given) == normalize_answer(&word) {
            player.answered = true; player.answer = Some(Value::String(given)); player.answer_at_ms = Some(now_ms()); player.last_correct = Some(true);
        } else if given.chars().count() == 1 && given.chars().next().is_some_and(char::is_alphabetic) {
            let letter = given.to_lowercase(); player.guessed.insert(letter.clone());
            if !word.to_lowercase().contains(&letter) { player.chances = player.chances.saturating_sub(1); }
            if player.chances == 0 { player.answered = true; player.last_correct = Some(false); }
        } else {
            player.chances = player.chances.saturating_sub(1);
            if player.chances == 0 { player.answered = true; player.last_correct = Some(false); }
        }
        if all_answered(room) { self.finalize_standard(room); }
        Ok(())
    }

    fn answer_rush(&self, room: &mut ArcadeRoom, player_id: &str, answer: Value) -> AppResult<()> {
        let given = answer.as_bool().ok_or_else(|| AppError::Validation("True or False Rush answers must be true or false.".into()))?;
        let item = room.rush_item_for(player_id).ok_or(AppError::NotFound)?;
        let correct = given == item.is_true;
        let player = room.players.get_mut(player_id).ok_or(AppError::Unauthorized)?;
        if correct {
            let points = 750 + (player.streak.min(5) as i64) * 50;
            player.score = player.score.saturating_add(points); player.streak = player.streak.saturating_add(1);
        } else { player.streak = 0; }
        player.position = player.position.saturating_add(1); player.last_correct = Some(correct);
        player.last_reveal = Some(json!({"correct":correct,"answer":item.is_true})); player.answer = Some(answer); player.answered = false;
        Ok(())
    }

    fn answer_jeopardy(&self, room: &mut ArcadeRoom, player_id: &str, answer: Value) -> AppResult<()> {
        if room.phase != Phase::Question { return Err(AppError::Conflict("The clue is closed.".into())); }
        let player = room.players.get(player_id).ok_or(AppError::Unauthorized)?;
        if player.answered { return Err(AppError::Conflict("Your answer has already been received.".into())); }
        let tile_id = room.active_tile.clone().ok_or(AppError::NotFound)?;
        let item = room.tile_item(&tile_id).ok_or(AppError::NotFound)?;
        let given = answer.as_str().ok_or_else(|| AppError::Validation("Jeopardy answers must be text.".into()))?;
        let correct = normalize_answer(given) == normalize_answer(&item.answer);
        let base = item.value.saturating_mul(10);
        let team = player.team;
        let player = room.players.get_mut(player_id).ok_or(AppError::Unauthorized)?;
        player.answered = true; player.answer = Some(answer); player.answer_at_ms = Some(now_ms()); player.last_correct = Some(correct);
        if correct {
            let points = if item.trap { base.saturating_mul(2) } else { base };
            player.score = player.score.saturating_add(points); player.streak = player.streak.saturating_add(1);
            room.team_scores[team] = room.team_scores[team].saturating_add(points);
        } else {
            player.streak = 0;
            if item.trap { player.score = player.score.saturating_sub(base).max(0); room.team_scores[team] = room.team_scores[team].saturating_sub(base).max(0); }
        }
        if let Some(tile) = room.board.iter_mut().find(|tile| tile.id == tile_id) { tile.done = true; }
        room.phase = Phase::Results; room.ends_at_ms = None; room.generation = room.generation.wrapping_add(1);
        room.results = Some(RoundResult { correct_answer: Some(Value::String(item.answer.clone())), trap: Some(item.trap), explanation: item.explanation.clone(), timed_out: false, answered_by: Some(player_id.to_owned()) });
        Ok(())
    }

    fn resolve_jeopardy_timeout(&self, room: &mut ArcadeRoom) {
        let Some(tile_id) = room.active_tile.clone() else { self.show_podium(room); return; };
        let Some(item) = room.tile_item(&tile_id) else { self.show_podium(room); return; };
        if let Some(tile) = room.board.iter_mut().find(|tile| tile.id == tile_id) { tile.done = true; }
        room.phase = Phase::Results; room.ends_at_ms = None; room.generation = room.generation.wrapping_add(1);
        room.results = Some(RoundResult { correct_answer: Some(Value::String(item.answer.clone())), trap: Some(item.trap), explanation: item.explanation.clone(), timed_out: true, answered_by: None });
    }

    fn finalize_standard(&self, room: &mut ArcadeRoom) {
        if room.phase != Phase::Question || !matches!(room.game_id, GameId::Hangman | GameId::WordScramble | GameId::TugOfWar) { return; }
        let end = room.ends_at_ms.unwrap_or_else(now_ms);
        let seconds = if room.game_id == GameId::Hangman { HANGMAN_SECONDS } else { QUESTION_SECONDS };
        let correct_answer = match room.game_id {
            GameId::Hangman => room.current_word().map(|item| Value::String(item.word.clone())),
            GameId::WordScramble => room.current_word().map(|item| Value::String(item.word.clone())),
            GameId::TugOfWar => room.current_trivia().map(|item| Value::Bool(item.is_true)),
            _ => None,
        };
        let explanation = match room.game_id {
            GameId::Hangman | GameId::WordScramble => room.current_word().map(|item| item.hint.clone()).unwrap_or_default(),
            GameId::TugOfWar => room.current_trivia().map(|item| item.explanation.clone()).unwrap_or_default(),
            _ => String::new(),
        };
        room.generation = room.generation.wrapping_add(1); room.phase = Phase::Results; room.ends_at_ms = None;
        let ids: Vec<String> = room.player_order.iter().filter(|id| room.players.contains_key(*id)).cloned().collect();
        for id in ids {
            let correct = {
                let player = room.players.get(&id).expect("player order contains player");
                match room.game_id {
                    GameId::Hangman => player.last_correct == Some(true),
                    GameId::WordScramble => room.current_word().is_some_and(|item| player.answer.as_ref().is_some_and(|answer| answer.as_str().is_some_and(|given| normalize_answer(given) == normalize_answer(&item.word)))),
                    GameId::TugOfWar => room.current_trivia().is_some_and(|item| player.answer.as_ref().and_then(Value::as_bool) == Some(item.is_true)),
                    _ => false,
                }
            };
            let player = room.players.get_mut(&id).expect("player order contains player");
            player.last_correct = Some(correct);
            if correct {
                let answered_at = player.answer_at_ms.unwrap_or(end);
                let fraction = ((end - answered_at).max(0) as f64 / (seconds * 1000) as f64).clamp(0.0, 1.0);
                let base = if room.game_id == GameId::Hangman { 500 + i64::from(player.chances) * 100 } else { 1000 };
                let points = (base as f64 * (0.5 + fraction * 0.5)).round() as i64 + (player.streak.min(5) as i64) * 50;
                player.score = player.score.saturating_add(points); player.streak = player.streak.saturating_add(1);
                if room.game_id == GameId::TugOfWar { let team = player.team; room.team_scores[team] = room.team_scores[team].saturating_add(points); }
            } else { player.streak = 0; }
        }
        room.results = Some(RoundResult { correct_answer, trap: None, explanation, timed_out: end <= now_ms() && !all_answered(room), answered_by: None });
    }

    fn show_podium(&self, room: &mut ArcadeRoom) {
        if room.phase == Phase::Podium { return; }
        room.generation = room.generation.wrapping_add(1); room.phase = Phase::Podium; room.ends_at_ms = None; room.podium_at = Some(Utc::now()); room.results = None;
        if room.started_at.is_some() && !room.history_saved && !room.players.is_empty() { room.history_saved = true; self.save_history(room); }
    }

    fn reset_to_lobby(&self, room: &mut ArcadeRoom) {
        room.phase = Phase::Lobby; room.created_at = Utc::now(); room.started_at = None; room.podium_at = None; room.closed_at = None; room.history_saved = false;
        room.paused_at = None; room.resume_phase = None; room.host_disconnected_at = None; room.locked = false;
        room.round_index = 0; room.ends_at_ms = None; room.results = None; room.active_tile = None; room.team_scores = [0, 0]; room.generation = room.generation.wrapping_add(1);
        // A replay is a fresh round, not the previous questions with scores only
        // cleared. Invalidate old timers first, then build a new item/board set.
        room.round_items = make_round_items(room.game_id);
        if room.game_id == GameId::Jeopardy {
            room.board = make_board(); room.round_count = room.board.len();
        } else {
            room.round_count = if room.game_id == GameId::TrueFalseRush { 1 } else { STANDARD_ROUNDS.min(room.round_items.len()) };
        }
        for player in room.players.values_mut() {
            player.score = 0; player.streak = 0; player.answered = false; player.answer = None; player.answer_at_ms = None;
            player.position = 0; player.guessed.clear(); player.chances = 6; player.last_correct = None; player.last_reveal = None;
        }
    }

    fn pause_room(&self, room: &mut ArcadeRoom, at: DateTime<Utc>) {
        let now = at.timestamp_millis();
        // Freeze the remaining time at the pause instant. Resume adds the
        // paused duration back, so a paused question cannot expire in the
        // background and then reappear with an already-expired deadline.
        room.ends_at_ms = room.ends_at_ms.map(|end| now + (end - now).max(0));
        room.generation = room.generation.wrapping_add(1);
        room.resume_phase = Some(room.phase);
        room.phase = Phase::Paused;
        room.paused_at = Some(at);
    }

    fn schedule_timer(&self, room: &mut ArcadeRoom) {
        room.generation = room.generation.wrapping_add(1);
        let generation = room.generation; let id = room.id;
        let delay = room.ends_at_ms.map(|end| (end - now_ms()).max(50) as u64).unwrap_or(1_000);
        let manager = self.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(delay)).await;
            let Some(handle) = manager.inner.rooms.get(&id).map(|entry| entry.value().clone()) else { return; };
            let mut room = handle.lock().await;
            if room.generation != generation || room.phase != Phase::Question { return; }
            manager.timeout_room(&mut room); manager.broadcast(&room);
        });
    }

    fn save_history(&self, room: &ArcadeRoom) {
        let pool = self.inner.pool.clone(); let title = format!("Arcade · {}", room.game_id.title());
        let player_count = room.players.len().min(MAX_PLAYERS) as i16;
        let top_scores = Value::Array(leaderboard(room).into_iter().take(10).map(|player| json!({"nickname":player["nickname"],"score":player["score"],"rank":player["rank"]})).collect());
        tokio::spawn(async move {
            if let Err(error) = sqlx::query("INSERT INTO game_history(quiz_id,quiz_title,player_count,top_scores) VALUES($1,$2,$3,$4)")
                .bind(Option::<Uuid>::None).bind(title).bind(player_count).bind(top_scores).execute(&pool).await {
                tracing::warn!(%error, "could not persist completed arcade history");
            }
        });
    }

    fn broadcast(&self, room: &ArcadeRoom) {
        if !room.host_sid.is_empty() { let payload = snapshot(room, Viewer::Host); self.emit_to(&room.host_sid, "arcade:snapshot", &payload); }
        for player in room.players.values() {
            if player.connected { let payload = snapshot(room, Viewer::Player(&player.id)); self.emit_to(&player.sid, "arcade:snapshot", &payload); }
        }
    }
    fn socket_by_sid(&self, sid: &str) -> Option<SocketRef> { socket_by_sid(&self.inner.io, sid) }
    fn leave_room_socket(&self, sid: &str, id: Uuid) { if let Some(socket) = self.socket_by_sid(sid) { let _ = socket.leave(room_socket(id)); } }
    fn emit_to<T: Serialize>(&self, sid: &str, event: &str, payload: &T) { emit_to_socket(&self.inner.io, sid, event, payload); }
}

#[derive(Debug)]
pub enum HostCommand { Start, Next, Skip, Pause, Resume, Lock(bool), Kick { player_id: String, ban: bool }, End, Replay }

#[derive(Clone, Copy)]
enum Viewer<'a> { Host, Player(&'a str) }

impl ArcadeRoom {
    fn current_word(&self) -> Option<&'static WordItem> {
        if !self.game_id.words() { return None; }
        let index = *self.round_items.get(self.round_index)?;
        content().words.get(index)
    }
    fn current_trivia(&self) -> Option<&'static TriviaItem> {
        if self.game_id.words() || self.game_id == GameId::Jeopardy { return None; }
        let index = *self.round_items.get(self.round_index)?;
        content().trivia.get(index)
    }
    fn rush_item_for(&self, player_id: &str) -> Option<&'static TriviaItem> {
        let position = self.players.get(player_id)?.position;
        let index = *self.round_items.get(position % self.round_items.len().max(1))?;
        content().trivia.get(index)
    }
    fn tile_item(&self, tile_id: &str) -> Option<&'static TriviaItem> {
        let item_id = self.board.iter().find(|tile| tile.id == tile_id)?.item_id.clone();
        content().trivia.iter().find(|item| item.id == item_id)
    }
}

fn make_round_items(game_id: GameId) -> Vec<usize> {
    let total = if game_id.words() { content().words.len() } else { content().trivia.len() };
    let mut indices: Vec<usize> = (0..total).collect(); indices.shuffle(&mut OsRng);
    if game_id == GameId::TrueFalseRush { indices } else { indices.truncate(STANDARD_ROUNDS.min(total)); indices }
}
fn board_item(tile: &BoardTile) -> Option<&'static TriviaItem> {
    content().trivia.iter().find(|item| item.id == tile.item_id)
}
fn make_board() -> Vec<BoardTile> {
    let mut categories: Vec<String> = content().trivia.iter().map(|item| item.category.clone()).collect();
    categories.sort(); categories.dedup();
    categories.retain(|category| content().trivia.iter().filter(|item| &item.category == category).count() >= 3);
    categories.shuffle(&mut OsRng); categories.truncate(6);
    let mut board = Vec::new();
    for category in categories {
        let mut items: Vec<&TriviaItem> = content().trivia.iter().filter(|item| item.category == category).collect();
        // Choose randomly first; only then sort the selected tiles by value for
        // display. Sorting before truncation would always choose the same cheap cards.
        items.shuffle(&mut OsRng); items.truncate(3); items.sort_by_key(|item| item.value);
        for item in items { board.push(BoardTile { id: Uuid::new_v4().to_string(), item_id: item.id.clone(), category: item.category.clone(), value: item.value, done: false }); }
    }
    ensure_special_tile(&mut board, |item| item.trap, |tile| board_item(tile).is_some_and(|item| item.trap), |tile| tile.value >= 500);
    ensure_special_tile(&mut board, |item| item.value >= 500, |tile| tile.value >= 500, |tile| board_item(tile).is_some_and(|item| item.trap));
    board
}
fn ensure_special_tile(
    board: &mut Vec<BoardTile>,
    wanted: impl Fn(&TriviaItem) -> bool,
    tile_wanted: impl Fn(&BoardTile) -> bool,
    protected: impl Fn(&BoardTile) -> bool,
) {
    if board.iter().any(|tile| tile_wanted(tile)) { return; }
    // Prefer a candidate from an existing category, but allow a global fallback
    // so a random category selection cannot produce a board without a trap or
    // bonus. Never replace the other kind of special tile during the repair.
    let categories: HashSet<String> = board.iter().map(|tile| tile.category.clone()).collect();
    let candidates: Vec<&TriviaItem> = content().trivia.iter()
        .filter(|item| wanted(item) && categories.contains(&item.category) && !board.iter().any(|tile| tile.item_id == item.id))
        .collect();
    let candidate = candidates.choose(&mut OsRng).copied().or_else(|| {
        let fallback: Vec<&TriviaItem> = content().trivia.iter()
            .filter(|item| wanted(item) && !board.iter().any(|tile| tile.item_id == item.id))
            .collect();
        fallback.choose(&mut OsRng).copied()
    });
    let Some(candidate) = candidate else { return; };
    let position = board.iter().position(|tile| tile.category == candidate.category && !tile_wanted(tile) && !protected(tile))
        .or_else(|| board.iter().position(|tile| !tile_wanted(tile) && !protected(tile)));
    let Some(position) = position else { return; };
    if let Some(tile) = board.get_mut(position) {
        let id = tile.id.clone();
        *tile = BoardTile { id, item_id: candidate.id.clone(), category: candidate.category.clone(), value: candidate.value, done: false };
    }
}

fn snapshot(room: &ArcadeRoom, viewer: Viewer<'_>) -> Value {
    let players = leaderboard(room); let live_count = room.players.values().filter(|player| player.connected).count();
    let can_start = room.phase == Phase::Lobby && !room.players.is_empty() && (!matches!(room.game_id, GameId::TugOfWar | GameId::Jeopardy) || both_teams_present(room));
    let mut value = json!({
        "gameId": room.game_id, "pin": room.pin, "roomId": room.id.to_string(), "title": room.game_id.title(),
        "state": room.phase.as_str(), "players": players, "liveCount": live_count, "locked": room.locked,
        "roundIndex": room.round_index, "roundCount": room.round_count, "endsAt": if room.phase == Phase::Paused { Value::Null } else { json!(room.ends_at_ms) },
        "serverNow": now_ms(), "teamScores": room.team_scores, "ropePosition": rope_position(room.team_scores),
        "canStart": can_start, "board": if room.game_id == GameId::Jeopardy { board_payload(room) } else { Value::Null },
        "activeTile": room.active_tile, "results": results_payload(room),
    });
    let round = match viewer { Viewer::Host => host_round(room), Viewer::Player(id) => player_round(room, id) };
    value["round"] = round;
    if let Viewer::Player(id) = viewer {
        if let Some(player) = room.players.get(id) {
            let rank = players.iter().position(|entry| entry["id"].as_str() == Some(id)).map(|index| index + 1).unwrap_or(0);
            value["you"] = json!({"playerId":player.id,"nickname":player.nickname,"avatar":player.avatar,"team":if player.team == 0 { "coral" } else { "teal" },"score":player.score,"rank":rank,"streak":player.streak,"answered":player.answered,"lastCorrect":player.last_correct,"lastReveal":player.last_reveal});
        }
    }
    value
}
fn host_round(room: &ArcadeRoom) -> Value {
    let mut round = json!({"index":room.round_index,"total":room.round_count});
    let show = matches!(room.phase, Phase::Question | Phase::Results | Phase::Paused);
    if !show { return round; }
    match room.game_id {
        GameId::Hangman | GameId::WordScramble => if let Some(item) = room.current_word() {
            // Keep category as a compatibility alias for older live clients,
            // while exposing the new explicit level and topic fields.
            round["category"] = json!(item.topic); round["topic"] = json!(item.topic); round["level"] = json!(item.level);
            round["hint"] = json!(item.hint); round["wordLength"] = json!(item.word.chars().count());
            if room.game_id == GameId::WordScramble { round["scrambled"] = json!(scramble(&item.word)); }
        },
        GameId::TugOfWar => if let Some(item) = room.current_trivia() { round["category"] = json!(item.category); round["prompt"] = json!(item.prompt); round["statement"] = json!(item.statement); },
        GameId::Jeopardy => if let Some(tile) = room.active_tile.as_deref().and_then(|id| room.tile_item(id)) { round["category"] = json!(tile.category); round["prompt"] = json!(tile.prompt); round["value"] = json!(tile.value); },
        GameId::TrueFalseRush => { round["total"] = json!(1); },
        _ => {}
    }
    if room.phase == Phase::Results { add_result_to_round(&mut round, room); }
    round
}
fn player_round(room: &ArcadeRoom, player_id: &str) -> Value {
    if room.game_id == GameId::TrueFalseRush && matches!(room.phase, Phase::Question | Phase::Paused) {
        if let Some(item) = room.rush_item_for(player_id) { return json!({"index":room.players.get(player_id).map(|player| player.position).unwrap_or(0),"total":room.round_items.len(),"category":item.category,"statement":item.statement}); }
    }
    let mut round = host_round(room);
    if room.game_id == GameId::Hangman && matches!(room.phase, Phase::Question | Phase::Paused | Phase::Results) {
        if let (Some(item), Some(player)) = (room.current_word(), room.players.get(player_id)) {
            round["masked"] = json!(mask_word(&item.word, &player.guessed)); round["guessed"] = json!(player.guessed); round["chances"] = json!(player.chances);
        }
    }
    round
}
fn add_result_to_round(round: &mut Value, room: &ArcadeRoom) {
    let Some(result) = room.results.as_ref() else { return; };
    if let Some(answer) = &result.correct_answer { round["correctAnswer"] = json!(answer); }
    if let Some(trap) = result.trap { round["trap"] = json!(trap); }
    round["explanation"] = json!(result.explanation); round["timedOut"] = json!(result.timed_out); round["answeredBy"] = json!(result.answered_by);
}
fn results_payload(room: &ArcadeRoom) -> Value {
    let Some(result) = room.results.as_ref() else { return Value::Null; };
    json!({"correctAnswer":result.correct_answer,"trap":result.trap,"explanation":result.explanation,"timedOut":result.timed_out,"answeredBy":result.answered_by})
}
fn board_payload(room: &ArcadeRoom) -> Value {
    Value::Array(room.board.iter().map(|tile| json!({"id":tile.id,"category":tile.category,"value":tile.value,"status":if tile.done { "done" } else { "hidden" }})).collect())
}
fn leaderboard(room: &ArcadeRoom) -> Vec<Value> {
    let mut players: Vec<&ArcadePlayer> = room.players.values().collect();
    players.sort_by(|left, right| right.score.cmp(&left.score).then_with(|| left.nickname.to_lowercase().cmp(&right.nickname.to_lowercase())));
    players.into_iter().enumerate().map(|(index, player)| json!({"id":player.id,"nickname":player.nickname,"avatar":player.avatar,"connected":player.connected,"score":player.score,"answered":player.answered,"rank":index+1,"team":if player.team == 0 { "coral" } else { "teal" }})).collect()
}
fn both_teams_present(room: &ArcadeRoom) -> bool { (0..2).all(|team| room.players.values().any(|player| player.team == team)) }
fn all_answered(room: &ArcadeRoom) -> bool {
    let active = room.players.values().filter(|player| player.connected).count();
    let done = room.players.values().filter(|player| player.connected && player.answered).count();
    active > 0 && done >= active
}
fn rope_position(scores: [i64; 2]) -> f64 { let total = scores[0] + scores[1]; if total <= 0 { 50.0 } else { scores[0] as f64 / total as f64 * 100.0 } }
fn mask_word(word: &str, guessed: &HashSet<String>) -> String {
    word.chars().map(|character| if character.is_alphabetic() && !guessed.contains(&character.to_lowercase().to_string()) { "_".to_owned() } else { character.to_string() }).collect::<Vec<_>>().join(" ")
}
fn scramble(word: &str) -> String {
    let mut chars: Vec<char> = word.chars().collect();
    if chars.len() < 2 { return word.to_owned(); }
    let rotation = (chars.len() / 2).max(1);
    chars.rotate_left(rotation);
    if chars.iter().collect::<String>() == word { chars.reverse(); }
    chars.into_iter().collect()
}

fn validate_answer_payload(answer: &Value) -> AppResult<()> {
    let valid = match answer {
        Value::String(value) => value.chars().count() <= 120,
        Value::Bool(_) => true,
        Value::Number(number) => number.as_f64().is_some_and(f64::is_finite),
        _ => false,
    };
    if valid { Ok(()) } else { Err(AppError::Validation("Answer must be a short text, boolean, or number.".into())) }
}
fn token_hash(token: &str) -> Vec<u8> { Sha256::digest(token.as_bytes()).to_vec() }
fn random_token() -> String { let mut bytes = [0_u8; 32]; OsRng.fill_bytes(&mut bytes); base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes) }
fn now_ms() -> i64 { Utc::now().timestamp_millis() }
fn room_socket(id: Uuid) -> String { format!("arcade:{id}") }
fn normalize_nickname(input: &str) -> AppResult<String> {
    let nickname = input.trim().nfc().collect::<String>(); let length = nickname.chars().count();
    if !(2..=20).contains(&length) || nickname.chars().any(char::is_control) { return Err(AppError::Validation("Nickname must be 2–20 characters and cannot contain control characters.".into())); }
    if nickname.eq_ignore_ascii_case("host") || contains_profanity(&nickname) { return Err(AppError::Validation("Choose a friendly nickname that is not “Host”.".into())); }
    Ok(nickname)
}
fn normalize_avatar(input: Option<&str>) -> AppResult<Option<String>> {
    let Some(raw) = input else { return Ok(None); }; let trimmed = raw.trim(); if trimmed.is_empty() { return Ok(None); }
    let without_prefix = trimmed.strip_prefix("avatar-").unwrap_or(trimmed); let cleaned = without_prefix.strip_suffix(".png").unwrap_or(without_prefix);
    if cleaned.is_empty() || cleaned.len() > 24 || !cleaned.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_') { return Err(AppError::Validation("Choose one of the available avatars.".into())); }
    Ok(Some(cleaned.to_owned()))
}
fn contains_profanity(value: &str) -> bool { let normalized = value.to_lowercase(); ["fuck","shit","bitch","asshole","bastard","cunt","nigger","faggot"].iter().any(|word| normalized.split(|character: char| !character.is_alphanumeric()).any(|part| part == *word)) }
fn normalize_answer(value: &str) -> String { value.nfkd().filter(|character| !matches!(*character, '\u{0300}'..='\u{036f}')).filter(|character| character.is_alphanumeric()).flat_map(char::to_lowercase).collect() }
pub fn release_pin_for_id(id: Uuid) { pins().retain(|_, (_, owner)| *owner != id); }
fn socket_by_sid(io: &SocketIo, sid: &str) -> Option<SocketRef> {
    let parsed: Sid = sid.parse().ok()?;
    // SocketIo::get_socket only searches the default `/` namespace. Arcade
    // sockets live on `/arcade`, so look them up in that namespace explicitly.
    io.of("/arcade")?.get_socket(parsed)
}
fn emit_to_socket<T: Serialize>(io: &SocketIo, sid: &str, event: &str, payload: &T) {
    let Some(socket) = socket_by_sid(io, sid) else { return; };
    if let Err(error) = socket.emit(event, payload) { tracing::debug!(%error, event, "arcade socket emit failed"); }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn content_has_enough_cards_for_every_game() { assert!(content().words.len() >= 100); assert!(content().trivia.len() >= 100); }
    #[test] fn answers_ignore_case_spaces_and_accents() { assert_eq!(normalize_answer("Café au lait"), "cafeaulait"); assert_eq!(normalize_answer("CAFE AU LAIT"), "cafeaulait"); }
    #[test] fn board_contains_hidden_traps_and_bonus_tiles() { let board = make_board(); assert!(board.len() >= 12); assert!(board.iter().any(|tile| tile.value >= 500)); assert!(board.iter().any(|tile| content().trivia.iter().find(|item| item.id == tile.item_id).is_some_and(|item| item.trap))); assert!(board.iter().all(|tile| tile.id != tile.item_id)); }
    #[test] fn pin_registry_distinguishes_owners() { let id = Uuid::new_v4(); let pin = format!("{:06}", id.as_u128() % 1_000_000); assert!(reserve_pin(&pin, id, PinKind::Arcade)); assert!(!reserve_pin(&pin, Uuid::new_v4(), PinKind::Quiz)); release_pin(&pin, id); }
}
