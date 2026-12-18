use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use socketioxide::{extract::{AckSender, Data, SocketRef}, SocketIo};
use crate::{error::AppError, game::{HostCommand, RoomManager, SessionRole}, AppState};

#[derive(Debug, Deserialize)]#[serde(rename_all="camelCase", deny_unknown_fields)]struct HostCreate { quiz_id: String, #[serde(default)] question_count: Option<usize>, #[serde(default)] shuffle: Option<bool> }
#[derive(Debug, Deserialize)]#[serde(rename_all="camelCase", deny_unknown_fields)]struct HostAuth { host_token: String }
#[derive(Debug, Deserialize)]#[serde(rename_all="camelCase", deny_unknown_fields)]struct PlayerJoin { pin: String, nickname: String, #[serde(default)] avatar: Option<String> }
#[derive(Debug, Deserialize)]#[serde(rename_all="camelCase", deny_unknown_fields)]struct PlayerAnswer { answer: Value }
#[derive(Debug, Deserialize)]#[serde(rename_all="camelCase", deny_unknown_fields)]struct Resume { room_id: String, token: String, role: SessionRole }
#[derive(Debug, Deserialize)]#[serde(rename_all="camelCase", deny_unknown_fields)]struct HostKick { host_token: String, player_id: String, ban: Option<bool> }
#[derive(Debug, Deserialize)]#[serde(rename_all="camelCase", deny_unknown_fields)]struct HostLock { host_token: String, locked: bool }
#[derive(Debug, Deserialize)]#[serde(rename_all="camelCase", deny_unknown_fields)]struct HostAuto { host_token: String, auto_mode: bool }
#[derive(Debug, Deserialize)]#[serde(rename_all="camelCase", deny_unknown_fields)]struct React { reaction: String }
#[derive(Debug, Serialize)]struct AckResponse { ok: bool, #[serde(skip_serializing_if="Option::is_none")] data: Option<Value>, #[serde(skip_serializing_if="Option::is_none")] error: Option<SocketError> }
#[derive(Debug, Serialize)]struct SocketError { code: &'static str, message: String }

