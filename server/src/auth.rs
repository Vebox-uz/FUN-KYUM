use argon2::{password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString}, Argon2, Algorithm, Params, Version};
use axum::{async_trait, extract::{ConnectInfo, FromRequestParts, State}, http::{header, request::Parts, HeaderMap, HeaderValue, StatusCode}, Json};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::{Duration, Utc};
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use rand::{rngs::OsRng as CryptoRng, RngCore};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::Row;
use std::net::SocketAddr;
use uuid::Uuid;
use crate::{error::{AppError, AppResult}, models::{is_safe_image_url, User, UserRow}, AppState};

#[derive(Debug, Clone)]pub struct AuthUser { pub id: Uuid, pub email: String, pub display_name: String, pub avatar_url: Option<String> }
#[derive(Debug, Serialize, Deserialize)]struct Claims { sub: String, exp: usize, iat: usize, ver: i32 }
#[derive(Deserialize)]#[serde(rename_all = "camelCase", deny_unknown_fields)]pub struct RegisterInput { display_name: String, email: String, password: String }
#[derive(Deserialize)]#[serde(rename_all = "camelCase", deny_unknown_fields)]pub struct LoginInput { email: String, password: String }
fn deserialize_double_option<'de, D>(deserializer: D) -> Result<Option<Option<String>>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Some(Option::<String>::deserialize(deserializer)?))
}
#[derive(Deserialize)]#[serde(rename_all = "camelCase", deny_unknown_fields)]pub struct PatchInput {
    display_name: Option<String>,
    email: Option<String>,
    current_password: Option<String>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    avatar_url: Option<Option<String>>,
}
#[derive(Deserialize)]#[serde(rename_all = "camelCase", deny_unknown_fields)]pub struct ChangePasswordInput {
    current_password: String,
    new_password: String,
}
#[derive(Serialize)]#[serde(rename_all = "camelCase")]pub struct SessionResponse { user: User, access_token: String }

#[async_trait]
impl FromRequestParts<crate::AppState> for AuthUser {
    type Rejection = AppError;
    async fn from_request_parts(parts: &mut Parts, state: &crate::AppState) -> Result<Self, Self::Rejection> {
        let token = parts.headers.get(header::AUTHORIZATION).and_then(|value| value.to_str().ok()).and_then(|value| value.strip_prefix("Bearer ")).ok_or(AppError::Unauthorized)?;
        let key = DecodingKey::from_secret(&state.config.jwt_secret);
        let claims = decode::<Claims>(token, &key, &Validation::default()).map_err(|_| AppError::Unauthorized)?.claims;
        let id = Uuid::parse_str(&claims.sub).map_err(|_| AppError::Unauthorized)?;
        let user = sqlx::query_as::<_, UserRow>("SELECT id,display_name,email::text AS email,avatar_url,password_hash,verified,failed_login_attempts,locked_until,token_version FROM users WHERE id=$1 AND deleted_at IS NULL")
            .bind(id).fetch_optional(&state.pool).await.map_err(|_| AppError::Unavailable)?.ok_or(AppError::Unauthorized)?;
        if user.token_version != claims.ver { return Err(AppError::Unauthorized); }
        Ok(Self { id: user.id, email: user.email, display_name: user.display_name, avatar_url: user.avatar_url })
    }
}

