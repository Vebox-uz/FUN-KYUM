use std::{env, net::SocketAddr};
use thiserror::Error;

#[derive(Clone, Debug)]
pub struct Config {
    pub bind_addr: SocketAddr,
    pub database_url: String,
    pub allowed_origins: Vec<String>,
    pub jwt_secret: Vec<u8>,
    pub imgbb_api_key: Option<String>,
    pub trust_proxy_headers: bool,
    pub production: bool,
    /// Optional public base URL used by the self keep-alive ping, e.g.
    /// `https://johny7d-kyum.hf.space`. Defaults to `HF_SPACE` when present.
    pub self_url: Option<String>,
    pub hf_space: Option<String>,
    pub keepalive_enabled: bool,
    pub keepalive_seconds: Option<u64>,
}

#[derive(Debug, Error)]
pub enum ConfigError {
    #[error("missing required environment variable {0}")]
    Missing(&'static str),
    #[error("invalid environment variable {0}")]
    Invalid(&'static str),
    #[error("JWT_SECRET must contain at least 32 bytes")]
    WeakSecret,
}

impl Config {
    #[cfg(test)]
    pub fn test_default() -> Self {
        Self {
            bind_addr: "127.0.0.1:0".parse().expect("valid addr"),
            database_url: "postgres://localhost/quizblast".into(),
            allowed_origins: Vec::new(),
            jwt_secret: vec![b'x'; 32],
            imgbb_api_key: None,
            trust_proxy_headers: false,
            production: false,
            self_url: None,
            hf_space: None,
            keepalive_enabled: true,
            keepalive_seconds: None,
        }
    }

    pub fn from_env() -> Result<Self, ConfigError> {
        let database_url = env::var("DATABASE_URL").map_err(|_| ConfigError::Missing("DATABASE_URL"))?;
        if !database_url.starts_with("postgres://") && !database_url.starts_with("postgresql://") {
            return Err(ConfigError::Invalid("DATABASE_URL"));
        }
        let bind_addr = env::var("BIND_ADDR").unwrap_or_else(|_| "0.0.0.0:7860".into()).parse().map_err(|_| ConfigError::Invalid("BIND_ADDR"))?;
        let origins = env::var("ALLOWED_ORIGINS").unwrap_or_default();
        let mut allowed_origins = Vec::new();
        for origin in origins.split(',').map(str::trim).filter(|origin| !origin.is_empty()) {
            let parsed = url::Url::parse(origin).map_err(|_| ConfigError::Invalid("ALLOWED_ORIGINS"))?;
            let is_local_http = parsed.scheme() == "http" && matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "::1"));
            if origin == "*" || (parsed.scheme() != "https" && !is_local_http) || parsed.host_str().is_none() || parsed.path() != "/" || parsed.query().is_some() || parsed.fragment().is_some() || !parsed.username().is_empty() || parsed.password().is_some() {
                return Err(ConfigError::Invalid("ALLOWED_ORIGINS"));
            }
            allowed_origins.push(parsed.origin().ascii_serialization());
        }
        let jwt_secret = env::var("JWT_SECRET").map_err(|_| ConfigError::Missing("JWT_SECRET"))?.into_bytes();
        if jwt_secret.len() < 32 { return Err(ConfigError::WeakSecret); }
        let imgbb_api_key = env::var("IMGBB_API_KEY").ok().filter(|value| !value.trim().is_empty());
        let trust_proxy_headers = env::var("TRUST_PROXY_HEADERS").unwrap_or_else(|_| "false".into()).parse().map_err(|_| ConfigError::Invalid("TRUST_PROXY_HEADERS"))?;
        let production = env::var("NODE_ENV").map(|value| value == "production").unwrap_or(false);
        let self_url = env::var("PUBLIC_BASE_URL").ok().map(|value| value.trim().trim_end_matches('/').to_owned()).filter(|value| value.starts_with("https://"));
        let hf_space = env::var("HF_SPACE").ok().filter(|value| !value.trim().is_empty()).or_else(|| env::var("SPACE_ID").ok().filter(|value| !value.trim().is_empty()));
        let keepalive_enabled = env::var("KEEPALIVE_ENABLED").unwrap_or_else(|_| "true".into()).parse().map_err(|_| ConfigError::Invalid("KEEPALIVE_ENABLED"))?;
        let keepalive_seconds = match env::var("KEEPALIVE_SECONDS") {
            Ok(raw) if !raw.trim().is_empty() => Some(raw.parse().map_err(|_| ConfigError::Invalid("KEEPALIVE_SECONDS"))?),
            _ => None,
        };
        Ok(Self { bind_addr, database_url, allowed_origins, jwt_secret, imgbb_api_key, trust_proxy_headers, production, self_url, hf_space, keepalive_enabled, keepalive_seconds })
    }
}
