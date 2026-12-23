mod arcade;
mod arcade_socket;
mod auth;
mod classroom;
mod client_ip;
mod config;
mod db;
mod devices;
mod error;
mod game;
mod keepalive;
mod locales;
mod middleware;
mod models;
mod routes;
mod seed;
mod socket;

use axum::{
    http::{header, HeaderValue, Method},
    middleware::from_fn,
    routing::get,
    Router,
};
use config::Config;
use game::RoomManager;
use arcade::ArcadeRoomManager;
use middleware::{OriginPolicy, RateLimiter};
use socketioxide::SocketIo;
use sqlx::PgPool;
use std::{net::SocketAddr, sync::Arc, time::Duration};
use tokio::net::TcpListener;
use tower_http::{compression::CompressionLayer, cors::{AllowHeaders, AllowMethods, AllowOrigin, CorsLayer}, limit::RequestBodyLimitLayer, timeout::TimeoutLayer, trace::TraceLayer};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub pool: PgPool,
    pub rooms: RoomManager,
    pub arcades: ArcadeRoomManager,
    pub limits: RateLimiter,
    pub origins: OriginPolicy,
    pub http: reqwest::Client,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let _ = dotenvy::from_path("server/.env")
        .or_else(|_| dotenvy::dotenv().map(|_| ()));
    tracing_subscriber::registry().with(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info,tower_http=info,sqlx=warn".into())).with(tracing_subscriber::fmt::layer().json()).init();
    if std::env::args().any(|arg| arg == "--seed") {
        let config = Config::from_env()?;
        let pool = db::connect(&config).await?;
        db::migrate(&pool).await?;
        seed::run(&pool).await?;
        tracing::info!("seed data applied");
        return Ok(());
    }
    let config = Arc::new(Config::from_env()?);
    let pool = db::connect(&config).await?;
    db::migrate(&pool).await?;
    if seed::ensure_seeded(&pool).await? {
        tracing::info!("default quiz library seeded");
    }
    let (socket_layer, io) = SocketIo::new_layer();
    let rooms = RoomManager::new(io.clone(), pool.clone());
    let arcades = ArcadeRoomManager::new(io.clone(), pool.clone());
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(22))
        .user_agent("QuizBlast-API/0.1")
        .build()?;
    let state = AppState { origins: OriginPolicy::new(&config.allowed_origins), config: config.clone(), pool, rooms: rooms.clone(), arcades: arcades.clone(), limits: RateLimiter::default(), http: http.clone() };
    keepalive::spawn(config.clone(), http.clone());
    socket::register(io.clone(), state.clone());
    arcade_socket::register(io, state.clone());
    let cors = build_cors_layer(&config.allowed_origins);
    let app = Router::new()
        .route("/", get(health))
        .route("/health", get(health))
        .route("/api/docs", get(routes::docs))
        .nest("/api/v1", routes::router())
        .layer(CompressionLayer::new())
        .layer(RequestBodyLimitLayer::new(10 * 1024 * 1024))
        .layer(TimeoutLayer::new(Duration::from_secs(35)))
        // Keep /socket.io outside CompressionLayer (which strips Content-Length and
        // can cause proxies to buffer polling packets) and TimeoutLayer (which could
        // abort long-polling requests; Engine.IO enforces its own heartbeat and
        // max_payload limits).
        .layer(socket_layer)
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .layer(from_fn(middleware::security_headers))
        .with_state(state);
    let address: SocketAddr = config.bind_addr;
    let listener = TcpListener::bind(address).await?;
    tracing::info!(%address, "QuizBlast API listening");
    tokio::spawn(async move { rooms.sweeper().await; });
    tokio::spawn(async move { arcades.sweeper().await; });
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).with_graceful_shutdown(shutdown_signal()).await?;
    Ok(())
}

fn build_cors_layer(allowed_origins: &[String]) -> CorsLayer {
    let origins: Vec<HeaderValue> = allowed_origins
        .iter()
        .map(|value| value.parse().expect("validated origin"))
        .collect();
    CorsLayer::new()
        .allow_origin(AllowOrigin::list(origins))
        .allow_credentials(true)
        .allow_methods(AllowMethods::list([
            Method::GET,
            Method::HEAD,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ]))
        .allow_headers(AllowHeaders::list([
            header::ACCEPT,
            header::ACCEPT_LANGUAGE,
            header::AUTHORIZATION,
            header::CACHE_CONTROL,
            header::CONTENT_LANGUAGE,
            header::CONTENT_TYPE,
            header::IF_NONE_MATCH,
            header::PRAGMA,
            header::HeaderName::from_static("x-device-key"),
            header::HeaderName::from_static("x-device-info"),
        ]))
        .expose_headers([header::ETAG])
}

async fn health() -> axum::response::Json<serde_json::Value> {
    axum::response::Json(serde_json::json!({ "status": "ok", "service": "quizblast-api", "time": chrono::Utc::now() }))
}
async fn shutdown_signal() {
    let ctrl_c = async { let _ = tokio::signal::ctrl_c().await; };
    #[cfg(unix)] let terminate = async { let _ = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("signal handler").recv().await; };
    #[cfg(not(unix))] let terminate = std::future::pending::<()>();
    tokio::select! { _ = ctrl_c => {}, _ = terminate => {} }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cors_layer_allows_credentials_without_wildcards() {
        let _ = Router::<()>::new()
            .route("/health", get(health))
            .layer(build_cors_layer(&[]))
            .into_make_service();
        let _ = Router::<()>::new()
            .route("/health", get(health))
            .layer(build_cors_layer(&["https://quizblast.example".to_owned()]))
            .into_make_service();
    }

    #[tokio::test]
    async fn socket_io_bypasses_compression_and_request_timeout() {
        let (socket_layer, io) = SocketIo::new_layer();
        io.ns("/", || {});
        let app = Router::<()>::new()
            .route("/health", get(health))
            .layer(CompressionLayer::new())
            .layer(RequestBodyLimitLayer::new(10 * 1024 * 1024))
            .layer(TimeoutLayer::new(Duration::from_millis(50)))
            .layer(socket_layer)
            .layer(build_cors_layer(&[]))
            .layer(TraceLayer::new_for_http())
            .layer(from_fn(middleware::security_headers));

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap(); });

        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let res = client
            .get(format!("http://{addr}/socket.io/?EIO=4&transport=polling"))
            .header("accept-encoding", "gzip, br, deflate")
            .send()
            .await
            .unwrap();
        assert_eq!(res.status(), 200);
        assert!(res.headers().get(header::CONTENT_ENCODING).is_none());
        assert!(res.headers().get(header::CONTENT_LENGTH).is_some());

        let body = res.text().await.unwrap();
        let open: serde_json::Value = serde_json::from_str(&body[1..]).unwrap();
        let sid = open["sid"].as_str().unwrap();
        let poll = client
            .get(format!("http://{addr}/socket.io/?EIO=4&transport=polling&sid={sid}"))
            .send();
        assert!(tokio::time::timeout(Duration::from_millis(120), poll).await.is_err());
        server.abort();
    }
}
