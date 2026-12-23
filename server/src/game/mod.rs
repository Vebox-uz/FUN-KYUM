use base64::Engine;
use chrono::{DateTime, Utc};
use dashmap::DashMap;
use rand::{rngs::OsRng, seq::SliceRandom, Rng, RngCore};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use socketioxide::{extract::SocketRef, socket::Sid, SocketIo};
use sqlx::PgPool;
use std::{collections::{HashMap, HashSet}, sync::Arc, time::Duration};
use subtle::ConstantTimeEq;
use tokio::sync::Mutex;
use unicode_normalization::UnicodeNormalization;
use uuid::Uuid;
use crate::{error::{AppError, AppResult}, models::{Quiz, QuizQuestion}, routes::quizzes};

const MAX_PLAYERS: usize = 200;
// A classroom host often sets up the room before students start joining, so an
// empty lobby stays open for 15 minutes and an unstarted room for 30 minutes.
const LOBBY_TTL: Duration = Duration::from_secs(900);
const START_TTL: Duration = Duration::from_secs(1800);
const STALE_PLAYER_GRACE: Duration = Duration::from_secs(45);
const HOST_GRACE: Duration = Duration::from_secs(90);
const HOST_CLOSE_TTL: Duration = Duration::from_secs(300);
const PODIUM_TTL: Duration = Duration::from_secs(600);
const AUTO_LEAD_MS: i64 = 3_000;
const AUTO_RESULTS_MS: i64 = 6_000;

#[derive(Clone)]
pub struct RoomManager { inner: Arc<Inner> }
struct Inner {
    rooms: DashMap<Uuid, Arc<Mutex<RoomState>>>,
    pins: DashMap<String, Uuid>,
    socket_sessions: DashMap<String, (Uuid, String, SessionRole)>,
    host_sockets: DashMap<String, Uuid>,
    host_key_rooms: DashMap<String, Uuid>,
    create_lock: Mutex<()>,
    io: SocketIo,
    pool: PgPool,
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]#[serde(rename_all="lowercase")]
pub enum SessionRole { Host, Player }
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all="snake_case")]
enum Phase { Lobby, Countdown, Question, Locked, Results, Podium, Paused, Closed }
impl Phase { fn as_str(self) -> &'static str { match self {Self::Lobby=>"lobby",Self::Countdown=>"countdown",Self::Question=>"question",Self::Locked=>"locked",Self::Results=>"results",Self::Podium=>"podium",Self::Paused=>"paused",Self::Closed=>"closed"} } }
struct RoomState {
    id: Uuid,
    pin: String,
    quiz: Quiz,
    phase: Phase,
    created_at: DateTime<Utc>,
    started_at: Option<DateTime<Utc>>,
    podium_at: Option<DateTime<Utc>>,
    host_sid: String,
    host_key_hash: String,
    host_token_hash: Vec<u8>,
    host_rejoin_hash: Vec<u8>,
    host_disconnected_at: Option<DateTime<Utc>>,
    paused_at: Option<DateTime<Utc>>,
    resume_phase: Option<Phase>,
    ends_at_ms: Option<i64>,
    locked: bool,
    history_saved: bool,
    question_index: usize,
    round_token: u64,
    auto_mode: bool,
    auto_at: Option<i64>,
    players: HashMap<String, Player>,
    blocked_names: HashSet<String>,
    blocked_ip_hashes: HashSet<String>,
}
struct Player {
    id: String,
    nickname: String,
    avatar: Option<String>,
    sid: String,
    rejoin_hash: Vec<u8>,
    ip_hash: String,
    connected: bool,
    score: i64,
    streak: u32,
    answered: bool,
    answer: Option<Value>,
    answer_at_ms: Option<i64>,
    disconnected_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Serialize)]#[serde(rename_all="camelCase")]
pub struct CreateRoomResult { pub room_id: String, pub pin: String, pub host_token: String, pub rejoin_token: String, pub title: String, pub question_count: usize, #[serde(skip_serializing_if="Option::is_none")] pub cover_image_url: Option<String>, #[serde(skip_serializing_if="Option::is_none")] pub cover_thumb_url: Option<String> }
#[derive(Debug, Serialize)]#[serde(rename_all="camelCase")]
pub struct JoinRoomResult { pub room_id: String, pub player_id: String, pub rejoin_token: String, pub title: String, #[serde(skip_serializing_if="Option::is_none")] pub cover_image_url: Option<String>, #[serde(skip_serializing_if="Option::is_none")] pub cover_thumb_url: Option<String> }
#[derive(Debug, Serialize)]#[serde(rename_all="camelCase")]
pub struct ResumeResult { pub player_id: Option<String>, pub pin: String, pub title: String, pub state: String, pub question_count: usize, pub score: i64, pub rank: usize, pub streak: u32, pub auto_mode: bool, pub auto_at: Option<i64>, #[serde(skip_serializing_if="Option::is_none")] pub cover_image_url: Option<String>, #[serde(skip_serializing_if="Option::is_none")] pub cover_thumb_url: Option<String> }
#[derive(Debug, Serialize, Clone)]#[serde(rename_all="camelCase")]
pub struct PlayerSummary { pub id: String, pub nickname: String, pub avatar: Option<String>, pub connected: bool, pub score: i64, pub answered: bool, pub rank: usize }
#[derive(Debug, Serialize)]#[serde(rename_all="camelCase")]
pub struct PublicRoom { pub pin: String, pub quiz_title: String, pub player_count: usize, pub locked: bool, pub state: String, #[serde(skip_serializing_if="Option::is_none")] pub cover_image_url: Option<String>, #[serde(skip_serializing_if="Option::is_none")] pub cover_thumb_url: Option<String> }

impl RoomManager {
    pub fn new(io: SocketIo, pool: PgPool) -> Self {
        Self { inner: Arc::new(Inner { rooms: DashMap::new(), pins: DashMap::new(), socket_sessions: DashMap::new(), host_sockets: DashMap::new(), host_key_rooms: DashMap::new(), create_lock: Mutex::new(()), io, pool }) }
    }

