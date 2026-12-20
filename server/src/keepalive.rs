//! Keeps the Hugging Face Space awake.
//!
//! Free HF Spaces sleep after a short period without traffic. Rather than
//! relying on an external cron, the service pings its own public health
//! endpoint on a fixed interval so the Space stays warm as long as the
//! process is running.

use std::time::Duration;
use crate::config::Config;

/// Default ping interval for the self keep-alive loop (4 minutes).
pub const DEFAULT_INTERVAL_SECONDS: u64 = 240;

pub fn target_url(config: &Config) -> Option<String> {
    if let Some(url) = config.self_url.as_ref() {
        let trimmed = url.trim_end_matches('/');
        if !trimmed.is_empty() { return Some(format!("{trimmed}/health")); }
    }
    if let Some(space) = config.hf_space.as_ref() {
        let host = space.trim();
        if !host.is_empty() {
            let host = host.strip_prefix("https://").unwrap_or(host);
            let host = host.strip_prefix("http://").unwrap_or(host);
            let host = host.trim_end_matches('/');
            if !host.is_empty() { return Some(format!("https://{host}/health")); }
        }
    }
    None
}

pub fn interval(config: &Config) -> Duration {
    Duration::from_secs(config.keepalive_seconds.unwrap_or(DEFAULT_INTERVAL_SECONDS).clamp(30, 3600))
}

/// Spawns the keep-alive loop. Disabled with `KEEPALIVE_ENABLED=false`.
pub fn spawn(config: std::sync::Arc<Config>, http: reqwest::Client) {
    if !config.keepalive_enabled {
        tracing::info!("self keep-alive is disabled");
        return;
    }
    let Some(url) = target_url(&config) else {
        tracing::info!("self keep-alive has no public URL configured");
        return;
    };
    let wait = interval(&config);
    tokio::spawn(async move {
        // Give the listener a moment to come up before the first ping.
        tokio::time::sleep(Duration::from_secs(20)).await;
        loop {
            match http.get(&url).header("user-agent", "QuizBlast-KeepAlive/1.0").send().await {
                Ok(response) => tracing::debug!(%url, status = %response.status(), "keep-alive ping"),
                Err(error) => tracing::warn!(%url, %error, "keep-alive ping failed"),
            }
            tokio::time::sleep(wait).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn target_url_prefers_explicit_self_url_then_space_host() {
        let mut config = Config::test_default();
        assert!(target_url(&config).is_none());
        config.hf_space = Some("johny7d-kyum.hf.space".into());
        assert_eq!(target_url(&config).as_deref(), Some("https://johny7d-kyum.hf.space/health"));
        config.self_url = Some("https://api.example.com/".into());
        assert_eq!(target_url(&config).as_deref(), Some("https://api.example.com/health"));
    }
    #[test]
    fn interval_is_clamped() {
        let mut config = Config::test_default();
        assert_eq!(interval(&config), Duration::from_secs(DEFAULT_INTERVAL_SECONDS));
        config.keepalive_seconds = Some(5);
        assert_eq!(interval(&config), Duration::from_secs(30));
        config.keepalive_seconds = Some(99_999);
        assert_eq!(interval(&config), Duration::from_secs(3600));
    }
}
