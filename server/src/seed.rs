use sqlx::{Executor, PgPool, Postgres, QueryBuilder, Transaction};
use super::routes::quizzes;

const SEED_LOCK_KEY: i64 = 7_419_582_301;
const CATEGORIES: [&str; 16] = [
    "General Knowledge",
    "Science",
    "Nature & Animals",
    "Geography",
    "History",
    "Technology & Coding",
    "Math & Logic",
    "Movies & Music",
    "Sports",
    "Food & Cooking",
    "Language & Words",
    "Riddles & Brain Teasers",
    "Fun Facts",
    "Space",
    "Art & Culture",
    "Internet & Memes",
];

pub async fn run(pool: &PgPool) -> anyhow::Result<()> {
    let mut tx = pool.begin().await?;
    acquire_lock(&mut tx).await?;
    upsert_categories(&mut tx).await?;
    // The versioned JSON corpus in scripts/seed is consumed by the production seed loader.
    quizzes::seed_from_json_tx(&mut tx, true).await?;
    tx.commit().await?;
    Ok(())
}

pub async fn ensure_seeded(pool: &PgPool) -> anyhow::Result<bool> {
    if catalog_is_ready(pool).await? {
        return Ok(false);
    }
    let mut tx = pool.begin().await?;
    acquire_lock(&mut tx).await?;
    if catalog_is_ready(&mut *tx).await? {
        tx.commit().await?;
        return Ok(false);
    }
    upsert_categories(&mut tx).await?;
    quizzes::seed_from_json_tx(&mut tx, false).await?;
    tx.commit().await?;
    Ok(true)
}

async fn acquire_lock(tx: &mut Transaction<'_, Postgres>) -> anyhow::Result<()> {
    sqlx::query("SELECT pg_advisory_xact_lock($1)")
        .bind(SEED_LOCK_KEY)
        .execute(&mut **tx)
        .await?;
    Ok(())
}

async fn catalog_is_ready<'e, E>(executor: E) -> anyhow::Result<bool>
where
    E: Executor<'e, Database = Postgres>,
{
    let (category_count, quiz_count): (i64, i64) = sqlx::query_as(
        "SELECT (SELECT count(*) FROM categories), (SELECT count(*) FROM quizzes q WHERE q.is_official = true AND q.is_demo = false AND q.deleted_at IS NULL AND NOT q.is_moderated AND q.visibility = 'public' AND (SELECT count(*) FROM questions x WHERE x.quiz_id = q.id) = $1)",
    )
    .bind(quizzes::SEED_QUESTIONS_PER_QUIZ as i64)
    .fetch_one(executor)
    .await?;
    Ok(category_count >= CATEGORIES.len() as i64 && quiz_count >= quizzes::SEED_QUIZ_COUNT as i64)
}

async fn upsert_categories(tx: &mut Transaction<'_, Postgres>) -> anyhow::Result<()> {
    let mut builder: QueryBuilder<Postgres> =
        QueryBuilder::new("INSERT INTO categories(slug,name,position) ");
    builder.push_values(CATEGORIES.iter().enumerate(), |mut b, (position, name)| {
        let slug = name.to_lowercase().replace('&', "and").replace(' ', "-");
        b.push_bind(slug).push_bind(*name).push_bind(position as i16);
    });
    builder.push(" ON CONFLICT(name) DO UPDATE SET position=EXCLUDED.position");
    builder.build().execute(&mut **tx).await?;
    Ok(())
}
