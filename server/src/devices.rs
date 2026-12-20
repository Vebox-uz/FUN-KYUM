//! Signed-in device tracking, new-device alerts and location metadata.
//!
//! The browser keeps a random device key in `localStorage` and sends it in the
//! `x-device-key` header. The server hashes it with `JWT_SECRET` (HMAC) so the
//! database never stores the raw key, upserts a `user_devices` row and, when the
//! device is new (or was revoked before), stores a `new_device` notification.

use axum::{extract::{Path, State}, http::{HeaderMap, StatusCode}, Json};
use chrono::{DateTime, Utc};
use hmac::{Hmac, Mac};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use sqlx::Row;
use uuid::Uuid;
use crate::{auth::AuthUser, error::{AppError, AppResult}, AppState};

pub const DEVICE_KEY_HEADER: &str = "x-device-key";
pub const DEVICE_INFO_HEADER: &str = "x-device-info";
pub const MAX_DEVICE_KEY_LEN: usize = 128;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceRow {
    pub id: Uuid,
    pub label: String,
    pub platform: String,
    pub browser: String,
    pub user_agent: String,
    pub ip_address: String,
    pub approximate_location: String,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub location_source: String,
    pub first_seen_at: DateTime<Utc>,
    pub last_seen_at: DateTime<Utc>,
    pub last_login_at: Option<DateTime<Utc>>,
    pub revoked_at: Option<DateTime<Utc>>,
    pub current: bool,
    pub most_recent: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationRow {
    pub id: Uuid,
    pub kind: String,
    pub title: String,
    pub body: String,
    pub meta: Value,
    pub read_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
}

pub fn sanitize_device_key(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.len() < 16 || trimmed.len() > MAX_DEVICE_KEY_LEN { return None; }
    if !trimmed.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')) { return None; }
    Some(trimmed.to_owned())
}

pub fn hash_device_key(state: &AppState, raw: &str) -> Vec<u8> {
    type HmacSha256 = Hmac<Sha256>;
    let mut mac = HmacSha256::new_from_slice(&state.config.jwt_secret).expect("HMAC accepts keys of any size");
    mac.update(b"quizblast:device:v1\0");
    mac.update(raw.as_bytes());
    mac.finalize().into_bytes().to_vec()
}

pub fn fallback_device_hash(user_id: Uuid, user_agent: &str) -> Vec<u8> {
    let mut hasher = Sha256::new();
    hasher.update(b"quizblast:device-ua:v1\0");
    hasher.update(user_id.as_bytes());
    hasher.update(user_agent.as_bytes());
    hasher.finalize().to_vec()
}

pub fn request_device_hash(state: &AppState, user_id: Uuid, headers: &HeaderMap) -> Vec<u8> {
    match headers.get(DEVICE_KEY_HEADER).and_then(|value| value.to_str().ok()).and_then(sanitize_device_key) {
        Some(key) => hash_device_key(state, &key),
        None => fallback_device_hash(user_id, user_agent(headers)),
    }
}

fn user_agent(headers: &HeaderMap) -> &str {
    headers.get(axum::http::header::USER_AGENT).and_then(|value| value.to_str().ok()).unwrap_or("")
}

fn device_info(headers: &HeaderMap) -> Option<Value> {
    let raw = headers.get(DEVICE_INFO_HEADER)?.to_str().ok()?;
    serde_json::from_str::<Value>(raw).ok().filter(Value::is_object)
}

fn header_text<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers.get(name).and_then(|value| value.to_str().ok()).map(str::trim).filter(|value| !value.is_empty())
}

fn text_field(payload: Option<&Value>, key: &str, max: usize) -> Option<String> {
    payload
        .and_then(|value| value.get(key))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| value.chars().filter(|c| !c.is_control()).take(max).collect::<String>())
}

fn detect_platform(ua: &str) -> String {
    let lower = ua.to_ascii_lowercase();
    if lower.contains("ipad") { "iPad".into() }
    else if lower.contains("iphone") { "iPhone".into() }
    else if lower.contains("android") { "Android".into() }
    else if lower.contains("windows") { "Windows".into() }
    else if lower.contains("mac os") || lower.contains("macintosh") { "macOS".into() }
    else if lower.contains("cros") { "ChromeOS".into() }
    else if lower.contains("linux") { "Linux".into() }
    else { "Unknown platform".into() }
}