    pub async fn create_room(&self, sid: &str, quiz_id: &str, host_key_hash: &str, question_count: Option<usize>, shuffle: Option<bool>) -> AppResult<CreateRoomResult> {
        if self.inner.host_sockets.contains_key(sid) || self.inner.host_key_rooms.contains_key(host_key_hash) { return Err(AppError::Conflict("This session already hosts an active room.".into())); }
        let quiz_uuid = Uuid::parse_str(quiz_id).map_err(|_| AppError::Validation("Choose a valid quiz before creating a room.".into()))?;
        let mut quiz = quizzes::load_for_game(&self.inner.pool, quiz_uuid).await?;
        let total = quiz.questions.len();
        let desired = question_count.filter(|&count| count >= 1).map(|count| count.min(total)).unwrap_or(total);
        let should_shuffle = shuffle.unwrap_or(false) || (shuffle.is_none() && desired < total);
        if should_shuffle && total > 1 {
            quiz.questions.shuffle(&mut OsRng);
        }
        if desired < total {
            quiz.questions.truncate(desired);
        }
        let selected_count = quiz.questions.len();
        let _guard = self.inner.create_lock.lock().await;
        if self.inner.host_key_rooms.contains_key(host_key_hash) { return Err(AppError::Conflict("This session already hosts an active room.".into())); }
        let id = Uuid::new_v4();
        let pin = self.unique_pin(id);
        let host_token = random_token();
        let rejoin_token = random_token();
        let state = RoomState {
            id, pin: pin.clone(), quiz: quiz.clone(), phase: Phase::Lobby, created_at: Utc::now(), started_at: None, podium_at: None,
            host_sid: sid.to_owned(), host_key_hash: host_key_hash.to_owned(), host_token_hash: token_hash(&host_token), host_rejoin_hash: token_hash(&rejoin_token),
            host_disconnected_at: None, paused_at: None, resume_phase: None, ends_at_ms: None, locked: false, history_saved: false, question_index: 0, round_token: 0, auto_mode: false, auto_at: None,
            players: HashMap::new(), blocked_names: HashSet::new(), blocked_ip_hashes: HashSet::new()
        };
        let Some(socket) = self.socket_by_sid(sid) else {
            crate::arcade::release_pin(&pin, id);
            return Err(AppError::Unavailable);
        };
        if socket.join(id.to_string()).is_err() {
            crate::arcade::release_pin(&pin, id);
            return Err(AppError::Unavailable);
        }
        self.inner.rooms.insert(id, Arc::new(Mutex::new(state)));
        self.inner.pins.insert(pin.clone(), id);
        self.inner.host_key_rooms.insert(host_key_hash.to_owned(), id);
        self.inner.host_sockets.insert(sid.to_owned(), id);
        self.inner.socket_sessions.insert(sid.to_owned(), (id, "host".into(), SessionRole::Host));
        Ok(CreateRoomResult { room_id: id.to_string(), pin, host_token, rejoin_token, title: quiz.title, question_count: selected_count, cover_image_url: quiz.cover_image_url, cover_thumb_url: quiz.cover_thumb_url })
    }

    fn unique_pin(&self, id: Uuid) -> String {
        let mut rng = OsRng;
        loop {
            let pin = rng.gen_range(100_000..1_000_000).to_string();
            if crate::arcade::reserve_pin(&pin, id, crate::arcade::PinKind::Quiz) { return pin; }
        }
    }

    pub async fn join_player(&self, sid: &str, pin: &str, nickname: &str, avatar: Option<&str>, ip_hash: &str) -> AppResult<JoinRoomResult> {
        if pin.len() != 6 || !pin.bytes().all(|b| b.is_ascii_digit()) { return Err(AppError::NotFound); }
        let room_id = self.inner.pins.get(pin).map(|entry| *entry).ok_or(AppError::NotFound)?;
        let room_handle = self.inner.rooms.get(&room_id).map(|entry| entry.value().clone()).ok_or(AppError::NotFound)?;
        let clean = normalize_nickname(nickname)?;
        let avatar = normalize_avatar(avatar)?;
        let mut room = room_handle.lock().await;
        if room.phase != Phase::Lobby || room.locked { return Err(AppError::Conflict("This room is no longer accepting players.".into())); }
        let normalized = clean.to_lowercase();
        if room.blocked_names.contains(&normalized) || room.blocked_ip_hashes.contains(ip_hash) { return Err(AppError::Forbidden); }
        let socket = self.socket_by_sid(sid).ok_or(AppError::Unavailable)?;
        let title = room.quiz.title.clone();
        let cover_image_url = room.quiz.cover_image_url.clone();
        let cover_thumb_url = room.quiz.cover_thumb_url.clone();

        // A retried join from a socket that already owns this nickname in the room
        // returns the existing seat instead of failing with "nickname taken".
        if let Some((existing_room, player_id, role)) = self.inner.socket_sessions.get(sid).map(|entry| entry.value().clone()) {
            if existing_room == room.id && role == SessionRole::Player {
                if let Some(existing) = room.players.get_mut(&player_id) {
                    if existing.nickname.to_lowercase() == normalized {
                        let rejoin_token = random_token();
                        existing.sid = sid.to_owned();
                        existing.rejoin_hash = token_hash(&rejoin_token);
                        existing.avatar = avatar.clone();
                        existing.connected = true;
                        existing.disconnected_at = None;
                        let _ = socket.join(room.id.to_string());
                        self.broadcast_lobby(&room);
                        return Ok(JoinRoomResult { room_id: room.id.to_string(), player_id, rejoin_token, title, cover_image_url, cover_thumb_url });
                    }
                }
            }
        }

        let same_name = room.players.iter().find(|(_, player)| player.nickname.to_lowercase() == normalized).map(|(key, player)| (key.clone(), player.connected));
        if let Some((_, true)) = same_name {
            return Err(AppError::Conflict("That nickname is already in this room. Try a small variation.".into()));
        }
        if same_name.is_none() && room.players.len() >= MAX_PLAYERS {
            return Err(AppError::Conflict("This room has reached its 200-player limit.".into()));
        }

        // A seat left behind by a dropped connection (for example a phone that
        // woke up after the network flickered) can be reclaimed by the same name,
        // keeping the score that was already earned.
        let (id, rejoin_token, reclaimed) = match same_name {
            Some((existing_id, false)) => {
                let token = random_token();
                if let Some(player) = room.players.get_mut(&existing_id) {
                    player.sid = sid.to_owned();
                    player.rejoin_hash = token_hash(&token);
                    player.avatar = avatar.clone();
                    player.connected = true;
                    player.disconnected_at = None;
                }
                (existing_id, token, true)
            }
            _ => (Uuid::new_v4().to_string(), random_token(), false),
        };
        if !reclaimed {
            let player = Player { id: id.clone(), nickname: clean.clone(), avatar: avatar.clone(), sid: sid.to_owned(), rejoin_hash: token_hash(&rejoin_token), ip_hash: ip_hash.to_owned(), connected: true, score: 0, streak: 0, answered: false, answer: None, answer_at_ms: None, disconnected_at: None };
            room.players.insert(id.clone(), player);
        }
        let result = JoinRoomResult { room_id: room.id.to_string(), player_id: id.clone(), rejoin_token, title, cover_image_url, cover_thumb_url };
        self.inner.socket_sessions.insert(sid.to_owned(), (room_id, id, SessionRole::Player));
        // Join the room while holding the room lock and before broadcasting so the
        // player receives the initial lobby snapshot and cannot miss a concurrent start.
        socket.join(room.id.to_string()).map_err(|_| AppError::Unavailable)?;
        self.broadcast_lobby(&room);
        tracing::info!(room_id=%room_id, player_id=%result.player_id, reclaimed, has_avatar=avatar.is_some(), "guest joined room");
        Ok(result)
    }

