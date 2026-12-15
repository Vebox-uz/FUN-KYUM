use axum::{extract::Request, http::{header, HeaderValue, Method, StatusCode}, middleware::Next, response::Response};
use std::{collections::HashSet, sync::Arc};
use tokio::sync::RwLock;
use crate::error::AppError;

#[derive(Clone, Default)]
pub struct RateLimiter { buckets: Arc<RwLock<std::collections::HashMap<String, (u32, std::time::Instant)>>> }
impl RateLimiter {
    pub async fn check(&self, key: &str, limit: u32, window: std::time::Duration) -> Result<(), AppError> {
        let mut buckets = self.buckets.write().await;
        let now = std::time::Instant::now();
        let entry = buckets.entry(key.to_owned()).or_insert((0, now));
        if now.duration_since(entry.1) >= window { *entry = (0, now); }
        entry.0 += 1;
        if entry.0 > limit { return Err(AppError::RateLimited); }
        if buckets.len() > 50_000 { buckets.retain(|_, (_, started)| now.duration_since(*started) < window * 2); }
        Ok(())
    }
}

#[derive(Clone)]
pub struct OriginPolicy { allowed: Arc<HashSet<String>> }
impl OriginPolicy { pub fn new(origins: &[String]) -> Self { Self { allowed: Arc::new(origins.iter().cloned().collect()) } } pub fn allows(&self, origin: &str) -> bool { self.allowed.contains(origin) } }

pub async fn security_headers(request: Request, next: Next) -> Response {
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    headers.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    headers.insert(header::REFERRER_POLICY, HeaderValue::from_static("strict-origin-when-cross-origin"));
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(header::STRICT_TRANSPORT_SECURITY, HeaderValue::from_static("max-age=63072000; includeSubDomains; preload"));
    headers.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; connect-src 'self' https: wss:; img-src 'self' https://i.ibb.co https://*.ibb.co; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'"));
    headers.insert("permissions-policy", HeaderValue::from_static("camera=(), microphone=(), geolocation=()"));
    headers.insert("cross-origin-opener-policy", HeaderValue::from_static("same-origin"));
    response
}

pub async fn require_origin(policy: OriginPolicy, request: Request, next: Next) -> Result<Response, StatusCode> {
    let method = request.method();
    if method != Method::GET && method != Method::HEAD && method != Method::OPTIONS {
        if let Some(origin) = request.headers().get(header::ORIGIN).and_then(|value| value.to_str().ok()) {
            if !policy.allows(origin) { return Err(StatusCode::FORBIDDEN); }
        }
    }
    Ok(next.run(request).await)
}
