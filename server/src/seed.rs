use sqlx::PgPool;
use crate::models::QuizDraft;
use super::routes::quizzes;

pub async fn run(pool: &PgPool) -> anyhow::Result<()> {
    let categories = ["General Knowledge","Science","Nature & Animals","Geography","History","Technology & Coding","Math & Logic","Movies & Music","Sports","Food & Cooking","Language & Words","Riddles & Brain Teasers","Fun Facts","Space","Art & Culture","Internet & Memes"];
    for (position, name) in categories.iter().enumerate() {
        let slug = name.to_lowercase().replace('&', "and").replace(' ', "-");
        sqlx::query("INSERT INTO categories(slug,name,position) VALUES($1,$2,$3) ON CONFLICT(name) DO UPDATE SET position=EXCLUDED.position")
            .bind(slug).bind(name).bind(position as i16).execute(pool).await?;
    }
    // The versioned JSON corpus in scripts/seed is consumed by the production seed loader.
    quizzes::seed_from_json(pool).await?;
    Ok(())
}