fn detect_browser(ua: &str) -> String {
    let lower = ua.to_ascii_lowercase();
    if lower.contains("edg/") { "Edge".into() }
    else if lower.contains("opr/") || lower.contains("opera") { "Opera".into() }
    else if lower.contains("samsungbrowser") { "Samsung Internet".into() }
    else if lower.contains("chrome/") { "Chrome".into() }
    else if lower.contains("firefox/") { "Firefox".into() }
    else if lower.contains("safari/") { "Safari".into() }
    else { "Unknown browser".into() }
}

struct DeviceDescription {
    label: String,
    platform: String,
    browser: String,
    user_agent: String,
    ip: String,
    location_label: String,
    latitude: Option<f64>,
    longitude: Option<f64>,
    location_source: String,
}

fn describe_device(headers: &HeaderMap, ip: String, trust_proxy_geo: bool) -> DeviceDescription {
    let ua: String = user_agent(headers).chars().take(400).collect();
    let payload = device_info(headers);
    let platform = text_field(payload.as_ref(), "platform", 60).unwrap_or_else(|| detect_platform(&ua));
    let browser = text_field(payload.as_ref(), "browser", 60).unwrap_or_else(|| detect_browser(&ua));
    let geo = payload.as_ref().and_then(|value| value.get("geo"));
    let mut latitude = geo.and_then(|value| value.get("latitude")).and_then(Value::as_f64).filter(|value| value.is_finite() && value.abs() <= 90.0);
    let mut longitude = geo.and_then(|value| value.get("longitude")).and_then(Value::as_f64).filter(|value| value.is_finite() && value.abs() <= 180.0);
    let mut location_label = text_field(geo, "label", 160).unwrap_or_default();
    let mut location_source = if latitude.is_some() && longitude.is_some() { "gps".to_owned() } else if !location_label.is_empty() { "manual".to_owned() } else { String::new() };
    // Only trust geo headers when the deployment has explicitly enabled trusted
    // proxy headers and the API is private behind that proxy. Cloudflare's edge
    // can supply an approximate city/country and coordinates without exposing
    // the visitor's IP to a third-party lookup service.
    if trust_proxy_geo && location_source.is_empty() {
        let city = header_text(headers, "cf-ipcity");
        let region = header_text(headers, "cf-region");
        let country = header_text(headers, "cf-ipcountry");
        location_label = [city, region, country].into_iter().flatten().collect::<Vec<_>>().join(", ");
        latitude = header_text(headers, "cf-latitude").and_then(|value| value.parse::<f64>().ok()).filter(|value| value.is_finite() && value.abs() <= 90.0);
        longitude = header_text(headers, "cf-longitude").and_then(|value| value.parse::<f64>().ok()).filter(|value| value.is_finite() && value.abs() <= 180.0);
        if !location_label.is_empty() || (latitude.is_some() && longitude.is_some()) { location_source = "ip".to_owned(); }
    }
    let label = text_field(payload.as_ref(), "label", 80).unwrap_or_else(|| format!("{platform} · {browser}"));
    DeviceDescription { label, platform, browser, user_agent: ua, ip, location_label, latitude, longitude, location_source }
}