    pub async fn resume(&self, sid: &str, room_id: &str, raw_token: &str, role: SessionRole) -> AppResult<ResumeResult> {
        let id = Uuid::parse_str(room_id).map_err(|_| AppError::Unauthorized)?;
        let handle = self.inner.rooms.get(&id).map(|entry| entry.value().clone()).ok_or(AppError::NotFound)?;
        let mut room = handle.lock().await;
        if room.phase == Phase::Closed { return Err(AppError::NotFound); }
        let socket = self.socket_by_sid(sid).ok_or(AppError::Unavailable)?;
        let provided = token_hash(raw_token);
        let (player_id, score, streak) = match role {
            SessionRole::Host => {
                if provided.ct_eq(&room.host_rejoin_hash).unwrap_u8() != 1 { return Err(AppError::Unauthorized); }
                if !room.host_sid.is_empty() && room.host_sid != sid {
                    self.emit_to(&room.host_sid, "session:replaced", &json!({}));
                    self.leave_room_socket(&room.host_sid, id);
                    self.inner.host_sockets.remove(&room.host_sid);
                    self.inner.socket_sessions.remove(&room.host_sid);
                }
                if room.phase != Phase::Podium {
                    self.inner.host_sockets.insert(sid.to_owned(), id);
                }
                room.host_sid = sid.to_owned(); room.host_disconnected_at = None;
                if room.phase == Phase::Paused {
                    if let Some(paused_at) = room.paused_at.take() {
                        let offset = (Utc::now() - paused_at).num_milliseconds();
                        if let Some(end) = room.ends_at_ms.as_mut() { *end += offset; }
                    }
                    room.phase = room.resume_phase.take().unwrap_or(Phase::Lobby);
                    if room.auto_mode && room.phase == Phase::Countdown { room.auto_at = room.ends_at_ms; }
                    self.schedule_active_phase_timer(&mut room);
                    self.emit_room(id, "game:resumed", &json!({"serverNow":now_ms(),"endsAt":room.ends_at_ms,"autoMode":room.auto_mode,"autoAt":room.auto_at}));
                }
                (None, 0, 0)
            }
            SessionRole::Player => {
                let player = room.players.values_mut().find(|player| provided.ct_eq(&player.rejoin_hash).unwrap_u8() == 1).ok_or(AppError::Unauthorized)?;
                if player.sid != sid {
                    self.emit_to(&player.sid, "session:replaced", &json!({}));
                    self.leave_room_socket(&player.sid, id);
                    self.inner.socket_sessions.remove(&player.sid);
                }
                player.sid = sid.to_owned(); player.connected = true; player.disconnected_at = None;
                (Some(player.id.clone()), player.score, player.streak)
            }
        };
        let player_key = player_id.clone().unwrap_or_else(|| "host".into());
        self.inner.socket_sessions.insert(sid.to_owned(), (id, player_key, role));
        socket.join(id.to_string()).map_err(|_| AppError::Unavailable)?;
        let rank = player_id.as_deref().and_then(|player_id| leaderboard(&room).iter().position(|entry| entry.id == player_id).map(|index| index + 1)).unwrap_or(0);
        let phase = room.phase;
        let result = ResumeResult {
            player_id: player_id.clone(),
            pin: room.pin.clone(),
            title: room.quiz.title.clone(),
            state: phase.as_str().to_owned(),
            question_count: room.quiz.questions.len(),
            score,
            rank,
            streak,
            auto_mode: room.auto_mode,
            auto_at: room.auto_at,
            cover_image_url: room.quiz.cover_image_url.clone(),
            cover_thumb_url: room.quiz.cover_thumb_url.clone(),
        };
        if role == SessionRole::Player && phase != Phase::Podium {
            self.broadcast_lobby(&room);
        } else {
            self.emit_to(sid, "lobby:update", &self.lobby_payload(&room));
        }
        if phase == Phase::Countdown {
            self.emit_to(sid, "game:countdown", &json!({"endsAt":room.ends_at_ms.unwrap_or_else(now_ms),"serverNow":now_ms(),"questionIndex":room.question_index,"questionCount":room.quiz.questions.len(),"autoMode":room.auto_mode,"autoAt":room.auto_at}));
        } else if matches!(phase, Phase::Question | Phase::Locked | Phase::Results) {
            let answered = player_id.as_deref().and_then(|key| room.players.get(key)).is_some_and(|player| player.answered);
            if let Some(question) = room.quiz.questions.get(room.question_index) {
                self.emit_to(sid, "question:show", &player_question_payload(question, room.question_index, room.quiz.questions.len(), room.ends_at_ms.unwrap_or_else(now_ms), answered));
            }
            if phase == Phase::Locked { self.emit_to(sid, "question:locked", &json!({"serverNow":now_ms(),"explanation":room.quiz.questions.get(room.question_index).map(|question|question.explanation.as_str()).unwrap_or("")})); }
            if phase == Phase::Results {
                if role == SessionRole::Player {
                    if let Some(player) = player_id.as_deref().and_then(|key| room.players.get(key)) { self.emit_personal_result(&room, player, true); }
                } else { self.emit_host_results(&room, sid); }
            }
        } else if phase == Phase::Podium {
            self.emit_to(sid, "game:podium", &json!({"leaderboard":leaderboard(&room),"serverNow":now_ms()}));
        }
        Ok(result)
    }