pub async fn register(State(state): State<AppState>, ConnectInfo(peer): ConnectInfo<SocketAddr>, headers: HeaderMap, Json(input): Json<RegisterInput>) -> AppResult<(StatusCode, HeaderMap, Json<SessionResponse>)> {
    check_origin_if_present(&state, &headers)?;
    let address = crate::client_ip::request_address(&headers, Some(peer.ip()), state.config.trust_proxy_headers);
    let ip_key = crate::client_ip::hash_address(address, &state.config.jwt_secret);
    state.limits.check(&format!("register:{ip_key}"), 6, std::time::Duration::from_secs(3600)).await?;
    let display_name = input.display_name.trim();
    let email = input.email.trim().to_lowercase();
    if display_name.chars().count() < 2 || display_name.chars().count() > 40 { return Err(AppError::Validation("Display name must be 2–40 characters.".into())); }
    if !valid_email(&email) || email.len() > 254 { return Err(AppError::Validation("Enter a valid email address.".into())); }
    if input.password.chars().count() < 10 || input.password.chars().count() > 128 || is_common_password(&input.password) { return Err(AppError::Validation("Choose a password with at least 10 characters that is not commonly used.".into())); }
    let password_hash = hash_password(&input.password)?;
    let user = sqlx::query_as::<_, UserRow>("INSERT INTO users(email,display_name,password_hash) VALUES($1,$2,$3) RETURNING id,display_name,email::text AS email,avatar_url,password_hash,verified,failed_login_attempts,locked_until,token_version")
        .bind(email).bind(display_name).bind(password_hash).fetch_one(&state.pool).await.map_err(|error| if is_unique_violation(&error) { AppError::Conflict("An account with this email already exists.".into()) } else { AppError::Unavailable })?;
    let ip = client_ip_string(&headers, peer.0, &state);
    let device_id = crate::devices::record_device(&state, user.id, &headers, ip).await.ok().map(|(id, _)| id);
    issue_session(&state, user, StatusCode::CREATED, device_id).await
}