/// Upserts the device row for a fresh login and writes a `new_device` notification
/// when the device has never been seen (or had been signed out before).
pub async fn record_device(state: &AppState, user_id: Uuid, headers: &HeaderMap, ip: String) -> AppResult<(Uuid, bool)> {
    let key = request_device_hash(state, user_id, headers);
    let info = describe_device(headers, ip, state.config.trust_proxy_headers);
    let existing = sqlx::query("SELECT id,revoked_at FROM user_devices WHERE user_id=$1 AND device_key_hash=$2")
        .bind(user_id).bind(&key).fetch_optional(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    let now = Utc::now();
    let (device_id, is_new) = match existing {
        Some(row) => {
            let id: Uuid = row.try_get("id").map_err(|_| AppError::Unavailable)?;
            let revoked_at: Option<DateTime<Utc>> = row.try_get("revoked_at").map_err(|_| AppError::Unavailable)?;
            sqlx::query("UPDATE user_devices SET label=$2,platform=$3,browser=$4,user_agent=$5,ip_address=$6,approximate_location=CASE WHEN $7<>'' THEN $7 ELSE approximate_location END,latitude=COALESCE($8,latitude),longitude=COALESCE($9,longitude),location_source=CASE WHEN $10<>'' THEN $10 ELSE location_source END,last_seen_at=$11,last_login_at=$11,revoked_at=NULL WHERE id=$12")
                .bind(id).bind(&info.label).bind(&info.platform).bind(&info.browser).bind(&info.user_agent).bind(&info.ip)
                .bind(&info.location_label).bind(info.latitude).bind(info.longitude).bind(&info.location_source)
                .bind(now).bind(id)
                .execute(&state.pool).await.map_err(|_| AppError::Unavailable)?;
            (id, revoked_at.is_some())
        }
        None => {
            let id = Uuid::new_v4();
            sqlx::query("INSERT INTO user_devices(id,user_id,device_key_hash,label,platform,browser,user_agent,ip_address,approximate_location,latitude,longitude,location_source,first_seen_at,last_seen_at,last_login_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13,$13)")
                .bind(id).bind(user_id).bind(&key).bind(&info.label).bind(&info.platform).bind(&info.browser).bind(&info.user_agent).bind(&info.ip)
                .bind(&info.location_label).bind(info.latitude).bind(info.longitude).bind(&info.location_source).bind(now)
                .execute(&state.pool).await.map_err(|_| AppError::Unavailable)?;
            (id, true)
        }
    };
    if is_new {
        let _ = notify_new_device(state, user_id, device_id, &info).await;
    }
    Ok((device_id, is_new))
}

async fn notify_new_device(state: &AppState, user_id: Uuid, device_id: Uuid, info: &DeviceDescription) -> AppResult<()> {
    let enabled: Option<bool> = sqlx::query_scalar("SELECT notify_new_device FROM users WHERE id=$1")
        .bind(user_id).fetch_optional(&state.pool).await.unwrap_or(None);
    if enabled == Some(false) { return Ok(()); }
    let address = if info.ip.is_empty() { "unknown IP".to_owned() } else { info.ip.clone() };
    let place = if info.location_label.is_empty() { String::new() } else { format!(" · {}", info.location_label) };
    let body = format!("{} ({}) signed in from {}{}. If this was not you, sign it out below and change your password.", info.label, info.browser, address, place);
    sqlx::query("INSERT INTO account_notifications(user_id,kind,title,body,meta) VALUES($1,'new_device','New device signed in',$2,$3)")
        .bind(user_id)
        .bind(body.chars().take(500).collect::<String>())
        .bind(json!({
            "deviceId": device_id,
            "label": info.label,
            "platform": info.platform,
            "browser": info.browser,
            "ipAddress": info.ip,
            "location": info.location_label,
            "locationSource": info.location_source
        }))
        .execute(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    Ok(())
}

pub async fn list_devices(State(state): State<AppState>, user: AuthUser, headers: HeaderMap) -> AppResult<Json<Value>> {
    let current_hash = request_device_hash(&state, user.id, &headers);
    let rows = sqlx::query("SELECT id,label,platform,browser,user_agent,ip_address,approximate_location,latitude,longitude,location_source,first_seen_at,last_seen_at,last_login_at,revoked_at,device_key_hash FROM user_devices WHERE user_id=$1 AND revoked_at IS NULL ORDER BY COALESCE(last_login_at,last_seen_at) DESC LIMIT 50")
        .bind(user.id).fetch_all(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    let mut devices: Vec<(DeviceRow, Vec<u8>)> = Vec::new();
    for row in rows {
        let hash: Vec<u8> = row.try_get("device_key_hash").unwrap_or_default();
        let last_seen_at: DateTime<Utc> = row.try_get("last_seen_at").map_err(|_| AppError::Unavailable)?;
        devices.push((DeviceRow {
            id: row.try_get("id").map_err(|_| AppError::Unavailable)?,
            label: row.try_get("label").unwrap_or_default(),
            platform: row.try_get("platform").unwrap_or_default(),
            browser: row.try_get("browser").unwrap_or_default(),
            user_agent: row.try_get("user_agent").unwrap_or_default(),
            ip_address: row.try_get("ip_address").unwrap_or_default(),
            approximate_location: row.try_get("approximate_location").unwrap_or_default(),
            latitude: row.try_get("latitude").ok().flatten(),
            longitude: row.try_get("longitude").ok().flatten(),
            location_source: row.try_get("location_source").unwrap_or_default(),
            first_seen_at: row.try_get("first_seen_at").map_err(|_| AppError::Unavailable)?,
            last_seen_at,
            last_login_at: row.try_get("last_login_at").ok().flatten(),
            revoked_at: row.try_get("revoked_at").ok().flatten(),
            current: hash == current_hash,
            most_recent: false,
        }, hash));
    }
    // Rows are already ordered by most recent sign-in first; the first entry is
    // the device that logged in last. It is the one protected by the rule.
    let newest_id = devices.first().map(|(device, _)| device.id);
    for (device, _) in &mut devices {
        device.most_recent = Some(device.id) == newest_id;
    }
    let items: Vec<DeviceRow> = devices.into_iter().map(|(device, _)| device).collect();
    let current_id = items.iter().find(|device| device.current).map(|device| device.id);
    Ok(Json(json!({
        "items": items,
        "currentDeviceId": current_id,
        "mostRecentDeviceId": newest_id,
    })))
}

async fn active_device_id_for_hash(state: &AppState, user_id: Uuid, hash: &[u8]) -> AppResult<Option<Uuid>> {
    let row = sqlx::query("SELECT id FROM user_devices WHERE user_id=$1 AND device_key_hash=$2 AND revoked_at IS NULL")
        .bind(user_id).bind(hash).fetch_optional(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    Ok(row.and_then(|row| row.try_get::<Uuid, _>("id").ok()))
}

async fn newest_active_device_id(state: &AppState, user_id: Uuid) -> AppResult<Option<Uuid>> {
    let row = sqlx::query("SELECT id FROM user_devices WHERE user_id=$1 AND revoked_at IS NULL ORDER BY COALESCE(last_login_at,last_seen_at) DESC LIMIT 1")
        .bind(user_id).fetch_optional(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    Ok(row.and_then(|row| row.try_get::<Uuid, _>("id").ok()))
}

fn most_recent_conflict() -> AppError {
    AppError::Conflict("The most recently signed-in device cannot remove other devices. Sign in from another device or sign out from this one first.".into())
}

pub async fn revoke_device(State(state): State<AppState>, user: AuthUser, headers: HeaderMap, Path(device_id): Path<Uuid>) -> AppResult<(StatusCode, Json<Value>)> {
    let owns: i64 = sqlx::query_scalar("SELECT count(*) FROM user_devices WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL")
        .bind(device_id).bind(user.id).fetch_one(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    if owns == 0 { return Err(AppError::NotFound); }
    let current_hash = request_device_hash(&state, user.id, &headers);
    let current_id = active_device_id_for_hash(&state, user.id, &current_hash).await?;
    if current_id == Some(device_id) {
        return Err(AppError::Conflict("You cannot sign out the device you are using right now.".into()));
    }
    if current_id.is_some() && current_id == newest_active_device_id(&state, user.id).await? {
        return Err(most_recent_conflict());
    }
    sqlx::query("UPDATE user_devices SET revoked_at=now() WHERE id=$1 AND user_id=$2")
        .bind(device_id).bind(user.id).execute(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    sqlx::query("UPDATE refresh_tokens SET revoked_at=COALESCE(revoked_at,now()) WHERE device_id=$1 AND revoked_at IS NULL")
        .bind(device_id).execute(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    let remaining: i64 = sqlx::query_scalar("SELECT count(*) FROM user_devices WHERE user_id=$1 AND revoked_at IS NULL")
        .bind(user.id).fetch_one(&state.pool).await.unwrap_or(0);
    if remaining == 0 {
        let _ = sqlx::query("UPDATE users SET token_version=token_version+1 WHERE id=$1").bind(user.id).execute(&state.pool).await;
        let _ = sqlx::query("UPDATE refresh_tokens SET revoked_at=COALESCE(revoked_at,now()) WHERE user_id=$1 AND revoked_at IS NULL").bind(user.id).execute(&state.pool).await;
    }
    Ok((StatusCode::OK, Json(json!({ "revoked": true, "remainingDevices": remaining }))))
}

pub async fn sign_out_others(State(state): State<AppState>, user: AuthUser, headers: HeaderMap) -> AppResult<(StatusCode, Json<Value>)> {
    let current_hash = request_device_hash(&state, user.id, &headers);
    let current_id = active_device_id_for_hash(&state, user.id, &current_hash).await?;
    if current_id.is_some() && current_id == newest_active_device_id(&state, user.id).await? {
        return Err(most_recent_conflict());
    }
    sqlx::query("UPDATE user_devices SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL AND device_key_hash<>$2")
        .bind(user.id).bind(&current_hash).execute(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    sqlx::query("UPDATE refresh_tokens SET revoked_at=COALESCE(revoked_at,now()) WHERE user_id=$1 AND revoked_at IS NULL AND (device_id IS NULL OR $2::uuid IS NULL OR device_id<>$2)")
        .bind(user.id).bind(current_id).execute(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    Ok((StatusCode::OK, Json(json!({ "revoked": true }))))
}

pub async fn list_notifications(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<Value>> {
    let rows = sqlx::query("SELECT id,kind,title,body,meta,read_at,created_at FROM account_notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 60")
        .bind(user.id).fetch_all(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    let items: Vec<NotificationRow> = rows.into_iter().filter_map(|row| Some(NotificationRow {
        id: row.try_get("id").ok()?,
        kind: row.try_get("kind").ok()?,
        title: row.try_get("title").unwrap_or_default(),
        body: row.try_get("body").unwrap_or_default(),
        meta: row.try_get("meta").unwrap_or(Value::Null),
        read_at: row.try_get("read_at").ok().flatten(),
        created_at: row.try_get("created_at").ok()?,
    })).collect();
    let unread = items.iter().filter(|item| item.read_at.is_none()).count();
    Ok(Json(json!({ "items": items, "unread": unread })))
}

pub async fn mark_notification_read(State(state): State<AppState>, user: AuthUser, Path(notification_id): Path<Uuid>) -> AppResult<Json<Value>> {
    let result = sqlx::query("UPDATE account_notifications SET read_at=COALESCE(read_at,now()) WHERE id=$1 AND user_id=$2")
        .bind(notification_id).bind(user.id).execute(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    if result.rows_affected() == 0 { return Err(AppError::NotFound); }
    Ok(Json(json!({ "ok": true })))
}

pub async fn mark_all_notifications_read(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<Value>> {
    sqlx::query("UPDATE account_notifications SET read_at=COALESCE(read_at,now()) WHERE user_id=$1 AND read_at IS NULL")
        .bind(user.id).execute(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn update_location(State(state): State<AppState>, user: AuthUser, headers: HeaderMap, Json(payload): Json<Value>) -> AppResult<Json<Value>> {
    let hash = request_device_hash(&state, user.id, &headers);
    let latitude = payload.get("latitude").and_then(Value::as_f64).filter(|value| value.is_finite() && value.abs() <= 90.0);
    let longitude = payload.get("longitude").and_then(Value::as_f64).filter(|value| value.is_finite() && value.abs() <= 180.0);
    let label = text_field(Some(&payload), "label", 160).unwrap_or_default();
    let source = text_field(Some(&payload), "source", 20).unwrap_or_else(|| "gps".to_owned());
    if latitude.is_none() && longitude.is_none() && label.is_empty() {
        return Err(AppError::Validation("Share a location or an address to save it.".into()));
    }
    sqlx::query("UPDATE user_devices SET approximate_location=CASE WHEN $3<>'' THEN $3 ELSE approximate_location END,latitude=COALESCE($4,latitude),longitude=COALESCE($5,longitude),location_source=CASE WHEN $3<>'' OR $4 IS NOT NULL THEN $6 ELSE location_source END WHERE user_id=$1 AND device_key_hash=$2")
        .bind(user.id).bind(&hash).bind(&label).bind(latitude).bind(longitude).bind(&source)
        .execute(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    Ok(Json(json!({ "ok": true })))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn device_keys_are_strictly_sanitized() {
        assert!(sanitize_device_key("short").is_none());
        assert!(sanitize_device_key("has spaces in the key value").is_none());
        assert!(sanitize_device_key("device-key_0123456789.abcdef").is_some());
        assert!(sanitize_device_key(&"a".repeat(200)).is_none());
    }
    #[test]
    fn trusted_edge_geo_headers_add_ip_approximate_location_only_when_enabled() {
        let mut headers = HeaderMap::new();
        headers.insert("cf-ipcity", "Tashkent".parse().unwrap());
        headers.insert("cf-region", "Tashkent".parse().unwrap());
        headers.insert("cf-ipcountry", "UZ".parse().unwrap());
        headers.insert("cf-latitude", "41.3111".parse().unwrap());
        headers.insert("cf-longitude", "69.2401".parse().unwrap());
        let ignored = describe_device(&headers, "203.0.113.1".into(), false);
        assert!(ignored.location_label.is_empty());
        assert!(ignored.latitude.is_none());
        let trusted = describe_device(&headers, "203.0.113.1".into(), true);
        assert_eq!(trusted.location_label, "Tashkent, Tashkent, UZ");
        assert_eq!(trusted.location_source, "ip");
        assert_eq!(trusted.latitude, Some(41.3111));
        assert_eq!(trusted.longitude, Some(69.2401));
    }

    #[test]
    fn user_agent_fallbacks_detect_platform_and_browser() {
        assert_eq!(detect_browser("Mozilla/5.0 Chrome/126.0 Safari/537.36"), "Chrome");
        assert_eq!(detect_browser("Mozilla/5.0 Firefox/128.0"), "Firefox");
        assert_eq!(detect_browser("Mozilla/5.0 Edg/126.0"), "Edge");
        assert_eq!(detect_platform("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)"), "iPhone");
        assert_eq!(detect_platform("Mozilla/5.0 (Windows NT 10.0)"), "Windows");
    }
}