    pub async fn host_command(&self, sid: &str, host_token: &str, command: HostCommand) -> AppResult<()> {
        let (room_id, identity, role) = self.inner.socket_sessions.get(sid).map(|entry| entry.value().clone()).ok_or(AppError::Unauthorized)?;
        if role != SessionRole::Host || identity != "host" { return Err(AppError::Forbidden); }
        let handle = self.inner.rooms.get(&room_id).map(|entry| entry.value().clone()).ok_or(AppError::NotFound)?;
        let should_remove = {
            let mut room = handle.lock().await;
            if room.host_sid != sid || token_hash(host_token).ct_eq(&room.host_token_hash).unwrap_u8() != 1 { return Err(AppError::Forbidden); }
            let mut remove = false;
            match command {
                HostCommand::Start => {
                    if room.phase != Phase::Lobby || room.players.is_empty() { return Err(AppError::Conflict("The game needs at least one player and an open lobby.".into())); }
                    if room.started_at.is_none() {
                        if let Err(error) = sqlx::query("UPDATE quizzes SET play_count=play_count+1 WHERE id=$1")
                            .bind(room.quiz.id).execute(&self.inner.pool).await {
                            tracing::warn!(quiz_id=%room.quiz.id, %error, "could not record started live quiz");
                        }
                    }
                    room.started_at = Some(Utc::now()); room.question_index = 0; self.countdown(&mut room);
                }
                HostCommand::Next => {
                    if room.phase != Phase::Results { return Err(AppError::Conflict("The next question is not ready yet.".into())); }
                    self.advance_from_results(&mut room);
                }
                HostCommand::SetAuto(enabled) => {
                    if room.phase == Phase::Closed || room.phase == Phase::Podium {
                        return Err(AppError::Conflict("Auto mode is not available for a finished room.".into()));
                    }
                    room.auto_mode = enabled;
                    room.round_token = room.round_token.wrapping_add(1);
                    room.auto_at = None;
                    if enabled && room.phase == Phase::Results {
                        room.auto_at = Some(now_ms() + AUTO_RESULTS_MS);
                    }
                    if enabled && matches!(room.phase, Phase::Lobby | Phase::Question | Phase::Countdown | Phase::Locked | Phase::Results) {
                        self.schedule_active_phase_timer(&mut room);
                    }
                    self.emit_room(room.id, "game:auto", &json!({"autoMode":room.auto_mode,"autoAt":room.auto_at,"serverNow":now_ms()}));
                    self.broadcast_lobby(&room);
                    return Ok(());
                }
                HostCommand::Skip => {
                    if room.phase != Phase::Question { return Err(AppError::Conflict("There is no open question to skip.".into())); }
                    self.lock_question(&mut room);
                }
                HostCommand::Pause => {
                    if !matches!(room.phase, Phase::Question | Phase::Countdown) { return Err(AppError::Conflict("This game cannot be paused right now.".into())); }
                    room.round_token = room.round_token.wrapping_add(1);
                    room.auto_at = None;
                    room.resume_phase = Some(room.phase); room.phase = Phase::Paused; room.paused_at = Some(Utc::now());
                    self.emit_room(room.id, "game:paused", &json!({"serverNow":now_ms()}));
                }
                HostCommand::Resume => {
                    if room.phase != Phase::Paused { return Err(AppError::Conflict("The game is not paused.".into())); }
                    let elapsed = room.paused_at.take().map(|at| (Utc::now()-at).num_milliseconds()).unwrap_or(0);
                    if let Some(end) = room.ends_at_ms.as_mut() { *end += elapsed; }
                    room.phase = room.resume_phase.take().unwrap_or(Phase::Question);
                    if room.auto_mode && room.phase == Phase::Countdown { room.auto_at = room.ends_at_ms; }
                    self.schedule_active_phase_timer(&mut room);
                    self.emit_room(room.id, "game:resumed", &json!({"serverNow":now_ms(),"endsAt":room.ends_at_ms,"autoMode":room.auto_mode,"autoAt":room.auto_at}));
                }
                HostCommand::Lock(lock) => { room.locked = lock; self.broadcast_lobby(&room); }
                HostCommand::Kick { player_id, ban } => {
                    let player = room.players.remove(&player_id).ok_or(AppError::NotFound)?;
                    // Only the nickname is blocked. A classroom shares one NAT
                    // address, so an IP ban would lock out every other student.
                    if ban { room.blocked_names.insert(player.nickname.to_lowercase()); }
                    self.emit_to(&player.sid, "room:closed", &json!({"reason":"The host removed you from this room.","code":"removed_by_host"}));
                    self.leave_room_socket(&player.sid, room.id);
                    self.inner.socket_sessions.remove(&player.sid);
                    self.broadcast_lobby(&room);
                    if room.phase == Phase::Question { self.maybe_lock_when_all_answered(&mut room); }
                }
                HostCommand::End => {
                    room.round_token = room.round_token.wrapping_add(1);
                    if room.started_at.is_some() {
                        self.show_podium(&mut room);
                    } else {
                        room.phase = Phase::Closed;
                        self.emit_room(room.id, "room:closed", &json!({"reason":"The host ended this game.","code":"host_ended_game"}));
                    }
                    remove = true;
                }
            }
            remove
        };
        if should_remove {
            self.remove_room(room_id);
        }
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
        if room.ends_at_ms.is_some_and(|end| now > end) { self.lock_question(&mut room); return Err(AppError::Conflict("Time is up for this question.".into())); }
        let player = room.players.get_mut(&player_id).ok_or(AppError::Unauthorized)?;
        if !player.connected || player.sid != sid { return Err(AppError::Unauthorized); }
        if player.answered { return Err(AppError::Conflict("Your answer has already been received.".into())); }
        player.answered = true; player.answer = Some(answer); player.answer_at_ms = Some(now);
        self.broadcast_lobby(&room);
        self.maybe_lock_when_all_answered(&mut room);
        Ok(())
    }

    pub async fn leave_player(&self, sid: &str) -> Option<Uuid> {
        let (room_id, player_id, role) = self.inner.socket_sessions.remove(sid).map(|(_, value)| value)?;
        if role != SessionRole::Player { return None; }
        if let Some(handle) = self.inner.rooms.get(&room_id).map(|entry| entry.value().clone()) {
            let mut room = handle.lock().await;
            if room.phase == Phase::Lobby {
                room.players.remove(&player_id);
            } else if let Some(player) = room.players.get_mut(&player_id) {
                player.connected = false;
            }
            if !matches!(room.phase, Phase::Closed | Phase::Podium) {
                self.broadcast_lobby(&room);
                if room.phase == Phase::Question {
                    self.maybe_lock_when_all_answered(&mut room);
                }
            }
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
                    if !matches!(room.phase, Phase::Closed | Phase::Podium) {
                        room.host_disconnected_at = Some(Utc::now());
                    }
                }
                SessionRole::Player => {
                    if let Some(player) = room.players.get_mut(&identity) {
                        if player.sid == sid { player.connected = false; player.disconnected_at = Some(Utc::now()); }
                    }
                }
                _ => {}
            }
            if !matches!(room.phase, Phase::Closed | Phase::Podium) {
                self.broadcast_lobby(&room);
            }
        }
    }

    pub async fn react(&self, sid: &str, reaction: &str) -> AppResult<()> {
        let allowed = ["clap", "spark", "heart", "wow"];
        if !allowed.contains(&reaction) { return Err(AppError::Validation("That reaction is not available.".into())); }
        let (room_id, identity, role) = self.inner.socket_sessions.get(sid).map(|entry| entry.value().clone()).ok_or(AppError::Unauthorized)?;
        if role != SessionRole::Player { return Err(AppError::Forbidden); }
        let handle = self.inner.rooms.get(&room_id).map(|entry| entry.value().clone()).ok_or(AppError::NotFound)?;
        let room = handle.lock().await;
        if room.phase == Phase::Closed { return Err(AppError::NotFound); }
        let nickname = room.players.get(&identity).map(|player| player.nickname.clone()).ok_or(AppError::Unauthorized)?;
        self.emit_room(room_id, "react:emoji", &json!({"playerId":identity,"nickname":nickname,"reaction":reaction,"serverNow":now_ms()}));
        Ok(())
    }

    pub async fn public_info(&self, pin: &str) -> Option<PublicRoom> {
        let id = self.inner.pins.get(pin).map(|entry| *entry)?;
        let handle = self.inner.rooms.get(&id).map(|entry| entry.value().clone())?;
        let room = handle.lock().await;
        Some(PublicRoom { pin: room.pin.clone(), quiz_title: room.quiz.title.clone(), player_count: room.players.len(), locked: room.locked, state: room.phase.as_str().into(), cover_image_url: room.quiz.cover_image_url.clone(), cover_thumb_url: room.quiz.cover_thumb_url.clone() })
    }

