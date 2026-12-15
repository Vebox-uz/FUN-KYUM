mod auth;
mod client_ip;
mod config;
mod db;
mod error;
mod game;
mod middleware;
mod models;
mod routes;
mod seed;
mod socket;

use axum::{middleware::from_fn, routing::get, Router};
use config::Config;
use game::RoomManager;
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
    pub limits: RateLimiter,
    pub origins: OriginPolicy,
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
    let (socket_layer, io) = SocketIo::new_layer();
    let rooms = RoomManager::new(io.clone(), pool.clone());
    let state = AppState { origins: OriginPolicy::new(&config.allowed_origins), config: config.clone(), pool, rooms: rooms.clone(), limits: RateLimiter::default() };
    socket::register(io, state.clone());
    let origins = if config.allowed_origins.is_empty() { vec![] } else { config.allowed_origins.iter().map(|value| value.parse().expect("validated origin")).collect() };
    let cors = CorsLayer::new().allow_origin(AllowOrigin::list(origins)).allow_credentials(true).allow_methods(AllowMethods::any()).allow_headers(AllowHeaders::any()).expose_headers([axum::http::header::ETAG]);
    let app = Router::new()
        .route("/", get(health))
        .route("/health", get(health))
        .route("/api/docs", get(routes::docs))
        .nest("/api/v1", routes::router())
        .layer(socket_layer)
        .layer(CompressionLayer::new())
        .layer(RequestBodyLimitLayer::new(4 * 1024 * 1024))
        .layer(TimeoutLayer::new(Duration::from_secs(25)))
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .layer(from_fn(middleware::security_headers))
        .with_state(state);
    let address: SocketAddr = config.bind_addr;
    let listener = TcpListener::bind(address).await?;
    tracing::info!(%address, "QuizBlast API listening");
    tokio::spawn(async move { rooms.sweeper().await; });
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).with_graceful_shutdown(shutdown_signal()).await?;
    Ok(())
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
