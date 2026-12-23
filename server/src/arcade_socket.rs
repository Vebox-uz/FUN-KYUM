use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use socketioxide::{extract::{AckSender, Data, SocketRef}, SocketIo};
use crate::{arcade::{GameId, HostCommand, SessionRole}, error::AppError, AppState};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct HostCreate { game_id: GameId }
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct HostAuth { host_token: String }
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PlayerJoin { pin: String, nickname: String, #[serde(default)] avatar: Option<String>, #[serde(default)] game_id: Option<GameId> }
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PlayerAnswer { answer: Value }
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PlayerChoose { tile_id: String }
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Resume { room_id: String, token: String, role: SessionRole, game_id: GameId }
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct HostKick { host_token: String, player_id: String, ban: Option<bool> }
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct HostLock { host_token: String, locked: bool }
#[derive(Debug, Serialize)]
struct AckResponse { ok: bool, #[serde(skip_serializing_if = "Option::is_none")] data: Option<Value>, #[serde(skip_serializing_if = "Option::is_none")] error: Option<SocketError> }
#[derive(Debug, Serialize)]
struct SocketError { code: &'static str, message: String }

pub fn register(io: SocketIo, state: AppState) {
    // Keep arcade events on their own namespace so the existing quiz socket
    // handlers remain registered on `/`.
    io.ns("/arcade", move |socket: SocketRef| {
        let app = state.clone();
        socket.on("arcade:host:create", move |socket: SocketRef, Data(payload): Data<HostCreate>, ack: AckSender| {
            let state = app.clone();
            async move {
                let sid = socket.id.to_string();
                let result = async {
                    let ip_hash = client_ip_hash(&socket, &state);
                    state.limits.check(&format!("arcade-host-create:{ip_hash}"), 30, std::time::Duration::from_secs(3600)).await?;
                    let host_key = crate::client_ip::hash_session_id(&sid, &state.config.jwt_secret);
                    state.arcades.create_room(&sid, payload.game_id, &host_key).await
                }.await;
                send_ack(ack, result);
            }
        });

        let app = state.clone();
        socket.on("arcade:player:join", move |socket: SocketRef, Data(payload): Data<PlayerJoin>, ack: AckSender| {
            let state = app.clone();
            async move {
                let sid = socket.id.to_string();
                let result = async {
                    let ip_hash = client_ip_hash(&socket, &state);
                    state.limits.check(&format!("arcade-join-socket:{sid}"), 20, std::time::Duration::from_secs(60)).await?;
                    state.limits.check(&format!("arcade-join-ip:{ip_hash}"), 120, std::time::Duration::from_secs(60)).await?;
                    state.limits.check(&format!("arcade-join-pin:{}", payload.pin), 120, std::time::Duration::from_secs(60)).await?;
                    state.arcades.join_player(&sid, &payload.pin, &payload.nickname, payload.avatar.as_deref(), &ip_hash, payload.game_id).await
                }.await;
                send_ack(ack, result);
            }
        });

        let app = state.clone();
        socket.on("arcade:session:resume", move |socket: SocketRef, Data(payload): Data<Resume>, ack: AckSender| {
            let state = app.clone();
            async move {
                let sid = socket.id.to_string();
                let result = async {
                    state.arcades.resume(&sid, &payload.room_id, &payload.token, payload.role, payload.game_id).await
                }.await;
                send_ack(ack, result);
            }
        });

        let app = state.clone();
        socket.on("arcade:player:answer", move |socket: SocketRef, Data(payload): Data<PlayerAnswer>, ack: AckSender| {
            let state = app.clone();
            async move {
                let sid = socket.id.to_string();
                let result = async {
                    state.limits.check(&format!("arcade-answer:{sid}"), 80, std::time::Duration::from_secs(60)).await?;
                    state.arcades.player_answer(&sid, payload.answer).await?;
                    Ok::<_, AppError>(json!({"accepted":true}))
                }.await;
                send_ack(ack, result);
            }
        });

        let app = state.clone();
        socket.on("arcade:player:choose", move |socket: SocketRef, Data(payload): Data<PlayerChoose>, ack: AckSender| {
            let state = app.clone();
            async move {
                let sid = socket.id.to_string();
                let result = async {
                    state.limits.check(&format!("arcade-choose:{sid}"), 40, std::time::Duration::from_secs(60)).await?;
                    state.arcades.choose_tile(&sid, &payload.tile_id).await?;
                    Ok::<_, AppError>(json!({"accepted":true}))
                }.await;
                send_ack(ack, result);
            }
        });

        let app = state.clone();
        socket.on("arcade:host:start", move |socket: SocketRef, Data(payload): Data<HostAuth>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.arcades, &socket, payload.host_token, HostCommand::Start).await); }
        });
        let app = state.clone();
        socket.on("arcade:host:next", move |socket: SocketRef, Data(payload): Data<HostAuth>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.arcades, &socket, payload.host_token, HostCommand::Next).await); }
        });
        let app = state.clone();
        socket.on("arcade:host:skip", move |socket: SocketRef, Data(payload): Data<HostAuth>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.arcades, &socket, payload.host_token, HostCommand::Skip).await); }
        });
        let app = state.clone();
        socket.on("arcade:host:pause", move |socket: SocketRef, Data(payload): Data<HostAuth>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.arcades, &socket, payload.host_token, HostCommand::Pause).await); }
        });
        let app = state.clone();
        socket.on("arcade:host:resume", move |socket: SocketRef, Data(payload): Data<HostAuth>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.arcades, &socket, payload.host_token, HostCommand::Resume).await); }
        });
        let app = state.clone();
        socket.on("arcade:host:lock", move |socket: SocketRef, Data(payload): Data<HostLock>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.arcades, &socket, payload.host_token, HostCommand::Lock(payload.locked)).await); }
        });
        let app = state.clone();
        socket.on("arcade:host:kick", move |socket: SocketRef, Data(payload): Data<HostKick>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.arcades, &socket, payload.host_token, HostCommand::Kick { player_id: payload.player_id, ban: payload.ban.unwrap_or(true) }).await); }
        });
        let app = state.clone();
        socket.on("arcade:host:end", move |socket: SocketRef, Data(payload): Data<HostAuth>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.arcades, &socket, payload.host_token, HostCommand::End).await); }
        });
        let app = state.clone();
        socket.on("arcade:host:replay", move |socket: SocketRef, Data(payload): Data<HostAuth>, ack: AckSender| {
            let state = app.clone();
            async move { send_ack(ack, host_action(&state.arcades, &socket, payload.host_token, HostCommand::Replay).await); }
        });

        let app = state.clone();
        socket.on("arcade:player:leave", move |socket: SocketRef, ack: AckSender| {
            let state = app.clone();
            async move {
                if let Some(room_id) = state.arcades.leave_player(&socket.id.to_string()).await {
                    let _ = socket.leave(format!("arcade:{room_id}"));
                }
                send_ack(ack, Ok(json!({"left":true})));
            }
        });

        socket.on("arcade:ping:sync", |Data(payload): Data<Value>, ack: AckSender| {
            let client_sent = payload.get("clientSent").and_then(Value::as_i64).unwrap_or_default();
            ack.send(&json!({"ok":true,"data":{"clientSent":client_sent,"serverNow":chrono::Utc::now().timestamp_millis()}})).ok();
        });

        let app = state.clone();
        socket.on_disconnect(move |socket: SocketRef| {
            let state = app.clone();
            async move { state.arcades.disconnect(&socket.id.to_string()).await; }
        });
    });
}

fn client_ip_hash(socket: &SocketRef, state: &AppState) -> String {
    let parts = socket.req_parts();
    let address = crate::client_ip::request_address(&parts.headers, crate::client_ip::peer_address(parts), state.config.trust_proxy_headers);
    crate::client_ip::hash_address(address, &state.config.jwt_secret)
}

async fn host_action(rooms: &crate::arcade::ArcadeRoomManager, socket: &SocketRef, token: String, command: HostCommand) -> Result<Value, AppError> {
    rooms.host_command(&socket.id.to_string(), &token, command).await?;
    Ok(json!({"accepted":true}))
}

fn send_ack<T: Serialize>(ack: AckSender, result: Result<T, AppError>) {
    let response = match result {
        Ok(data) => AckResponse { ok: true, data: serde_json::to_value(data).ok(), error: None },
        Err(error) => {
            let (_, code, message) = error.parts();
            AckResponse { ok: false, data: None, error: Some(SocketError { code, message }) }
        }
    };
    ack.send(&response).ok();
}