    pub async fn sweeper(&self) {
        let mut interval = tokio::time::interval(Duration::from_secs(5));
        loop {
            interval.tick().await;
            let now = Utc::now();
            let rooms: Vec<(Uuid, Arc<Mutex<RoomState>>)> = self.inner.rooms.iter().map(|entry| (*entry.key(), entry.value().clone())).collect();
            for (id, handle) in rooms {
                let mut room = handle.lock().await;
                let age = now - room.created_at;
                let players_joined = !room.players.is_empty();
                let auto_reason = if room.phase == Phase::Lobby && !players_joined && age.to_std().unwrap_or_default() >= LOBBY_TTL { Some("Room closed: no players joined in time.".to_owned()) }
                    else if room.phase == Phase::Lobby && room.started_at.is_none() && age.to_std().unwrap_or_default() >= START_TTL { Some("Room closed: the game was not started in time.".to_owned()) }
                    else if room.phase != Phase::Podium && room.host_disconnected_at.is_some_and(|at| now-at >= chrono::Duration::from_std(HOST_CLOSE_TTL).unwrap_or_default()) { Some("Room closed: the host did not reconnect.".to_owned()) }
                    else { None };
                if let Some(reason) = auto_reason {
                    room.round_token = room.round_token.wrapping_add(1);
                    room.phase = Phase::Closed;
                    let code = crate::error::code_for_message(&reason).unwrap_or("room_closed");
                    self.emit_room(id, "room:closed", &json!({"reason":reason,"code":code}));
                    drop(room); self.remove_room(id); continue;
                }
                if let Some(disconnected_at) = room.host_disconnected_at {
                    if now - disconnected_at >= chrono::Duration::from_std(HOST_GRACE).unwrap_or_default() && !matches!(room.phase, Phase::Paused | Phase::Closed | Phase::Podium) {
                        room.round_token = room.round_token.wrapping_add(1);
                        room.resume_phase = Some(room.phase); room.phase = Phase::Paused; room.paused_at = Some(now);
                        self.emit_room(id, "game:paused", &json!({"reason":"Host disconnected","code":"host_disconnected","serverNow":now_ms()}));
                    }
                }
                if room.phase == Phase::Lobby {
                    let grace = chrono::Duration::from_std(STALE_PLAYER_GRACE).unwrap_or_default();
                    let before = room.players.len();
                    room.players.retain(|_, player| player.connected || player.disconnected_at.is_none_or(|at| now - at < grace));
                    if room.players.len() != before { self.broadcast_lobby(&room); }
                }
                if room.phase == Phase::Podium && room.podium_at.is_some_and(|at| now-at >= chrono::Duration::from_std(PODIUM_TTL).unwrap_or_default()) {
                    drop(room); self.remove_room(id);
                }
            }
            if self.inner.socket_sessions.len() > 50_000 { self.inner.socket_sessions.retain(|_,(room_id,_,_)| self.inner.rooms.contains_key(room_id)); }
        }
    }

    fn remove_room(&self, id: Uuid) {
        crate::arcade::release_pin_for_id(id);
        self.inner.rooms.remove(&id);
        self.inner.pins.retain(|_, room_id| *room_id != id);
        self.inner.host_sockets.retain(|_, room_id| *room_id != id);
        self.inner.host_key_rooms.retain(|_, room_id| *room_id != id);
        self.inner.socket_sessions.retain(|_, (room_id, _, _)| *room_id != id);
    }
    fn broadcast_lobby(&self, room: &RoomState) { self.emit_room(room.id,"lobby:update",&self.lobby_payload(room)); }
    fn lobby_payload(&self, room:&RoomState)->Value { let players=leaderboard(room);json!({"pin":room.pin,"roomId":room.id.to_string(),"title":room.quiz.title,"questionCount":room.quiz.questions.len(),"coverImageUrl":room.quiz.cover_image_url,"coverThumbUrl":room.quiz.cover_thumb_url,"players":players,"liveCount":room.players.values().filter(|player|player.connected).count(),"answeredCount":room.players.values().filter(|player|player.connected&&player.answered).count(),"locked":room.locked,"state":room.phase.as_str(),"autoMode":room.auto_mode,"autoAt":room.auto_at}) }
    fn socket_by_sid(&self, sid: &str) -> Option<SocketRef> { socket_by_sid(&self.inner.io, sid) }
    fn leave_room_socket(&self, sid: &str, id: Uuid) { if let Some(socket) = self.socket_by_sid(sid) { let _ = socket.leave(id.to_string()); } }
    fn emit_room<T:Serialize>(&self,id:Uuid,event:&str,payload:&T){let target=id.to_string();if let Err(error)=self.inner.io.to(target).emit(event,payload){tracing::debug!(%error,event,"room broadcast failed");}}
    fn emit_to<T:Serialize>(&self,sid:&str,event:&str,payload:&T){emit_to_socket(&self.inner.io,sid,event,payload);}

    fn maybe_lock_when_all_answered(&self, room: &mut RoomState) {
        let active = room.players.values().filter(|player| player.connected).count();
        let done = room.players.values().filter(|player| player.connected && player.answered).count();
        if active > 0 && done >= active {
            self.lock_question(room);
        }
    }

