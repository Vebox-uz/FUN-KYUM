use axum::{extract::{ConnectInfo, Path, State}, http::HeaderMap, Json};
use serde::Deserialize;
use std::net::SocketAddr;
use crate::{error::{AppError, AppResult}, game::PublicRoom, AppState};

#[derive(Debug, Deserialize)]#[serde(deny_unknown_fields)]pub struct CheckRoom { pin: String }

pub async fn check(State(state): State<AppState>, ConnectInfo(peer): ConnectInfo<SocketAddr>, headers: HeaderMap, Json(payload): Json<CheckRoom>) -> AppResult<Json<serde_json::Value>> {
    let address = crate::client_ip::request_address(&headers, Some(peer.ip()), state.config.trust_proxy_headers);
    let ip_hash = crate::client_ip::hash_address(address, &state.config.jwt_secret);
    // A whole classroom often shares one NAT address, so allow a burst large enough for every student.
    state.limits.check(&format!("room-check:{ip_hash}"), 180, std::time::Duration::from_secs(60)).await?;
    let room = if payload.pin.len() == 6 && payload.pin.bytes().all(|byte| byte.is_ascii_digit()) { state.rooms.public_info(&payload.pin).await } else { None };
    let arcade_room = if room.is_none() && payload.pin.len() == 6 && payload.pin.bytes().all(|byte| byte.is_ascii_digit()) { state.arcades.public_info(&payload.pin).await } else { None };
    tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    Ok(Json(match (room, arcade_room) {
        (Some(room), _) => serde_json::json!({"valid": !room.locked && room.state == "lobby", "quizTitle": room.quiz_title}),
        (None, Some(room)) => serde_json::json!({"valid": !room.locked && room.state == "lobby", "quizTitle": room.quiz_title, "gameId": room.game_id}),
        (None, None) => serde_json::json!({"valid": false})
    }))
}

pub async fn public_info(State(state): State<AppState>, ConnectInfo(peer): ConnectInfo<SocketAddr>, headers: HeaderMap, Path(pin): Path<String>) -> AppResult<Json<PublicRoom>> {
    let address = crate::client_ip::request_address(&headers, Some(peer.ip()), state.config.trust_proxy_headers);
    let ip_hash = crate::client_ip::hash_address(address, &state.config.jwt_secret);
    state.limits.check(&format!("room-public:{ip_hash}"), 240, std::time::Duration::from_secs(60)).await?;
    if pin.len() != 6 || !pin.bytes().all(|byte| byte.is_ascii_digit()) { return Err(AppError::NotFound); }
    state.rooms.public_info(&pin).await.map(Json).ok_or(AppError::NotFound)
}