pub async fn login(State(state): State<AppState>, ConnectInfo(peer): ConnectInfo<SocketAddr>, headers: HeaderMap, Json(input): Json<LoginInput>) -> AppResult<(StatusCode, HeaderMap, Json<SessionResponse>)> {
    check_origin_if_present(&state, &headers)?;
    let email = input.email.trim().to_lowercase();
    let address = crate::client_ip::request_address(&headers, Some(peer.ip()), state.config.trust_proxy_headers);
    let key = crate::client_ip::hash_address(address, &state.config.jwt_secret);
    state.limits.check(&format!("login-ip:{key}"), 30, std::time::Duration::from_secs(900)).await?;
    state.limits.check(&format!("login-email:{}", Sha256::digest(email.as_bytes()).iter().map(|byte| format!("{byte:02x}")).collect::<String>()), 8, std::time::Duration::from_secs(900)).await?;
    let user = sqlx::query_as::<_, UserRow>("SELECT id,display_name,email::text AS email,avatar_url,password_hash,verified,failed_login_attempts,locked_until,token_version FROM users WHERE email=$1 AND deleted_at IS NULL")
        .bind(&email).fetch_optional(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    let Some(user) = user else { let _ = hash_password(&input.password); return Err(AppError::Unauthorized); };
    if user.locked_until.is_some_and(|until| until > Utc::now()) { return Err(AppError::Unauthorized); }
    if !verify_password(&user.password_hash, &input.password) {
        let attempts = user.failed_login_attempts + 1;
        let lock_for = if attempts >= 8 { Some(Utc::now() + Duration::minutes(15)) } else { None };
        let _ = sqlx::query("UPDATE users SET failed_login_attempts=$2,locked_until=$3 WHERE id=$1").bind(user.id).bind(attempts).bind(lock_for).execute(&state.pool).await;
        return Err(AppError::Unauthorized);
    }
    let _ = sqlx::query("UPDATE users SET failed_login_attempts=0,locked_until=NULL WHERE id=$1").bind(user.id).execute(&state.pool).await;
    let ip = client_ip_string(&headers, peer.0, &state);
    let device_id = crate::devices::record_device(&state, user.id, &headers, ip).await.ok().map(|(id, _)| id);
    crate::classroom::record_account_login(&state.pool, user.id, &user.display_name).await;
    issue_session(&state, user, StatusCode::OK, device_id).await
}

pub async fn refresh(State(state): State<AppState>, headers: HeaderMap) -> AppResult<(HeaderMap, Json<SessionResponse>)> {
    check_origin(&state, &headers)?;
    let token = read_cookie(&headers, "qb_refresh").ok_or(AppError::Unauthorized)?;
    let token_hash = Sha256::digest(token.as_bytes()).to_vec();
    let mut tx = state.pool.begin().await.map_err(|_| AppError::Unavailable)?;
    let row = sqlx::query("SELECT id,user_id,family_id,expires_at,revoked_at,device_id FROM refresh_tokens WHERE token_hash=$1 FOR UPDATE")
        .bind(&token_hash).fetch_optional(&mut *tx).await.map_err(|_| AppError::Unavailable)?.ok_or(AppError::Unauthorized)?;
    let token_id: Uuid = row.try_get("id").map_err(|_| AppError::Unavailable)?;
    let user_id: Uuid = row.try_get("user_id").map_err(|_| AppError::Unavailable)?;
    let family_id: Uuid = row.try_get("family_id").map_err(|_| AppError::Unavailable)?;
    let expires_at: chrono::DateTime<Utc> = row.try_get("expires_at").map_err(|_| AppError::Unavailable)?;
    let revoked_at: Option<chrono::DateTime<Utc>> = row.try_get("revoked_at").map_err(|_| AppError::Unavailable)?;
    let device_id: Option<Uuid> = row.try_get("device_id").ok().flatten();
    if revoked_at.is_some() {
        let _ = sqlx::query("UPDATE refresh_tokens SET revoked_at=COALESCE(revoked_at,now()) WHERE family_id=$1").bind(family_id).execute(&mut *tx).await;
        tx.commit().await.map_err(|_| AppError::Unavailable)?;
        return Err(AppError::Unauthorized);
    }
    if expires_at <= Utc::now() { return Err(AppError::Unauthorized); }
    let user = sqlx::query_as::<_, UserRow>("SELECT id,display_name,email::text AS email,avatar_url,password_hash,verified,failed_login_attempts,locked_until,token_version FROM users WHERE id=$1 AND deleted_at IS NULL FOR UPDATE")
        .bind(user_id).fetch_optional(&mut *tx).await.map_err(|_| AppError::Unavailable)?.ok_or(AppError::Unauthorized)?;
    let (refresh, refresh_hash) = new_refresh_token();
    let replacement = Uuid::new_v4();
    sqlx::query("INSERT INTO refresh_tokens(id,user_id,family_id,token_hash,expires_at,device_id) VALUES($1,$2,$3,$4,$5,$6)")
        .bind(replacement).bind(user.id).bind(family_id).bind(refresh_hash).bind(Utc::now() + Duration::days(30)).bind(device_id).execute(&mut *tx).await.map_err(|_| AppError::Unavailable)?;
    sqlx::query("UPDATE refresh_tokens SET revoked_at=now(),replaced_by=$2 WHERE id=$1").bind(token_id).bind(replacement).execute(&mut *tx).await.map_err(|_| AppError::Unavailable)?;
    tx.commit().await.map_err(|_| AppError::Unavailable)?;
    let token = make_access_token(&state, &user)?;
    let mut response_headers = HeaderMap::new();
    set_refresh_cookie(&mut response_headers, &refresh, state.config.production);
    Ok((response_headers, Json(SessionResponse { user: user.into(), access_token: token })))
}

pub async fn logout(State(state): State<AppState>, headers: HeaderMap) -> AppResult<(StatusCode, HeaderMap)> {
    check_origin(&state, &headers)?;
    if let Some(token) = read_cookie(&headers, "qb_refresh") {
        let hash = Sha256::digest(token.as_bytes()).to_vec();
        let mut device_id: Option<Uuid> = None;
        if let Ok(Some(row)) = sqlx::query("UPDATE refresh_tokens SET revoked_at=COALESCE(revoked_at,now()) WHERE token_hash=$1 RETURNING device_id")
            .bind(&hash).fetch_optional(&state.pool).await {
            device_id = row.try_get("device_id").ok().flatten();
        }
        if let Some(device_id) = device_id {
            // Signing out ends the session on that device, so it is no longer
            // an active device; a later login from it counts as a new device.
            let _ = sqlx::query("UPDATE user_devices SET revoked_at=COALESCE(revoked_at,now()) WHERE id=$1").bind(device_id).execute(&state.pool).await;
        }
    }
    Ok((StatusCode::NO_CONTENT, clear_refresh_cookie()))
}

fn client_ip_string(headers: &HeaderMap, peer: SocketAddr, state: &AppState) -> String {
    crate::client_ip::request_address(headers, Some(peer.ip()), state.config.trust_proxy_headers)
        .map(|address| address.to_string())
        .unwrap_or_default()
}

pub async fn me(user: AuthUser) -> Json<User> { Json(User { id: user.id, display_name: user.display_name, email: user.email, avatar_url: user.avatar_url }) }

pub async fn user_id_from_header(state: &AppState, headers: &HeaderMap) -> Option<Uuid> {
    let token = headers.get(header::AUTHORIZATION)?.to_str().ok()?.strip_prefix("Bearer ")?;
    let claims = decode::<Claims>(token, &DecodingKey::from_secret(&state.config.jwt_secret), &Validation::default()).ok()?.claims;
    let id = Uuid::parse_str(&claims.sub).ok()?;
    let version = sqlx::query_scalar::<_, i32>("SELECT token_version FROM users WHERE id=$1 AND deleted_at IS NULL").bind(id).fetch_optional(&state.pool).await.ok().flatten()?;
    (version == claims.ver).then_some(id)
}
pub async fn patch_me(State(state): State<AppState>, user: AuthUser, Json(input): Json<PatchInput>) -> AppResult<Json<User>> {
    if input.display_name.is_none() && input.email.is_none() && input.avatar_url.is_none() {
        return Err(AppError::Validation("Provide a display name, email address, or avatar to update.".into()));
    }
    let next_name = match input.display_name {
        Some(raw) => {
            let trimmed = raw.trim().to_owned();
            if trimmed.chars().count() < 2 || trimmed.chars().count() > 40 {
                return Err(AppError::Validation("Display name must be 2–40 characters.".into()));
            }
            trimmed
        }
        None => user.display_name.clone(),
    };
    let next_avatar = match input.avatar_url {
        None => user.avatar_url.clone(),
        Some(None) => None,
        Some(Some(raw)) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                None
            } else if is_safe_image_url(trimmed) {
                Some(trimmed.to_owned())
            } else {
                return Err(AppError::Validation("Avatar must use a valid public HTTPS image URL.".into()));
            }
        }
    };
    let current_email_lower = user.email.trim().to_lowercase();
    let (next_email, email_changed) = match input.email {
        Some(raw) => {
            let normalized = raw.trim().to_lowercase();
            if !valid_email(&normalized) || normalized.len() > 254 {
                return Err(AppError::Validation("Enter a valid email address.".into()));
            }
            let changed = normalized != current_email_lower;
            (normalized, changed)
        }
        None => (user.email.clone(), false),
    };
    if email_changed {
        state.limits.check(&format!("account-email:{}", user.id), 10, std::time::Duration::from_secs(900)).await?;
        let provided = input.current_password.as_deref().unwrap_or("");
        if provided.is_empty() {
            return Err(AppError::Validation("Enter your current password to change your email address.".into()));
        }
        let stored_hash = sqlx::query_scalar::<_, String>("SELECT password_hash FROM users WHERE id=$1 AND deleted_at IS NULL")
            .bind(user.id).fetch_optional(&state.pool).await.map_err(|_| AppError::Unavailable)?.ok_or(AppError::Unauthorized)?;
        if !verify_password(&stored_hash, provided) {
            return Err(AppError::Validation("Current password is incorrect.".into()));
        }
    }
    let row = sqlx::query("UPDATE users SET display_name=$2,email=$3,avatar_url=$4,verified=CASE WHEN $5 THEN FALSE ELSE verified END,updated_at=now() WHERE id=$1 AND deleted_at IS NULL RETURNING id,display_name,email::text AS email,avatar_url")
        .bind(user.id).bind(&next_name).bind(&next_email).bind(&next_avatar).bind(email_changed)
        .fetch_optional(&state.pool).await
        .map_err(|error| if is_unique_violation(&error) { AppError::Conflict("An account with this email already exists.".into()) } else { AppError::Unavailable })?
        .ok_or(AppError::Unauthorized)?;
    Ok(Json(User { id: row.try_get("id")?, display_name: row.try_get("display_name")?, email: row.try_get("email")?, avatar_url: row.try_get("avatar_url")? }))
}
pub async fn change_password(State(state): State<AppState>, user: AuthUser, headers: HeaderMap, Json(input): Json<ChangePasswordInput>) -> AppResult<(StatusCode, HeaderMap, Json<SessionResponse>)> {
    check_origin_if_present(&state, &headers)?;
    state.limits.check(&format!("account-password:{}", user.id), 8, std::time::Duration::from_secs(900)).await?;
    if input.current_password.is_empty() {
        return Err(AppError::Validation("Enter your current password.".into()));
    }
    if input.new_password.chars().count() < 10 || input.new_password.chars().count() > 128 || is_common_password(&input.new_password) {
        return Err(AppError::Validation("Choose a password with at least 10 characters that is not commonly used.".into()));
    }
    if input.new_password == input.current_password {
        return Err(AppError::Validation("Choose a new password that is different from your current one.".into()));
    }
    let stored = sqlx::query_as::<_, UserRow>("SELECT id,display_name,email::text AS email,avatar_url,password_hash,verified,failed_login_attempts,locked_until,token_version FROM users WHERE id=$1 AND deleted_at IS NULL")
        .bind(user.id).fetch_optional(&state.pool).await.map_err(|_| AppError::Unavailable)?.ok_or(AppError::Unauthorized)?;
    if !verify_password(&stored.password_hash, &input.current_password) {
        return Err(AppError::Validation("Current password is incorrect.".into()));
    }
    let new_hash = hash_password(&input.new_password)?;
    let mut tx = state.pool.begin().await.map_err(|_| AppError::Unavailable)?;
    let updated = sqlx::query_as::<_, UserRow>("UPDATE users SET password_hash=$2,token_version=token_version+1,updated_at=now() WHERE id=$1 AND deleted_at IS NULL RETURNING id,display_name,email::text AS email,avatar_url,password_hash,verified,failed_login_attempts,locked_until,token_version")
        .bind(user.id).bind(&new_hash).fetch_optional(&mut *tx).await.map_err(|_| AppError::Unavailable)?.ok_or(AppError::Unauthorized)?;
    sqlx::query("UPDATE refresh_tokens SET revoked_at=COALESCE(revoked_at,now()) WHERE user_id=$1 AND revoked_at IS NULL")
        .bind(user.id).execute(&mut *tx).await.map_err(|_| AppError::Unavailable)?;
    let _ = sqlx::query("UPDATE user_devices SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL AND device_key_hash<>$2")
        .bind(user.id).bind(crate::devices::request_device_hash(&state, user.id, &headers))
        .execute(&mut *tx).await;
    tx.commit().await.map_err(|_| AppError::Unavailable)?;
    let device_id = crate::devices::record_device(&state, user.id, &headers, String::new()).await.ok().map(|(id, _)| id);
    issue_session(&state, updated, StatusCode::OK, device_id).await
}
pub async fn logout_all(State(state): State<AppState>, user: AuthUser, headers: HeaderMap) -> AppResult<(StatusCode, HeaderMap)> {
    check_origin_if_present(&state, &headers)?;
    let mut tx = state.pool.begin().await.map_err(|_| AppError::Unavailable)?;
    sqlx::query("UPDATE users SET token_version=token_version+1,updated_at=now() WHERE id=$1 AND deleted_at IS NULL")
        .bind(user.id).execute(&mut *tx).await.map_err(|_| AppError::Unavailable)?;
    sqlx::query("UPDATE refresh_tokens SET revoked_at=COALESCE(revoked_at,now()) WHERE user_id=$1 AND revoked_at IS NULL")
        .bind(user.id).execute(&mut *tx).await.map_err(|_| AppError::Unavailable)?;
    sqlx::query("UPDATE user_devices SET revoked_at=COALESCE(revoked_at,now()) WHERE user_id=$1 AND revoked_at IS NULL")
        .bind(user.id).execute(&mut *tx).await.map_err(|_| AppError::Unavailable)?;
    tx.commit().await.map_err(|_| AppError::Unavailable)?;
    Ok((StatusCode::NO_CONTENT, clear_refresh_cookie()))
}
pub async fn delete_me(State(state): State<AppState>, user: AuthUser) -> AppResult<(StatusCode, HeaderMap)> {
    let mut tx = state.pool.begin().await?;
    sqlx::query("UPDATE users SET deleted_at=now(),email=concat('deleted+',id::text,'@invalid.local'),display_name='Deleted user',avatar_url=NULL,password_hash='!',token_version=token_version+1 WHERE id=$1").bind(user.id).execute(&mut *tx).await?;
    sqlx::query("UPDATE quizzes q SET like_count=GREATEST(0,q.like_count-l.count) FROM (SELECT quiz_id,count(*)::bigint AS count FROM quiz_likes WHERE user_id=$1 GROUP BY quiz_id) l WHERE q.id=l.quiz_id").bind(user.id).execute(&mut *tx).await?;
    sqlx::query("DELETE FROM quiz_likes WHERE user_id=$1").bind(user.id).execute(&mut *tx).await?;
    sqlx::query("UPDATE quizzes SET owner_id=NULL,deleted_at=COALESCE(deleted_at,now()) WHERE owner_id=$1 AND NOT is_official").bind(user.id).execute(&mut *tx).await?;
    sqlx::query("DELETE FROM image_assets WHERE user_id=$1").bind(user.id).execute(&mut *tx).await?;
    sqlx::query("UPDATE refresh_tokens SET revoked_at=COALESCE(revoked_at,now()) WHERE user_id=$1").bind(user.id).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok((StatusCode::NO_CONTENT, clear_refresh_cookie()))
}