    fn schedule_active_phase_timer(&self, room: &mut RoomState) {
        room.round_token = room.round_token.wrapping_add(1);
        let token = room.round_token;
        let room_id = room.id;
        let remaining_ms = room.ends_at_ms.map(|end| (end - now_ms()).max(50)).unwrap_or(1_000) as u64;
        let manager = self.clone();
        match room.phase {
            Phase::Countdown => {
                let delay = if room.auto_mode {
                    room.auto_at.map(|at| (at - now_ms()).max(50) as u64).unwrap_or(remaining_ms)
                } else {
                    remaining_ms
                };
                tokio::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(delay)).await;
                    manager.auto_question(room_id, token).await;
                });
            }
            Phase::Question => {
                tokio::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(remaining_ms)).await;
                    manager.lock_if_open(room_id, token).await;
                });
            }
            Phase::Results if room.auto_mode => {
                let delay = room.auto_at.map(|at| (at - now_ms()).max(50) as u64).unwrap_or(AUTO_RESULTS_MS as u64);
                tokio::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(delay)).await;
                    manager.auto_next(room_id, token).await;
                });
            }
            _ => {}
        }
    }

    async fn auto_next(&self, id: Uuid, expected_token: u64) {
        let Some(handle) = self.inner.rooms.get(&id).map(|entry| entry.value().clone()) else { return; };
        let mut room = handle.lock().await;
        if room.phase != Phase::Results || room.round_token != expected_token || !room.auto_mode { return; }
        self.advance_from_results(&mut room);
        self.broadcast_lobby(&room);
    }

    async fn auto_question(&self, id: Uuid, expected_token: u64) {
        let Some(handle) = self.inner.rooms.get(&id).map(|entry| entry.value().clone()) else { return; };
        let mut room = handle.lock().await;
        if room.phase != Phase::Countdown || room.round_token != expected_token || !room.auto_mode { return; }
        self.begin_question(&mut room);
    }

    fn advance_from_results(&self, room: &mut RoomState) {
        room.auto_at = None;
        room.question_index += 1;
        if room.question_index >= room.quiz.questions.len() { self.show_podium(room); } else { self.countdown(room); }
    }

    fn countdown(&self, room:&mut RoomState) {
        room.auto_at=None;
        let lead = if room.auto_mode {
            (room.quiz.questions.get(room.question_index).map(|q| i64::from(q.timer_seconds) * 120).unwrap_or(AUTO_LEAD_MS)).clamp(AUTO_LEAD_MS, 6_000)
        } else {
            3_000
        };
        if room.auto_mode { room.auto_at = Some(now_ms() + lead); }
        room.phase=Phase::Countdown;room.ends_at_ms=Some(now_ms()+lead);
        self.emit_room(room.id,"game:countdown",&json!({"endsAt":room.ends_at_ms,"serverNow":now_ms(),"questionIndex":room.question_index,"questionCount":room.quiz.questions.len(),"autoMode":room.auto_mode,"autoAt":room.auto_at}));
        self.schedule_active_phase_timer(room);
    }
    async fn show_question(&self, id: Uuid, expected_token: u64) {
        let Some(handle) = self.inner.rooms.get(&id).map(|entry| entry.value().clone()) else { return; };
        let mut room = handle.lock().await;
        if room.phase != Phase::Countdown || room.round_token != expected_token { return; }
        self.begin_question(&mut room);
    }

    fn begin_question(&self, room: &mut RoomState) {
        if room.question_index >= room.quiz.questions.len() { self.show_podium(room); return; }
        let timer_seconds = room.quiz.questions[room.question_index].timer_seconds;
        room.phase = Phase::Question;
        room.auto_at = None;
        room.ends_at_ms = Some(now_ms() + i64::from(timer_seconds) * 1000);
        for player in room.players.values_mut() { player.answered = false; player.answer = None; player.answer_at_ms = None; }
        self.emit_question(room);
        self.broadcast_lobby(room);
        self.schedule_active_phase_timer(room);
    }
    async fn lock_if_open(&self,id:Uuid,expected_token:u64){if let Some(handle)=self.inner.rooms.get(&id).map(|entry|entry.value().clone()){let mut room=handle.lock().await;if room.phase==Phase::Question&&room.round_token==expected_token{self.lock_question(&mut room);}}}
    fn emit_question(&self,room:&RoomState){if let Some(question)=room.quiz.questions.get(room.question_index){let payload=player_question_payload(question,room.question_index,room.quiz.questions.len(),room.ends_at_ms.unwrap_or_else(now_ms),false);self.emit_room(room.id,"question:show",&payload);}}
    fn emit_host_results(&self,room:&RoomState,sid:&str){let Some(question)=room.quiz.questions.get(room.question_index)else{return};let mut distribution=vec![0_i64;question.options.len()];for player in room.players.values(){if let Some(answer)=player.answer.as_ref(){increment_distribution(&mut distribution,&question.options,answer);}}self.emit_to(sid,"question:results",&json!({"distribution":distribution,"answeredCount":room.players.values().filter(|player|player.answered).count(),"leaderboard":leaderboard(room),"explanation":question.explanation,"correctAnswer":question.answer,"correctOptionId":question.answer,"serverNow":now_ms()}));}
    fn lock_question(&self,room:&mut RoomState){if room.phase!=Phase::Question{return;}room.round_token=room.round_token.wrapping_add(1);room.phase=Phase::Locked;let locked_at=now_ms();self.emit_room(room.id,"question:locked",&json!({"serverNow":locked_at,"explanation":room.quiz.questions.get(room.question_index).map(|q|q.explanation.clone()).unwrap_or_default()}));let Some(question)=room.quiz.questions.get(room.question_index).cloned()else{return};let end=room.ends_at_ms.unwrap_or(locked_at);let mut distribution=vec![0_i64;question.options.len()];for player in room.players.values_mut(){if let Some(answer)=player.answer.as_ref(){increment_distribution(&mut distribution,&question.options,answer);}let is_correct=player.answer.as_ref().is_some_and(|answer|is_answer_correct(&question,answer));if is_correct{player.streak=player.streak.saturating_add(1);let base=match question.points.as_str(){"double"=>2000_i64,"none"=>0,_=>1000};let answered_at=player.answer_at_ms.unwrap_or(locked_at);let fraction=((end-answered_at).max(0)as f64/(i64::from(question.timer_seconds)*1000)as f64).clamp(0.0,1.0);let speed=(base as f64*(0.5+fraction*0.5)).round()as i64;let streak_bonus=if base>0{(player.streak.saturating_sub(1).min(5)as i64)*50}else{0};player.score=player.score.saturating_add(speed+streak_bonus);}else{player.streak=0;}}
        room.phase=Phase::Results;room.auto_at=None;if room.auto_mode{room.auto_at=Some(now_ms()+AUTO_RESULTS_MS);}let board=leaderboard(room);let answer=question.answer.clone();let shared=json!({"distribution":distribution,"answeredCount":room.players.values().filter(|player|player.answered).count(),"leaderboard":board,"explanation":question.explanation,"correctAnswer":answer,"correctOptionId":answer,"autoMode":room.auto_mode,"autoAt":room.auto_at,"serverNow":now_ms()});self.emit_to(&room.host_sid,"question:results",&shared);for player in room.players.values(){self.emit_personal_result(room,player,room.auto_mode);}self.emit_room(room.id,"leaderboard:update",&json!({"leaderboard":leaderboard(room)}));if room.auto_mode{self.schedule_active_phase_timer(room);}}
    fn emit_personal_result(&self,room:&RoomState,player:&Player,with_auto:bool){let board=leaderboard(room);let rank=board.iter().position(|entry|entry.id==player.id).map(|index|index+1).unwrap_or(0);let question=room.quiz.questions.get(room.question_index);let was_correct=question.zip(player.answer.as_ref()).is_some_and(|(question,answer)|is_answer_correct(question,answer));self.emit_to(&player.sid,"question:results",&json!({"score":player.score,"rank":rank,"streak":player.streak,"wasCorrect":was_correct,"explanation":question.map(|q|q.explanation.as_str()).unwrap_or(""),"correctAnswer":question.map(|q|q.answer.clone()),"leaderboard":board,"autoMode":with_auto,"autoAt":room.auto_at,"serverNow":now_ms()}));}
    fn show_podium(&self, room: &mut RoomState) {
        if room.started_at.is_some() && !room.history_saved && !room.players.is_empty() {
            room.history_saved = true;
            self.save_game_history(room);
        }
        room.round_token = room.round_token.wrapping_add(1);
        room.auto_at = None;
        room.phase = Phase::Podium;
        room.podium_at = Some(Utc::now());
        self.inner.host_sockets.retain(|_, room_id| *room_id != room.id);
        self.inner.host_key_rooms.retain(|_, room_id| *room_id != room.id);
        self.emit_room(room.id, "game:podium", &json!({"leaderboard":leaderboard(room),"serverNow":now_ms()}));
    }

    fn save_game_history(&self, room: &RoomState) {
        let pool = self.inner.pool.clone();
        let quiz_id = room.quiz.id;
        let title = room.quiz.title.clone();
        let player_count = room.players.len().min(MAX_PLAYERS) as i16;
        let top_scores = serde_json::Value::Array(leaderboard(room).into_iter().take(10).map(|player| json!({"nickname":player.nickname,"score":player.score,"rank":player.rank})).collect());
        tokio::spawn(async move {
            if let Err(error) = sqlx::query("INSERT INTO game_history(quiz_id,quiz_title,player_count,top_scores) VALUES($1,$2,$3,$4)")
                .bind(quiz_id).bind(title).bind(player_count).bind(top_scores).execute(&pool).await {
                tracing::warn!(%error, "could not persist completed game history");
            }
        });
    }
}

