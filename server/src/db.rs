use sqlx::{postgres::PgPoolOptions, PgPool};
use std::time::Duration;
use crate::config::Config;

pub async fn connect(config: &Config) -> Result<PgPool, sqlx::Error> {
    PgPoolOptions::new().max_connections(8).min_connections(1).acquire_timeout(Duration::from_secs(10))
        .connect(&config.database_url).await
}

pub async fn migrate(pool: &PgPool) -> Result<(), sqlx::migrate::MigrateError> {
    sqlx::migrate!("./migrations").run(pool).await
}