pub fn register(io: SocketIo, state: AppState) {
    io.ns("/", move |socket: SocketRef| {
        let app = state.clone();
        socket.on("host:create", move |socket: SocketRef, Data(payload): Data<HostCreate>, ack: AckSender| {
            let state = app.clone();
            async move {
                let sid = socket.id.to_string();
                let result = async {
                    let ip_hash = client_ip_hash(&socket, &state);
                    state.limits.check(&format!("host-create:{ip_hash}"), 30, std::time::Duration::from_secs(3600)).await?;
                    let host_key = crate::client_ip::hash_session_id(&sid, &state.config.jwt_secret);
                    let room = state.rooms.create_room(&sid, &payload.quiz_id, &host_key, payload.question_count, payload.shuffle).await?;
                    Ok::<_, AppError>(room)
                }.await;
                send_ack(ack, result);
            }
        });

        let app = state.clone();
        socket.on("player:join", move |socket: SocketRef, Data(payload): Data<PlayerJoin>, ack: AckSender| {
            let state = app.clone();
            async move {
                let sid = socket.id.to_string();
                let result = async {
                    let ip_hash = client_ip_hash(&socket, &state);
                    state.limits.check(&format!("join-socket:{sid}"), 6, std::time::Duration::from_secs(60)).await?;
                    state.limits.check(&format!("join-ip:{ip_hash}"), 25, std::time::Duration::from_secs(60)).await?;
                    state.limits.check(&format!("join-pin:{}", payload.pin), 25, std::time::Duration::from_secs(60)).await?;
                    let joined = state.rooms.join_player(&sid, &payload.pin, &payload.nickname, payload.avatar.as_deref(), &ip_hash).await?;
                    Ok::<_, AppError>(joined)
                }.await;
                send_ack(ack, result);
            }
        });

        let app = state.clone();
        socket.on("session:resume", move |socket: SocketRef, Data(payload): Data<Resume>, ack: AckSender| {
            let state = app.clone();
            async move {
                let sid = socket.id.to_string();
                let result = async {
                    let data = state.rooms.resume(&sid, &payload.room_id, &payload.token, payload.role).await?;
                    Ok::<_, AppError>(data)
                }.await;
                send_ack(ack, result);
            }
        });

        let app = state.clone();
        socket.on("player:answer", move |socket: SocketRef, Data(payload): Data<PlayerAnswer>, ack: AckSender| {
            let state = app.clone();
            async move {
                let sid = socket.id.to_string();
                let result = async {
                    state.limits.check(&format!("answer:{sid}"), 40, std::time::Duration::from_secs(60)).await?;
                    state.rooms.player_answer(&sid, payload.answer).await?;
                    Ok::<_, AppError>(json!({"accepted":true}))
                }.await;
                send_ack(ack, result);
            }
        });

        let app = state.clone();
        socket.on("host:start", move |socket: SocketRef, Data(payload): Data<HostAuth>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.rooms, &socket, payload.host_token, HostCommand::Start).await); }
        });
        let app = state.clone();
        socket.on("host:next", move |socket: SocketRef, Data(payload): Data<HostAuth>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.rooms, &socket, payload.host_token, HostCommand::Next).await); }
        });
        let app = state.clone();
        socket.on("host:skip", move |socket: SocketRef, Data(payload): Data<HostAuth>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.rooms, &socket, payload.host_token, HostCommand::Skip).await); }
        });
        let app = state.clone();
        socket.on("host:pause", move |socket: SocketRef, Data(payload): Data<HostAuth>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.rooms, &socket, payload.host_token, HostCommand::Pause).await); }
        });
        let app = state.clone();
        socket.on("host:resume", move |socket: SocketRef, Data(payload): Data<HostAuth>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.rooms, &socket, payload.host_token, HostCommand::Resume).await); }
        });
        let app = state.clone();
        socket.on("host:lock", move |socket: SocketRef, Data(payload): Data<HostLock>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.rooms, &socket, payload.host_token, HostCommand::Lock(payload.locked)).await); }
        });
        let app = state.clone();
        socket.on("host:kick", move |socket: SocketRef, Data(payload): Data<HostKick>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.rooms, &socket, payload.host_token, HostCommand::Kick { player_id: payload.player_id, ban: payload.ban.unwrap_or(true) }).await); }
        });
        let app = state.clone();
        socket.on("host:auto", move |socket: SocketRef, Data(payload): Data<HostAuto>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.rooms, &socket, payload.host_token, HostCommand::SetAuto(payload.auto_mode)).await); }
        });
        let app = state.clone();
        socket.on("host:end", move |socket: SocketRef, Data(payload): Data<HostAuth>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.rooms, &socket, payload.host_token, HostCommand::End).await); }
        });

        let app = state.clone();
        socket.on("player:leave", move |socket: SocketRef, ack: AckSender| {
            let state = app.clone();
            async move {
                if let Some(room_id) = state.rooms.leave_player(&socket.id.to_string()).await {
                    let _ = socket.leave(room_id.to_string());
                }
                send_ack(ack, Ok(json!({"left":true})));
            }
        });

        let app = state.clone();
        socket.on("react:emoji", move |socket: SocketRef, Data(payload): Data<React>, ack: AckSender| {
            let state = app.clone();
            async move {
                let sid = socket.id.to_string();
                let result = async {
                    state.limits.check(&format!("react:{sid}"), 5, std::time::Duration::from_secs(10)).await?;
                    state.rooms.react(&sid, &payload.reaction).await?;
                    Ok::<_, AppError>(json!({"accepted":true}))
                }.await;
                send_ack(ack, result);
            }
        });

        socket.on("ping:sync", |Data(payload): Data<Value>, ack: AckSender| {
            let client_sent = payload.get("clientSent").and_then(Value::as_i64).unwrap_or_default();
            ack.send(&json!({"ok":true,"data":{"clientSent":client_sent,"serverNow":chrono::Utc::now().timestamp_millis()}})).ok();
        });

        let app = state.clone();
        socket.on_disconnect(move |socket: SocketRef| {
            let state = app.clone();
            async move { state.rooms.disconnect(&socket.id.to_string()).await; }
        });
    });
}

fn client_ip_hash(socket: &SocketRef, state: &AppState) -> String {
    let parts = socket.req_parts();
    let address = crate::client_ip::request_address(&parts.headers, crate::client_ip::peer_address(parts), state.config.trust_proxy_headers);
    crate::client_ip::hash_address(address, &state.config.jwt_secret)
}

async fn host_action(rooms: &RoomManager, socket: &SocketRef, token: String, command: HostCommand) -> Result<Value, AppError> {
    rooms.host_command(&socket.id.to_string(), &token, command).await?;
    Ok(json!({"accepted":true}))
}

fn send_ack<T: Serialize>(ack: AckSender, result: Result<T, AppError>) {
    let response = match result {
        Ok(data) => AckResponse { ok: true, data: serde_json::to_value(data).ok(), error: None },
        Err(error) => {
            let (code, message) = match error {
                AppError::Validation(message) => ("validation_error", message),
                AppError::Conflict(message) => ("conflict", message),
                AppError::Unauthorized => ("unauthorized", "Your session could not be verified.".into()),
                AppError::Forbidden => ("forbidden", "You do not have permission to do that.".into()),
                AppError::NotFound => ("room_not_found", "That room is no longer active.".into()),
                AppError::RateLimited => ("rate_limited", "Too many attempts. Please wait a moment.".into()),
                AppError::Unavailable => ("unavailable", "The game server is temporarily unavailable.".into()),
                AppError::ServiceUnavailable(message) => ("unavailable", message),
                AppError::Internal(_) | AppError::Database(_) => ("internal_error", "The request could not be completed.".into()),
            };
            AckResponse { ok: false, data: None, error: Some(SocketError { code, message }) }
        }
    };
    ack.send(&response).ok();
}