#[derive(Debug)]
pub enum HostCommand { Start, Next, Skip, Pause, Resume, Lock(bool), SetAuto(bool), Kick { player_id:String, ban:bool }, End }

fn player_question_payload(question:&QuizQuestion,index:usize,total:usize,ends_at:i64,answered:bool)->Value{json!({"question":{"id":question.id,"type":question.kind,"prompt":question.prompt,"options":question.options,"timerSeconds":question.timer_seconds,"points":question.points,"imageUrl":question.image_url,"imageThumbUrl":question.image_thumb_url},"questionIndex":index,"questionCount":total,"endsAt":ends_at,"serverNow":now_ms(),"answered":answered})}
fn leaderboard(room:&RoomState)->Vec<PlayerSummary>{let mut players:Vec<&Player>=room.players.values().collect();players.sort_by(|left,right|right.score.cmp(&left.score).then_with(||left.nickname.to_lowercase().cmp(&right.nickname.to_lowercase())));players.into_iter().enumerate().map(|(rank,player)|PlayerSummary{id:player.id.clone(),nickname:player.nickname.clone(),avatar:player.avatar.clone(),connected:player.connected,score:player.score,answered:player.answered,rank:rank+1}).collect()}
fn token_hash(token:&str)->Vec<u8>{Sha256::digest(token.as_bytes()).to_vec()}
fn random_token()->String{let mut bytes=[0_u8;32];OsRng.fill_bytes(&mut bytes);base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)}
fn now_ms()->i64{Utc::now().timestamp_millis()}
fn normalize_nickname(input:&str)->AppResult<String>{let nickname=input.trim().nfc().collect::<String>();let length=nickname.chars().count();if !(2..=20).contains(&length)||nickname.chars().any(char::is_control){return Err(AppError::Validation("Nickname must be 2–20 characters and cannot contain control characters.".into()));}if nickname.eq_ignore_ascii_case("host")||contains_profanity(&nickname){return Err(AppError::Validation("Choose a friendly nickname that is not “Host”.".into()));}Ok(nickname)}
fn normalize_avatar(input: Option<&str>) -> AppResult<Option<String>> {
    let Some(raw) = input else { return Ok(None); };
    let trimmed = raw.trim();
    if trimmed.is_empty() { return Ok(None); }
    let without_prefix = trimmed.strip_prefix("avatar-").unwrap_or(trimmed);
    let cleaned = without_prefix.strip_suffix(".png").unwrap_or(without_prefix);
    if cleaned.is_empty() || cleaned.len() > 24 || !cleaned.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_') {
        return Err(AppError::Validation("Choose one of the available avatars.".into()));
    }
    Ok(Some(cleaned.to_owned()))
}
fn contains_profanity(value:&str)->bool{let normalized=value.to_lowercase();["fuck","shit","bitch","asshole","bastard","cunt","nigger","faggot"].iter().any(|word|normalized.split(|character:char|!character.is_alphanumeric()).any(|part|part==*word))}
fn validate_answer_payload(answer:&Value)->AppResult<()>{fn check(value:&Value)->bool{match value{Value::String(value)=>value.chars().count()<=120,Value::Number(number)=>number.as_f64().is_some_and(f64::is_finite),Value::Array(values)=>values.len()<=4&&values.iter().all(|item|item.as_str().is_some_and(|value|value.len()<=12)),_=>false}}if !check(answer){return Err(AppError::Validation("Answer must be a short text, number, or list of option IDs.".into()));}Ok(())}
fn is_answer_correct(question:&QuizQuestion,answer:&Value)->bool{match question.kind.as_str(){"multiple_choice"|"image"|"true_false"=>answer==&question.answer,"multi_select"=>{let Some(expected)=question.answer.as_array()else{return false};let Some(given)=answer.as_array()else{return false};let expected:HashSet<String>=expected.iter().filter_map(Value::as_str).map(str::to_owned).collect();let given:HashSet<String>=given.iter().filter_map(Value::as_str).map(str::to_owned).collect();!expected.is_empty()&&expected==given},"type_answer"=>{let Some(given)=answer.as_str()else{return false};let expected=if question.accepted_answers.is_empty(){vec![question.answer.as_str().unwrap_or_default()]}else{question.accepted_answers.iter().map(String::as_str).collect()};expected.iter().any(|item|normalize_answer(item)==normalize_answer(given))},"number_guess"=>answer.as_f64().zip(question.answer.as_f64()).is_some_and(|(given,correct)|(given-correct).abs()<=question.tolerance),_=>false}}
pub fn is_correct_answer_public(question: &QuizQuestion, answer: &Value) -> bool { is_answer_correct(question, answer) }
fn normalize_answer(value:&str)->String{value.nfkd().filter(|character|!matches!(*character,'\u{0300}'..='\u{036f}')).filter(|character|character.is_alphanumeric()).flat_map(char::to_lowercase).collect()}
fn increment_distribution(distribution:&mut[i64],options:&[crate::models::QuestionOption],answer:&Value){if let Some(id)=answer.as_str(){if let Some(index)=options.iter().position(|option|option.id==id){if let Some(count)=distribution.get_mut(index){*count+=1;}}}else if let Some(ids)=answer.as_array(){for id in ids.iter().filter_map(Value::as_str){if let Some(index)=options.iter().position(|option|option.id==id){if let Some(count)=distribution.get_mut(index){*count+=1;}}}}}