async fn issue_session(state: &AppState, user: UserRow, status: StatusCode, device_id: Option<Uuid>) -> AppResult<(StatusCode, HeaderMap, Json<SessionResponse>)> {
    let (refresh, hash) = new_refresh_token(); let family = Uuid::new_v4();
    sqlx::query("INSERT INTO refresh_tokens(user_id,family_id,token_hash,expires_at,device_id) VALUES($1,$2,$3,$4,$5)")
        .bind(user.id).bind(family).bind(hash).bind(Utc::now() + Duration::days(30)).bind(device_id).execute(&state.pool).await?;
    let access = make_access_token(state, &user)?;
    let mut headers = HeaderMap::new(); set_refresh_cookie(&mut headers, &refresh, state.config.production);
    Ok((status, headers, Json(SessionResponse { user: user.into(), access_token: access })))
}
fn make_access_token(state: &AppState, user: &UserRow) -> AppResult<String> {
    let now = Utc::now(); let claims = Claims { sub: user.id.to_string(), exp: (now + Duration::minutes(15)).timestamp() as usize, iat: now.timestamp() as usize, ver: user.token_version };
    encode(&Header::default(), &claims, &EncodingKey::from_secret(&state.config.jwt_secret)).map_err(|_| AppError::Unavailable)
}
fn hash_password(password: &str) -> AppResult<String> {
    let salt = SaltString::generate(&mut OsRng);
    let params = Params::new(19_456, 2, 1, Some(32)).map_err(|_| AppError::Unavailable)?;
    let hasher = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    hasher.hash_password(password.as_bytes(), &salt).map(|hash| hash.to_string()).map_err(|_| AppError::Unavailable)
}
fn verify_password(stored: &str, password: &str) -> bool {
    let Ok(hash) = PasswordHash::new(stored) else { return false; };
    let params = Params::new(19_456, 2, 1, Some(32)).ok();
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params.unwrap_or_default()).verify_password(password.as_bytes(), &hash).is_ok()
}
fn new_refresh_token() -> (String, Vec<u8>) { let mut bytes = [0_u8; 32]; CryptoRng.fill_bytes(&mut bytes); let token = URL_SAFE_NO_PAD.encode(bytes); let hash = Sha256::digest(token.as_bytes()).to_vec(); (token, hash) }
fn set_refresh_cookie(headers: &mut HeaderMap, token: &str, _production: bool) { let value = format!("qb_refresh={token}; Path=/api/v1/auth; Max-Age=2592000; HttpOnly; Secure; SameSite=None"); if let Ok(value) = HeaderValue::from_str(&value) { headers.insert(header::SET_COOKIE, value); } }
fn read_cookie(headers: &HeaderMap, name: &str) -> Option<String> { headers.get(header::COOKIE)?.to_str().ok()?.split(';').filter_map(|part| part.trim().split_once('=')).find(|(key, _)| *key == name).map(|(_, value)| value.to_owned()) }
fn check_origin(state: &AppState, headers: &HeaderMap) -> AppResult<()> { let origin = headers.get(header::ORIGIN).and_then(|value| value.to_str().ok()).ok_or(AppError::Forbidden)?; if !state.origins.allows(origin) { return Err(AppError::Forbidden); } Ok(()) }
fn check_origin_if_present(state: &AppState, headers: &HeaderMap) -> AppResult<()> { if headers.contains_key(header::ORIGIN) { check_origin(state, headers) } else { Ok(()) } }
fn clear_refresh_cookie() -> HeaderMap {
    let mut headers = HeaderMap::new();
    headers.insert(header::SET_COOKIE, HeaderValue::from_static("qb_refresh=; Path=/api/v1/auth; Max-Age=0; HttpOnly; Secure; SameSite=None"));
    headers
}
fn valid_email(email: &str) -> bool {
    if email.chars().any(char::is_whitespace) { return false; }
    let mut pieces = email.split('@');
    matches!((pieces.next(), pieces.next(), pieces.next()), (Some(local), Some(domain), None) if !local.is_empty() && domain.contains('.') && !domain.starts_with('.') && !domain.ends_with('.'))
}
fn is_common_password(password: &str) -> bool { ["password123", "1234567890", "qwerty12345", "letmein123", "iloveyou123", "admin12345", "welcome1234"].iter().any(|candidate| password.eq_ignore_ascii_case(candidate)) }
fn is_unique_violation(error: &sqlx::Error) -> bool { error.as_database_error().and_then(|db| db.code()).as_deref() == Some("23505") }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn patch_input_accepts_partial_updates_and_rejects_unknown_fields() {
        let name_only: PatchInput = serde_json::from_str(r#"{"displayName":"Ada"}"#).expect("name only");
        assert_eq!(name_only.display_name.as_deref(), Some("Ada"));
        assert!(name_only.email.is_none());
        assert!(name_only.avatar_url.is_none());
        let clear_avatar: PatchInput = serde_json::from_str(r#"{"avatarUrl":null}"#).expect("clear avatar");
        assert_eq!(clear_avatar.avatar_url, Some(None));
        let set_avatar: PatchInput = serde_json::from_str(r#"{"avatarUrl":"https://i.ibb.co/abc/avatar.jpg"}"#).expect("set avatar");
        assert_eq!(set_avatar.avatar_url, Some(Some("https://i.ibb.co/abc/avatar.jpg".to_owned())));
        let email_update: PatchInput = serde_json::from_str(r#"{"email":"ada@example.com","currentPassword":"correct horse battery"}"#).expect("email update");
        assert_eq!(email_update.email.as_deref(), Some("ada@example.com"));
        assert!(serde_json::from_str::<PatchInput>(r#"{"displayName":"Ada","role":"admin"}"#).is_err());
    }

    #[test]
    fn email_and_password_checks_guard_basic_cases() {
        assert!(valid_email("ada@example.com"));
        assert!(!valid_email("ada lovelace@example.com"));
        assert!(!valid_email("missing-domain@"));
        assert!(is_common_password("Password123"));
        assert!(!is_common_password("a-stronger-quiz-passphrase"));
    }
}