impl RoomManager { pub async fn sweeper_once(&self){let now=Utc::now();let rooms:Vec<(Uuid,Arc<Mutex<RoomState>>)>=self.inner.rooms.iter().map(|entry|(*entry.key(),entry.value().clone())).collect();for(id,handle)in rooms{let mut room=handle.lock().await;let age=now-room.created_at;if room.players.is_empty()&&age.to_std().unwrap_or_default()>=LOBBY_TTL{room.phase=Phase::Closed;self.emit_room(id,"room:closed",&json!({"reason":"Room closed: no players joined in time.","code":"room_closed_no_players"}));drop(room);self.remove_room(id);}else if room.started_at.is_none()&&age.to_std().unwrap_or_default()>=START_TTL{room.phase=Phase::Closed;self.emit_room(id,"room:closed",&json!({"reason":"Room closed: the game was not started in time.","code":"room_closed_not_started"}));drop(room);self.remove_room(id);}}} }

// Unlike Node.js socket.io, socketioxide does not auto-join sockets to a room
// named after their socket.id, so io.to(sid).emit(...) silently drops events.
// Look up the SocketRef directly on the root namespace instead.
fn socket_by_sid(io: &SocketIo, sid: &str) -> Option<SocketRef> {
    let parsed: Sid = sid.parse().ok()?;
    io.get_socket(parsed)
}

fn emit_to_socket<T: Serialize>(io: &SocketIo, sid: &str, event: &str, payload: &T) {
    let Some(socket) = socket_by_sid(io, sid) else {
        tracing::debug!(event, "socket not found for direct emit");
        return;
    };
    if let Err(error) = socket.emit(event, payload) {
        tracing::debug!(%error, event, "socket emit failed");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{QuestionOption};
    #[test] fn answer_normalization_ignores_case_spaces_and_accents(){assert_eq!(normalize_answer("Café au lait"),"cafeaulait");assert_eq!(normalize_answer("CAFE AU LAIT"),"cafeaulait");}
    #[test] fn multiple_choice_answer_is_exact(){let question=QuizQuestion{id:Uuid::new_v4(),kind:"multiple_choice".into(),prompt:"Pick".into(),options:vec![],answer:json!("b"),accepted_answers:vec![],tolerance:0.0,timer_seconds:20,points:"standard".into(),explanation:String::new(),image_url:None,image_thumb_url:None};assert!(is_answer_correct(&question,&json!("b")));assert!(!is_answer_correct(&question,&json!("a")));}
    #[test] fn multi_select_requires_exact_set(){let question=QuizQuestion{id:Uuid::new_v4(),kind:"multi_select".into(),prompt:"Pick".into(),options:vec![QuestionOption{id:"a".into(),text:"A".into(),shape:None}],answer:json!(["a","b"]),accepted_answers:vec![],tolerance:0.0,timer_seconds:20,points:"standard".into(),explanation:String::new(),image_url:None,image_thumb_url:None};assert!(is_answer_correct(&question,&json!(["b","a"])));assert!(!is_answer_correct(&question,&json!(["a"])));}
    #[test] fn number_guess_respects_tolerance(){let question=QuizQuestion{id:Uuid::new_v4(),kind:"number_guess".into(),prompt:"Guess".into(),options:vec![],answer:json!(42),accepted_answers:vec![],tolerance:2.0,timer_seconds:20,points:"standard".into(),explanation:String::new(),image_url:None,image_thumb_url:None};assert!(is_answer_correct(&question,&json!(43)));assert!(!is_answer_correct(&question,&json!(45)));}
    #[test] fn nickname_is_unicode_aware_and_blocks_host(){assert!(normalize_nickname("Zoë").is_ok());assert!(normalize_nickname("Host").is_err());assert!(normalize_nickname("x").is_err());}

    #[tokio::test]
    async fn emit_to_socket_delivers_directly_without_sid_room_and_room_membership_controls_broadcasts() {
        use axum::{routing::get, Router};
        use tokio::net::TcpListener;
        use tokio::time::timeout;

        let (layer, io) = SocketIo::new_layer();
        let (sid_tx, sid_rx) = tokio::sync::oneshot::channel::<String>();
        let sid_tx = Arc::new(std::sync::Mutex::new(Some(sid_tx)));
        io.ns("/", move |socket: SocketRef| {
            if let Some(tx) = sid_tx.lock().unwrap().take() {
                let _ = tx.send(socket.id.to_string());
            }
        });

        let app = Router::new().route("/health", get(|| async { "ok" })).layer(layer);
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap(); });

        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let base = format!("http://{addr}/socket.io/?EIO=4&transport=polling");
        let open = client.get(&base).send().await.unwrap().text().await.unwrap();
        assert!(open.starts_with('0'), "unexpected open packet: {open}");
        let open_json: Value = serde_json::from_str(&open[1..]).unwrap();
        let sid = open_json["sid"].as_str().unwrap().to_owned();

        let poll_url = format!("{base}&sid={sid}");
        let post = client
            .post(&poll_url)
            .header("content-type", "text/plain; charset=UTF-8")
            .body("40")
            .send()
            .await
            .unwrap();
        assert!(post.status().is_success());
        let connect_pkt = timeout(Duration::from_secs(3), client.get(&poll_url).send())
            .await.unwrap().unwrap().text().await.unwrap();
        assert!(connect_pkt.starts_with("40"), "unexpected connect packet: {connect_pkt}");
        assert_eq!(timeout(Duration::from_secs(3), sid_rx).await.unwrap().unwrap(), sid);

        // Unicast via io.to(sid) is ignored in socketioxide; emit_to_socket must deliver.
        let _ = io.to(sid.clone()).emit("dropped:by_room", &json!({"ok": false}));
        emit_to_socket(&io, &sid, "question:results", &json!({"score": 950}));
        let body = timeout(Duration::from_secs(3), client.get(&poll_url).send())
            .await.unwrap().unwrap().text().await.unwrap();
        assert_eq!(body, r#"42["question:results",{"score":950}]"#);

        // Room join enables room broadcasts and leave stops them.
        let room = Uuid::new_v4().to_string();
        let sock = socket_by_sid(&io, &sid).expect("connected socket");
        sock.join(room.clone()).unwrap();
        let _ = io.to(room.clone()).emit("lobby:update", &json!({"count": 1}));
        let body = timeout(Duration::from_secs(3), client.get(&poll_url).send())
            .await.unwrap().unwrap().text().await.unwrap();
        assert_eq!(body, r#"42["lobby:update",{"count":1}]"#);

        sock.leave(room.clone()).unwrap();
        let _ = io.to(room).emit("lobby:update", &json!({"count": 2}));
        emit_to_socket(&io, &sid, "room:closed", &json!({"reason": "kicked"}));
        let body = timeout(Duration::from_secs(3), client.get(&poll_url).send())
            .await.unwrap().unwrap().text().await.unwrap();
        assert_eq!(body, r#"42["room:closed",{"reason":"kicked"}]"#);

        // Unknown or malformed sids are ignored without panicking.
        emit_to_socket(&io, "not-a-valid-sid", "noop", &json!({}));
        server.abort();
    }
}
