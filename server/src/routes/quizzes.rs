use axum::{extract::{ConnectInfo, Path, Query, State}, http::{header, HeaderMap, HeaderValue, StatusCode}, response::{IntoResponse, Response}, Json};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use sqlx::{PgPool, Row};
use std::net::SocketAddr;
use uuid::Uuid;
use validator::Validate;
use crate::{auth::AuthUser, error::{AppError, AppResult}, models::{clean_opt_url, is_safe_image_url, Difficulty, Points, QuestionDraft, Quiz, QuizDraft, QuizOwner, QuizQuestion, Visibility}, AppState};

#[derive(Debug, Deserialize)]#[serde(rename_all="camelCase")]pub struct ListQuery { search: Option<String>, category: Option<String>, difficulty: Option<String>, language: Option<String>, sort: Option<String>, cursor: Option<String>, limit: Option<i64> }
#[derive(Debug, Serialize)]#[serde(rename_all="camelCase")]pub struct QuizList { items: Vec<Quiz>, next_cursor: Option<String> }
#[derive(Debug, Serialize)]pub struct Categories { items: Vec<String> }
#[derive(Debug)]struct Cursor { time: DateTime<Utc>, id: Uuid, like_count: i64, play_count: i64 }

pub async fn categories(State(state): State<AppState>) -> AppResult<Json<Categories>> {
    let items = sqlx::query_scalar::<_, String>("SELECT name FROM categories ORDER BY position,name").fetch_all(&state.pool).await?;
    Ok(Json(Categories { items }))
}

pub async fn list(State(state): State<AppState>, Query(query): Query<ListQuery>, headers: HeaderMap) -> AppResult<Response> {
    let limit = query.limit.unwrap_or(12).clamp(1, 50);
    let cursor = query.cursor.as_deref().map(decode_cursor).transpose()?;
    let search = query.search.as_deref().map(str::trim).filter(|value| !value.is_empty());
    if search.is_some_and(|value| value.chars().count() > 100) {
        return Err(AppError::Validation("Search text is too long.".into()));
    }
    let category = query.category.as_deref().map(str::trim).filter(|value| !value.is_empty());
    if category.is_some_and(|value| value.chars().count() > 60) {
        return Err(AppError::Validation("Category filter is too long.".into()));
    }
    let difficulty = query.difficulty.as_deref().filter(|value| matches!(*value, "easy" | "medium" | "hard" | "expert"));
    let language = query.language.as_deref().map(str::trim).filter(|value| !value.is_empty()).filter(|value| is_valid_language(value));
    let order = match query.sort.as_deref().unwrap_or("new") {
        "popular" | "liked" => "popular",
        _ => "new",
    };
    let user_id = crate::auth::user_id_from_header(&state, &headers).await;
    let rows = sqlx::query(
        "SELECT q.id,q.title,q.description,c.name AS category,q.difficulty,q.visibility,q.like_count,q.play_count,q.updated_at,q.created_at AS created_cursor,q.background,q.language,q.cover_image_url,q.cover_thumb_url,q.is_official,q.is_demo,coalesce(u.id::text,'quizblast-team') AS owner_id,coalesce(u.display_name,'QuizBlast Team') AS owner_name,coalesce(u.verified,q.is_official) AS owner_verified,u.avatar_url AS owner_avatar_url,(SELECT count(*) FROM questions x WHERE x.quiz_id=q.id) AS question_count,($4::uuid IS NOT NULL AND EXISTS(SELECT 1 FROM quiz_likes l WHERE l.quiz_id=q.id AND l.user_id=$4)) AS liked FROM quizzes q JOIN categories c ON c.id=q.category_id LEFT JOIN users u ON u.id=q.owner_id WHERE q.visibility='public' AND q.deleted_at IS NULL AND NOT q.is_moderated AND ($1::text IS NULL OR q.search_document @@ websearch_to_tsquery('english',$1) OR q.title ILIKE '%' || $1 || '%') AND ($2::text IS NULL OR c.name=$2) AND ($3::text IS NULL OR q.difficulty=$3) AND ($11::text IS NULL OR q.language=$11) AND ($6::uuid IS NULL OR (($5::text='popular' AND (q.like_count,q.play_count,q.id)<($8::bigint,$9::bigint,$6::uuid)) OR ($5::text='new' AND (q.created_at,q.id)<($7::timestamptz,$6::uuid)))) ORDER BY CASE WHEN $5='popular' THEN q.like_count END DESC NULLS LAST,CASE WHEN $5='popular' THEN q.play_count END DESC NULLS LAST,CASE WHEN $5='new' THEN q.created_at END DESC NULLS LAST,q.id DESC LIMIT $10"
    )
        .bind(search)
        .bind(category)
        .bind(difficulty)
        .bind(user_id)
        .bind(order)
        .bind(cursor.as_ref().map(|value| value.id))
        .bind(cursor.as_ref().map(|value| value.time))
        .bind(cursor.as_ref().map(|value| value.like_count))
        .bind(cursor.as_ref().map(|value| value.play_count))
        .bind(limit + 1)
        .bind(language)
        .fetch_all(&state.pool)
        .await?;
    let mut entries = Vec::with_capacity(rows.len());
    for row in rows {
        let page_cursor = Cursor {
            time: row.try_get("created_cursor")?,
            id: row.try_get("id")?,
            like_count: row.try_get("like_count")?,
            play_count: row.try_get("play_count")?,
        };
        entries.push((row_to_quiz(row)?, page_cursor));
    }
    let has_more = entries.len() as i64 > limit;
    if has_more { entries.truncate(limit as usize); }
    let next_cursor = if has_more { entries.last().map(|(_, cursor)| encode_cursor(cursor)) } else { None };
    let items = entries.into_iter().map(|(quiz, _)| quiz).collect::<Vec<_>>();
    let mut out_headers = HeaderMap::new();
    let cache = if user_id.is_some() { "private, no-store" } else { "public, max-age=30, stale-while-revalidate=60" };
    out_headers.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache));
    out_headers.insert(header::VARY, HeaderValue::from_static("Authorization"));
    let payload = QuizList { items, next_cursor };
    let body = serde_json::to_vec(&payload).map_err(|_| AppError::Unavailable)?;
    let etag_value = format!("\"{}\"", hex::encode(Sha256::digest(body)));
    if let Ok(etag) = HeaderValue::from_str(&etag_value) { out_headers.insert(header::ETAG, etag); }
    let matches_etag = headers.get(header::IF_NONE_MATCH).and_then(|value| value.to_str().ok()).is_some_and(|value| value.split(',').any(|tag| {
        let tag = tag.trim();
        tag == "*" || tag.strip_prefix("W/").unwrap_or(tag) == etag_value.as_str()
    }));
    if user_id.is_none() && matches_etag {
        let mut response = StatusCode::NOT_MODIFIED.into_response();
        *response.headers_mut() = out_headers;
        return Ok(response);
    }
    Ok((out_headers, Json(payload)).into_response())
}

pub async fn detail(State(state): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap) -> AppResult<Json<Quiz>> {
    let user_id = crate::auth::user_id_from_header(&state, &headers).await;
    let row = sqlx::query("SELECT q.id,q.title,q.description,c.name AS category,q.difficulty,q.visibility,q.like_count,q.play_count,q.updated_at,q.background,q.language,q.cover_image_url,q.cover_thumb_url,q.is_official,q.is_demo,coalesce(u.id::text,'quizblast-team') AS owner_id,coalesce(u.display_name,'QuizBlast Team') AS owner_name,coalesce(u.verified,q.is_official) AS owner_verified,u.avatar_url AS owner_avatar_url,(SELECT count(*) FROM questions x WHERE x.quiz_id=q.id) AS question_count, ($2::uuid IS NOT NULL AND EXISTS(SELECT 1 FROM quiz_likes l WHERE l.quiz_id=q.id AND l.user_id=$2)) AS liked FROM quizzes q JOIN categories c ON c.id=q.category_id LEFT JOIN users u ON u.id=q.owner_id WHERE q.id=$1 AND q.deleted_at IS NULL AND NOT q.is_moderated AND (q.visibility IN ('public','unlisted') OR q.owner_id=$2)")
        .bind(id).bind(user_id).fetch_optional(&state.pool).await?.ok_or(AppError::NotFound)?;
    let mut quiz = row_to_quiz(row)?;
    let rows = sqlx::query("SELECT id,type,prompt,options,answer,accepted_answers,tolerance,timer_seconds,points,explanation,image_url,image_thumb_url FROM questions WHERE quiz_id=$1 ORDER BY position").bind(id).fetch_all(&state.pool).await?;
    quiz.questions = rows.into_iter().map(question_row).collect::<Result<Vec<_>, _>>()?;
    Ok(Json(quiz))
}

pub async fn create(State(state): State<AppState>, user: AuthUser, Json(draft): Json<QuizDraft>) -> AppResult<(StatusCode, Json<Quiz>)> {
    validate_draft(&draft)?;
    let mut tx = state.pool.begin().await?;
    let category_id = category_id(&mut tx, &draft.category).await?;
    let id = Uuid::new_v4();
    let cover_image_url = clean_opt_url(&draft.cover_image_url);
    let cover_thumb_url = cover_image_url.as_ref().and_then(|_| clean_opt_url(&draft.cover_thumb_url));
    sqlx::query("INSERT INTO quizzes(id,owner_id,title,description,category_id,difficulty,visibility,background,language,cover_image_url,cover_thumb_url) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)")
        .bind(id).bind(user.id).bind(draft.title.trim()).bind(draft.description.trim()).bind(category_id).bind(draft.difficulty.as_str()).bind(draft.visibility.as_str()).bind(&draft.background).bind(&draft.language).bind(&cover_image_url).bind(&cover_thumb_url).execute(&mut *tx).await?;
    insert_questions(&mut tx, id, &draft.questions).await?;
    tx.commit().await?;
    let quiz = load_full(&state.pool, id, Some(user.id)).await?;
    Ok((StatusCode::CREATED, Json(quiz)))
}

pub async fn update(State(state): State<AppState>, user: AuthUser, Path(id): Path<Uuid>, Json(draft): Json<QuizDraft>) -> AppResult<Json<Quiz>> {
    validate_draft(&draft)?;
    let mut tx = state.pool.begin().await?;
    let category_id = category_id(&mut tx, &draft.category).await?;
    let cover_image_url = clean_opt_url(&draft.cover_image_url);
    let cover_thumb_url = cover_image_url.as_ref().and_then(|_| clean_opt_url(&draft.cover_thumb_url));
    let result = sqlx::query("UPDATE quizzes SET title=$3,description=$4,category_id=$5,difficulty=$6,visibility=$7,background=$8,language=$9,cover_image_url=$10,cover_thumb_url=$11,updated_at=now() WHERE id=$1 AND owner_id=$2 AND deleted_at IS NULL")
        .bind(id).bind(user.id).bind(draft.title.trim()).bind(draft.description.trim()).bind(category_id).bind(draft.difficulty.as_str()).bind(draft.visibility.as_str()).bind(&draft.background).bind(&draft.language).bind(&cover_image_url).bind(&cover_thumb_url).execute(&mut *tx).await?;
    if result.rows_affected() == 0 { return Err(AppError::NotFound); }
    sqlx::query("DELETE FROM questions WHERE quiz_id=$1").bind(id).execute(&mut *tx).await?;
    insert_questions(&mut tx, id, &draft.questions).await?;
    tx.commit().await?;
    Ok(Json(load_full(&state.pool, id, Some(user.id)).await?))
}

pub async fn delete(State(state): State<AppState>, user: AuthUser, Path(id): Path<Uuid>) -> AppResult<StatusCode> {
    let result = sqlx::query("UPDATE quizzes SET deleted_at=now() WHERE id=$1 AND owner_id=$2 AND deleted_at IS NULL").bind(id).bind(user.id).execute(&state.pool).await?;
    if result.rows_affected() == 0 { return Err(AppError::NotFound); }
    Ok(StatusCode::NO_CONTENT)
}

pub async fn duplicate(State(state): State<AppState>, user: AuthUser, Path(id): Path<Uuid>) -> AppResult<(StatusCode, Json<Quiz>)> {
    let source = load_full(&state.pool, id, Some(user.id)).await?;
    let draft = QuizDraft { title: format!("{} (copy)", source.title).chars().take(90).collect(), description: source.description, category: source.category, difficulty: match source.difficulty.as_str() { "medium"=>Difficulty::Medium,"hard"=>Difficulty::Hard,"expert"=>Difficulty::Expert,_=>Difficulty::Easy }, visibility: Visibility::Private, background: source.background, language: source.language, cover_image_url: source.cover_image_url, cover_thumb_url: source.cover_thumb_url, questions: source.questions.into_iter().map(|question| QuestionDraft { id: None, kind: parse_type(&question.kind), prompt: question.prompt, options: question.options, answer: question.answer, accepted_answers: question.accepted_answers, tolerance: question.tolerance, timer_seconds: question.timer_seconds, points: parse_points(&question.points), explanation: question.explanation, image_url: question.image_url, image_thumb_url: question.image_thumb_url }).collect() };
    validate_draft(&draft)?;
    let mut tx = state.pool.begin().await?; let category = category_id(&mut tx, &draft.category).await?; let new_id = Uuid::new_v4();
    let cover_image_url = clean_opt_url(&draft.cover_image_url);
    let cover_thumb_url = cover_image_url.as_ref().and_then(|_| clean_opt_url(&draft.cover_thumb_url));
    sqlx::query("INSERT INTO quizzes(id,owner_id,title,description,category_id,difficulty,visibility,background,language,cover_image_url,cover_thumb_url) VALUES($1,$2,$3,$4,$5,$6,'private',$7,$8,$9,$10)").bind(new_id).bind(user.id).bind(draft.title).bind(draft.description).bind(category).bind(draft.difficulty.as_str()).bind(&draft.background).bind(&draft.language).bind(&cover_image_url).bind(&cover_thumb_url).execute(&mut *tx).await?;
    insert_questions(&mut tx, new_id, &draft.questions).await?; tx.commit().await?;
    Ok((StatusCode::CREATED, Json(load_full(&state.pool, new_id, Some(user.id)).await?)))
}

pub async fn like(State(state): State<AppState>, user: AuthUser, Path(id): Path<Uuid>) -> AppResult<Json<Value>> { change_like(&state.pool,user.id,id,true).await }
pub async fn unlike(State(state): State<AppState>, user: AuthUser, Path(id): Path<Uuid>) -> AppResult<Json<Value>> { change_like(&state.pool,user.id,id,false).await }

pub async fn record_play(State(state): State<AppState>, ConnectInfo(peer): ConnectInfo<SocketAddr>, headers: HeaderMap, Path(id): Path<Uuid>) -> AppResult<Json<Value>> {
    let visible: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM quizzes WHERE id=$1 AND visibility IN ('public','unlisted') AND deleted_at IS NULL AND NOT is_moderated)")
        .bind(id).fetch_one(&state.pool).await?;
    if !visible { return Err(AppError::NotFound); }
    let address = crate::client_ip::request_address(&headers, Some(peer.ip()), state.config.trust_proxy_headers);
    let client_hash = crate::client_ip::hash_address(address, &state.config.jwt_secret);
    state.limits.check(&format!("quiz-play:{id}:{client_hash}"), 30, std::time::Duration::from_secs(3600)).await?;
    let play_count: i64 = sqlx::query_scalar("UPDATE quizzes SET play_count=play_count+1 WHERE id=$1 AND visibility IN ('public','unlisted') AND deleted_at IS NULL AND NOT is_moderated RETURNING play_count")
        .bind(id).fetch_optional(&state.pool).await?.ok_or(AppError::NotFound)?;
    Ok(Json(serde_json::json!({"playCount": play_count})))
}

async fn change_like(pool: &PgPool, user_id: Uuid, quiz_id: Uuid, liked: bool) -> AppResult<Json<Value>> {
    let mut tx = pool.begin().await?;
    let visible = sqlx::query("SELECT id FROM quizzes WHERE id=$1 AND visibility='public' AND deleted_at IS NULL").bind(quiz_id).fetch_optional(&mut *tx).await?;
    if visible.is_none() { return Err(AppError::NotFound); }
    if liked {
        let added = sqlx::query("INSERT INTO quiz_likes(user_id,quiz_id) VALUES($1,$2) ON CONFLICT DO NOTHING").bind(user_id).bind(quiz_id).execute(&mut *tx).await?;
        if added.rows_affected() > 0 { sqlx::query("UPDATE quizzes SET like_count=like_count+1 WHERE id=$1").bind(quiz_id).execute(&mut *tx).await?; }
    } else {
        let removed = sqlx::query("DELETE FROM quiz_likes WHERE user_id=$1 AND quiz_id=$2").bind(user_id).bind(quiz_id).execute(&mut *tx).await?;
        if removed.rows_affected() > 0 { sqlx::query("UPDATE quizzes SET like_count=GREATEST(0,like_count-1) WHERE id=$1").bind(quiz_id).execute(&mut *tx).await?; }
    }
    let count: i64 = sqlx::query_scalar("SELECT like_count FROM quizzes WHERE id=$1").bind(quiz_id).fetch_one(&mut *tx).await?;
    tx.commit().await?;
    Ok(Json(serde_json::json!({"liked":liked,"likeCount":count})))
}

pub async fn mine(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<QuizList>> { list_for_user(&state.pool,user.id,false).await }
pub async fn liked(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<QuizList>> { list_for_user(&state.pool,user.id,true).await }
async fn list_for_user(pool: &PgPool, user_id: Uuid, only_liked: bool) -> AppResult<Json<QuizList>> {
    let rows = sqlx::query("SELECT q.id,q.title,q.description,c.name AS category,q.difficulty,q.visibility,q.like_count,q.play_count,q.updated_at,q.background,q.language,q.cover_image_url,q.cover_thumb_url,q.is_official,q.is_demo,coalesce(u.id::text,'quizblast-team') AS owner_id,coalesce(u.display_name,'QuizBlast Team') AS owner_name,coalesce(u.verified,q.is_official) AS owner_verified,u.avatar_url AS owner_avatar_url,(SELECT count(*) FROM questions x WHERE x.quiz_id=q.id) AS question_count, ($2::boolean AND EXISTS(SELECT 1 FROM quiz_likes l WHERE l.quiz_id=q.id AND l.user_id=$1)) AS liked FROM quizzes q JOIN categories c ON c.id=q.category_id LEFT JOIN users u ON u.id=q.owner_id WHERE (($2=false AND q.owner_id=$1) OR ($2=true AND EXISTS(SELECT 1 FROM quiz_likes l WHERE l.quiz_id=q.id AND l.user_id=$1))) AND q.deleted_at IS NULL ORDER BY q.updated_at DESC LIMIT 100")
        .bind(user_id).bind(only_liked).fetch_all(pool).await?;
    let items = rows.into_iter().map(row_to_quiz).collect::<Result<Vec<_>, _>>()?;
    Ok(Json(QuizList { items, next_cursor: None }))
}

pub const SEED_QUIZ_COUNT: usize = 60;
pub const SEED_QUESTIONS_PER_QUIZ: usize = 15;

fn load_and_validate_seed_corpus() -> anyhow::Result<Vec<SeedQuiz>> {
    let corpus: Vec<SeedQuiz> = serde_json::from_str(include_str!("../../../scripts/seed/quizzes.json"))?;
    if corpus.len() != SEED_QUIZ_COUNT {
        anyhow::bail!("the bundled library must contain exactly {SEED_QUIZ_COUNT} quizzes");
    }
    let mut titles = std::collections::HashSet::new();
    for seed in &corpus {
        if seed.questions.len() != SEED_QUESTIONS_PER_QUIZ {
            anyhow::bail!("quiz {:?} must contain exactly {SEED_QUESTIONS_PER_QUIZ} questions", seed.title);
        }
        if !titles.insert(seed.title.to_lowercase()) {
            anyhow::bail!("duplicate quiz title in seed library: {:?}", seed.title);
        }
        let difficulty = match seed.difficulty.as_str() {
            "easy" => Difficulty::Easy,
            "medium" => Difficulty::Medium,
            "hard" => Difficulty::Hard,
            "expert" => Difficulty::Expert,
            _ => anyhow::bail!("invalid difficulty for {:?}", seed.title),
        };
        let draft = QuizDraft {
            title: seed.title.clone(),
            description: seed.description.clone(),
            category: seed.category.clone(),
            difficulty,
            visibility: Visibility::Public,
            background: seed.background.clone(),
            language: seed.language.clone().unwrap_or_else(|| "en".to_owned()),
            cover_image_url: None,
            cover_thumb_url: None,
            questions: seed.questions.clone(),
        };
        validate_draft(&draft).map_err(|error| anyhow::anyhow!(error.to_string()))?;
    }
    Ok(corpus)
}

pub async fn seed_from_json_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    force_refresh: bool,
) -> anyhow::Result<()> {
    let corpus = load_and_validate_seed_corpus()?;
    let owner_id = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO users(email,display_name,password_hash,verified) VALUES('team@quizblast.example','QuizBlast Team','!',true) ON CONFLICT(email) DO UPDATE SET display_name=EXCLUDED.display_name,verified=true RETURNING id",
    )
    .fetch_one(&mut **tx)
    .await?;
    let category_rows: Vec<(String, Uuid)> =
        sqlx::query_as("SELECT lower(name), id FROM categories")
            .fetch_all(&mut **tx)
            .await?;
    let categories: std::collections::HashMap<String, Uuid> = category_rows.into_iter().collect();
    let existing_rows: Vec<(Uuid, Option<Uuid>, String, String, bool, bool, bool, bool, i64)> =
        sqlx::query_as(
            "SELECT q.id, q.owner_id, q.title, q.visibility, q.is_official, q.is_demo, q.is_moderated, q.deleted_at IS NOT NULL, (SELECT count(*) FROM questions x WHERE x.quiz_id = q.id) FROM quizzes q WHERE q.owner_id = $1 OR (q.owner_id IS NULL AND q.is_official = true) ORDER BY q.created_at ASC, q.id ASC",
        )
        .bind(owner_id)
        .fetch_all(&mut **tx)
        .await?;
    let mut existing_by_title: std::collections::HashMap<String, (Uuid, bool)> =
        std::collections::HashMap::with_capacity(existing_rows.len());
    for (id, row_owner, title, visibility, is_official, is_demo, is_moderated, deleted, question_count) in existing_rows {
        let is_complete = row_owner == Some(owner_id)
            && visibility == "public"
            && is_official
            && !is_demo
            && !is_moderated
            && !deleted
            && question_count == SEED_QUESTIONS_PER_QUIZ as i64;
        existing_by_title.entry(title).or_insert((id, is_complete));
    }
    let mut replace_ids: Vec<Uuid> = Vec::new();
    let mut pending_questions: Vec<(Uuid, i16, QuestionDraft)> = Vec::new();
    for (index, seed) in corpus.into_iter().enumerate() {
        let category = *categories
            .get(&seed.category.to_lowercase())
            .ok_or_else(|| anyhow::anyhow!("missing seeded category: {:?}", seed.category))?;
        let id = if let Some((existing_id, is_complete)) = existing_by_title.get(&seed.title).copied() {
            if !force_refresh && is_complete {
                continue;
            }
            sqlx::query(
                "UPDATE quizzes SET owner_id=$2,description=$3,category_id=$4,difficulty=$5,visibility='public',is_official=true,is_demo=false,is_moderated=false,deleted_at=NULL,background=$6,language=$7 WHERE id=$1",
            )
            .bind(existing_id)
            .bind(owner_id)
            .bind(&seed.description)
            .bind(category)
            .bind(&seed.difficulty)
            .bind(&seed.background)
            .bind(seed.language.as_deref().unwrap_or("en"))
            .execute(&mut **tx)
            .await?;
            replace_ids.push(existing_id);
            existing_id
        } else {
            let new_id = Uuid::new_v4();
            sqlx::query(
                "INSERT INTO quizzes(id,owner_id,title,description,category_id,difficulty,visibility,is_official,is_demo,background,language,created_at) VALUES($1,$2,$3,$4,$5,$6,'public',true,false,$7,$9,now() - ($8::double precision * interval '1 second'))",
            )
            .bind(new_id)
            .bind(owner_id)
            .bind(&seed.title)
            .bind(&seed.description)
            .bind(category)
            .bind(&seed.difficulty)
            .bind(&seed.background)
            .bind((index + 1) as f64)
            .bind(seed.language.as_deref().unwrap_or("en"))
            .execute(&mut **tx)
            .await?;
            new_id
        };
        for (position, question) in seed.questions.into_iter().enumerate() {
            pending_questions.push((id, position as i16, question));
        }
    }
    if !replace_ids.is_empty() {
        sqlx::query("DELETE FROM questions WHERE quiz_id = ANY($1)")
            .bind(&replace_ids)
            .execute(&mut **tx)
            .await?;
    }
    for chunk in pending_questions.chunks(100) {
        let mut builder: sqlx::QueryBuilder<sqlx::Postgres> = sqlx::QueryBuilder::new(
            "INSERT INTO questions(quiz_id,position,type,prompt,options,answer,accepted_answers,tolerance,timer_seconds,points,explanation,image_url) ",
        );
        builder.push_values(chunk, |mut b, (quiz_id, position, question)| {
            b.push_bind(*quiz_id)
                .push_bind(*position)
                .push_bind(question.kind.as_str())
                .push_bind(question.prompt.trim().to_owned())
                .push_bind(serde_json::to_value(&question.options).unwrap_or(Value::Array(vec![])))
                .push_bind(question.answer.clone())
                .push_bind(serde_json::to_value(&question.accepted_answers).unwrap_or(Value::Array(vec![])))
                .push_bind(question.tolerance)
                .push_bind(question.timer_seconds)
                .push_bind(question.points.as_str())
                .push_bind(question.explanation.trim().to_owned())
                .push_bind(question.image_url.clone());
        });
        builder.build().execute(&mut **tx).await?;
    }
    Ok(())
}
#[derive(Deserialize)]#[serde(rename_all="camelCase")]struct SeedQuiz { title:String,description:String,category:String,difficulty:String,background:String,#[serde(default)]language:Option<String>,questions:Vec<QuestionDraft> }

fn validate_draft(draft: &QuizDraft) -> AppResult<()> {
    draft.validate().map_err(|_| AppError::Validation("Quiz title, description, or question count is outside allowed limits.".into()))?;
    if draft.description.chars().count()>280 || draft.questions.len()>50 { return Err(AppError::Validation("Quiz content is outside allowed limits.".into())); }
    if !is_valid_background(&draft.background) { return Err(AppError::Validation("Choose one of the available room themes.".into())); }
    if !is_valid_language(&draft.language) { return Err(AppError::Validation("Choose a supported quiz language.".into())); }
    if clean_opt_url(&draft.cover_image_url).as_deref().is_some_and(|url| !is_safe_image_url(url)) { return Err(AppError::Validation("Quiz cover images must use a valid public HTTPS image URL.".into())); }
    if clean_opt_url(&draft.cover_thumb_url).as_deref().is_some_and(|url| !is_safe_image_url(url)) { return Err(AppError::Validation("Quiz cover thumbnails must use a valid public HTTPS image URL.".into())); }
    for question in &draft.questions {
        question.validate().map_err(|_| AppError::Validation("A question has invalid text or options.".into()))?;
        if !(5..=120).contains(&question.timer_seconds) || question.explanation.chars().count()>500 || question.options.len()>4 || question.tolerance<0.0 || !question.tolerance.is_finite() { return Err(AppError::Validation("Question settings are outside allowed limits.".into())); }
        if matches!(question.kind, crate::models::QuestionType::MultipleChoice | crate::models::QuestionType::MultiSelect | crate::models::QuestionType::Image | crate::models::QuestionType::TrueFalse) && question.options.len()<2 { return Err(AppError::Validation("Choice questions need at least two options.".into())); }
        if question.kind == crate::models::QuestionType::TrueFalse && question.options.len()!=2 { return Err(AppError::Validation("True or false questions need exactly two choices.".into())); }
        let image_url = clean_opt_url(&question.image_url);
        let image_thumb_url = clean_opt_url(&question.image_thumb_url);
        if question.kind == crate::models::QuestionType::Image && image_url.as_deref().is_none_or(|url| !is_safe_image_url(url)) { return Err(AppError::Validation("Image questions need an uploaded image or a valid public HTTPS image URL.".into())); }
        if image_url.as_deref().is_some_and(|url| !is_safe_image_url(url)) { return Err(AppError::Validation("Question images must use a valid public HTTPS image URL.".into())); }
        if image_thumb_url.as_deref().is_some_and(|url| !is_safe_image_url(url)) { return Err(AppError::Validation("Question image thumbnails must use a valid public HTTPS image URL.".into())); }
        let option_ids: std::collections::HashSet<&str> = question.options.iter().map(|option| option.id.as_str()).collect();
        if question.options.iter().any(|option| option.id.len()>12 || option.text.trim().is_empty() || option.text.chars().count()>100) { return Err(AppError::Validation("Answer options must be 1–100 characters.".into())); }
        match question.kind {
            crate::models::QuestionType::MultipleChoice | crate::models::QuestionType::Image | crate::models::QuestionType::TrueFalse => if question.answer.as_str().is_none_or(|answer| !option_ids.contains(answer)) { return Err(AppError::Validation("Choose one correct answer from the listed options.".into())); },
            crate::models::QuestionType::MultiSelect => if question.answer.as_array().is_none_or(|answers| answers.is_empty() || answers.iter().any(|answer| answer.as_str().is_none_or(|id| !option_ids.contains(id)))) { return Err(AppError::Validation("Choose one or more correct options.".into())); },
            crate::models::QuestionType::TypeAnswer => if question.accepted_answers.is_empty() || question.accepted_answers.iter().any(|answer| answer.trim().is_empty() || answer.chars().count()>120) { return Err(AppError::Validation("Type-answer questions need one or more accepted answers.".into())); },
            crate::models::QuestionType::NumberGuess => if question.answer.as_f64().is_none_or(|number| !number.is_finite()) { return Err(AppError::Validation("Number questions need a valid numeric answer.".into())); }
        }
    }
    Ok(())
}
fn is_valid_language(value: &str) -> bool { matches!(value, "en"|"uz"|"ru"|"es"|"fr"|"de"|"pt"|"tr"|"ar"|"hi") }
fn is_valid_background(value: &str) -> bool { matches!(value, "orbit"|"garden"|"wave"|"arcade"|"candy"|"jungle"|"sunset"|"science"|"city"|"sports"|"doodle"|"citrus"|"rainbow"|"crystal"|"desert"|"lava"|"clouds"|"music"|"ocean"|"blueprint") }
async fn category_id(tx: &mut sqlx::Transaction<'_,sqlx::Postgres>, name: &str) -> AppResult<Uuid> { sqlx::query_scalar("SELECT id FROM categories WHERE lower(name)=lower($1)").bind(name).fetch_optional(&mut **tx).await?.ok_or_else(|| AppError::Validation("Choose a supported category.".into())) }
async fn insert_questions(tx:&mut sqlx::Transaction<'_,sqlx::Postgres>,quiz_id:Uuid,questions:&[QuestionDraft])->AppResult<()> { for (position,question) in questions.iter().enumerate(){let image_url=clean_opt_url(&question.image_url);let image_thumb_url=image_url.as_ref().and_then(|_| clean_opt_url(&question.image_thumb_url));sqlx::query("INSERT INTO questions(quiz_id,position,type,prompt,options,answer,accepted_answers,tolerance,timer_seconds,points,explanation,image_url,image_thumb_url) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)").bind(quiz_id).bind(position as i16).bind(question.kind.as_str()).bind(question.prompt.trim()).bind(serde_json::to_value(&question.options).unwrap_or(Value::Array(vec![]))).bind(&question.answer).bind(serde_json::to_value(&question.accepted_answers).unwrap_or(Value::Array(vec![]))).bind(question.tolerance).bind(question.timer_seconds).bind(question.points.as_str()).bind(question.explanation.trim()).bind(&image_url).bind(&image_thumb_url).execute(&mut **tx).await?;} Ok(()) }
/// Loads a quiz for a student opening a homework share link. Homework may point
/// at unlisted or private quizzes the teacher owns, so the normal visibility
/// check is relaxed here; the share token is the capability.
pub async fn load_for_student(pool: &PgPool, id: Uuid, user_id: Option<Uuid>) -> AppResult<Quiz> {
    let row = sqlx::query("SELECT q.id,q.title,q.description,c.name AS category,q.difficulty,q.visibility,q.like_count,q.play_count,q.updated_at,q.background,q.language,q.cover_image_url,q.cover_thumb_url,q.is_official,q.is_demo,coalesce(u.id::text,'quizblast-team') AS owner_id,coalesce(u.display_name,'QuizBlast Team') AS owner_name,coalesce(u.verified,q.is_official) AS owner_verified,u.avatar_url AS owner_avatar_url,(SELECT count(*) FROM questions x WHERE x.quiz_id=q.id) AS question_count,($2::uuid IS NOT NULL AND EXISTS(SELECT 1 FROM quiz_likes l WHERE l.quiz_id=q.id AND l.user_id=$2)) AS liked FROM quizzes q JOIN categories c ON c.id=q.category_id LEFT JOIN users u ON u.id=q.owner_id WHERE q.id=$1 AND q.deleted_at IS NULL AND NOT q.is_moderated")
        .bind(id).bind(user_id).fetch_optional(pool).await?.ok_or(AppError::NotFound)?;
    let mut quiz = row_to_quiz(row)?;
    let rows = sqlx::query("SELECT id,type,prompt,options,answer,accepted_answers,tolerance,timer_seconds,points,explanation,image_url,image_thumb_url FROM questions WHERE quiz_id=$1 ORDER BY position").bind(id).fetch_all(pool).await?;
    quiz.questions = rows.into_iter().map(question_row).collect::<Result<Vec<_>, _>>()?;
    Ok(quiz)
}

pub async fn load_for_game(pool: &PgPool, id: Uuid) -> AppResult<Quiz> {
    let quiz = load_full(pool, id, None).await?;
    if quiz.visibility == "private" { return Err(AppError::NotFound); }
    Ok(quiz)
}
async fn load_full(pool:&PgPool,id:Uuid,user_id:Option<Uuid>)->AppResult<Quiz>{ let row=sqlx::query("SELECT q.id,q.title,q.description,c.name AS category,q.difficulty,q.visibility,q.like_count,q.play_count,q.updated_at,q.background,q.language,q.cover_image_url,q.cover_thumb_url,q.is_official,q.is_demo,coalesce(u.id::text,'quizblast-team') AS owner_id,coalesce(u.display_name,'QuizBlast Team') AS owner_name,coalesce(u.verified,q.is_official) AS owner_verified,u.avatar_url AS owner_avatar_url,(SELECT count(*) FROM questions x WHERE x.quiz_id=q.id) AS question_count,($2::uuid IS NOT NULL AND EXISTS(SELECT 1 FROM quiz_likes l WHERE l.quiz_id=q.id AND l.user_id=$2)) AS liked FROM quizzes q JOIN categories c ON c.id=q.category_id LEFT JOIN users u ON u.id=q.owner_id WHERE q.id=$1 AND q.deleted_at IS NULL AND (q.visibility IN ('public','unlisted') OR q.owner_id=$2)").bind(id).bind(user_id).fetch_optional(pool).await?.ok_or(AppError::NotFound)?;let mut quiz=row_to_quiz(row)?;let rows=sqlx::query("SELECT id,type,prompt,options,answer,accepted_answers,tolerance,timer_seconds,points,explanation,image_url,image_thumb_url FROM questions WHERE quiz_id=$1 ORDER BY position").bind(id).fetch_all(pool).await?;quiz.questions=rows.into_iter().map(question_row).collect::<Result<Vec<_>,_>>()?;Ok(quiz)}
fn row_to_quiz(row:sqlx::postgres::PgRow)->Result<Quiz,sqlx::Error>{Ok(Quiz{id:row.try_get("id")?,title:row.try_get("title")?,description:row.try_get("description")?,category:row.try_get("category")?,difficulty:row.try_get("difficulty")?,visibility:row.try_get("visibility")?,questions:Vec::new(),question_count:row.try_get("question_count")?,like_count:row.try_get("like_count")?,play_count:row.try_get("play_count")?,liked:row.try_get("liked")?,owner:QuizOwner{id:row.try_get("owner_id")?,name:row.try_get("owner_name")?,verified:row.try_get("owner_verified")?,avatar_url:row.try_get("owner_avatar_url")?,demo:row.try_get("is_demo")?},updated_at:row.try_get("updated_at")?,background:row.try_get("background")?,language:row.try_get("language")?,cover_image_url:row.try_get("cover_image_url")?,cover_thumb_url:row.try_get("cover_thumb_url")?})}
fn question_row(row:sqlx::postgres::PgRow)->Result<QuizQuestion,sqlx::Error>{Ok(QuizQuestion{id:row.try_get("id")?,kind:row.try_get("type")?,prompt:row.try_get("prompt")?,options:serde_json::from_value(row.try_get("options")?).unwrap_or_default(),answer:row.try_get("answer")?,accepted_answers:serde_json::from_value(row.try_get("accepted_answers")?).unwrap_or_default(),tolerance:row.try_get("tolerance")?,timer_seconds:row.try_get("timer_seconds")?,points:row.try_get("points")?,explanation:row.try_get("explanation")?,image_url:row.try_get("image_url")?,image_thumb_url:row.try_get("image_thumb_url")?})}
fn encode_cursor(cursor: &Cursor) -> String { URL_SAFE_NO_PAD.encode(format!("{}|{}|{}|{}", cursor.time.timestamp_micros(), cursor.id, cursor.like_count, cursor.play_count)) }
fn decode_cursor(value: &str) -> AppResult<Cursor> {
    let raw = URL_SAFE_NO_PAD.decode(value).map_err(|_| AppError::Validation("Invalid pagination cursor.".into()))?;
    let text = String::from_utf8(raw).map_err(|_| AppError::Validation("Invalid pagination cursor.".into()))?;
    let parts: Vec<&str> = text.split('|').collect();
    if parts.len() != 4 { return Err(AppError::Validation("Invalid pagination cursor.".into())); }
    let micros = parts[0].parse::<i64>().map_err(|_| AppError::Validation("Invalid pagination cursor.".into()))?;
    let id = Uuid::parse_str(parts[1]).map_err(|_| AppError::Validation("Invalid pagination cursor.".into()))?;
    let like_count = parts[2].parse::<i64>().map_err(|_| AppError::Validation("Invalid pagination cursor.".into()))?;
    let play_count = parts[3].parse::<i64>().map_err(|_| AppError::Validation("Invalid pagination cursor.".into()))?;
    Ok(Cursor { time: DateTime::from_timestamp_micros(micros).ok_or_else(|| AppError::Validation("Invalid pagination cursor.".into()))?, id, like_count, play_count })
}
fn parse_type(kind:&str)->crate::models::QuestionType{match kind{"multi_select"=>crate::models::QuestionType::MultiSelect,"true_false"=>crate::models::QuestionType::TrueFalse,"type_answer"=>crate::models::QuestionType::TypeAnswer,"number_guess"=>crate::models::QuestionType::NumberGuess,"image"=>crate::models::QuestionType::Image,_=>crate::models::QuestionType::MultipleChoice}}
fn parse_points(points:&str)->Points{match points{"double"=>Points::Double,"none"=>Points::None,_=>Points::Standard}}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_seed_corpus_is_valid() {
        let corpus = load_and_validate_seed_corpus().expect("bundled quiz corpus must validate");
        assert_eq!(corpus.len(), SEED_QUIZ_COUNT);
        let total_questions: usize = corpus.iter().map(|quiz| quiz.questions.len()).sum();
        assert_eq!(total_questions, SEED_QUIZ_COUNT * SEED_QUESTIONS_PER_QUIZ);
    }

    #[test]
    fn quiz_owner_omits_demo_flag_when_false() {
        let owner = QuizOwner {
            id: "owner-1".to_owned(),
            name: "QuizBlast Team".to_owned(),
            verified: true,
            avatar_url: None,
            demo: false,
        };
        let encoded = serde_json::to_value(&owner).expect("serialize QuizOwner");
        assert!(encoded.get("demo").is_none());
        assert!(encoded.get("avatarUrl").is_none());
        let decoded: QuizOwner = serde_json::from_value(encoded).expect("deserialize QuizOwner");
        assert!(!decoded.demo);
    }

    #[test]
    fn validates_safe_image_urls() {
        assert!(is_safe_image_url("https://i.ibb.co/abc123/quizblast-cover.jpg"));
        assert!(is_safe_image_url("https://ibb.co/xyz/photo.webp"));
        assert!(is_safe_image_url("https://upload.wikimedia.org/wikipedia/commons/thumb/9/97/The_Earth_seen_from_Apollo_17.jpg/640px-The_Earth_seen_from_Apollo_17.jpg"));
        assert!(is_safe_image_url("https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1200&q=80"));
        assert!(is_safe_image_url("https://images.pexels.com/photos/414612/pexels-photo-414612.jpeg"));
        assert!(!is_safe_image_url("http://i.ibb.co/abc/insecure.jpg"));
        assert!(!is_safe_image_url("https://localhost/a.jpg"));
        assert!(!is_safe_image_url("https://my-host.local/a.jpg"));
        assert!(!is_safe_image_url("https://intranet/a.jpg"));
        assert!(!is_safe_image_url("https://127.0.0.1/a.jpg"));
        assert!(!is_safe_image_url("https://10.0.0.5/a.jpg"));
        assert!(!is_safe_image_url("https://192.168.1.10/a.jpg"));
        assert!(!is_safe_image_url("https://169.254.169.254/latest/meta-data"));
        assert!(!is_safe_image_url("https://100.64.0.1/a.jpg"));
        assert!(!is_safe_image_url("https://[::1]/a.jpg"));
        assert!(!is_safe_image_url("https://[fe80::1]/a.jpg"));
        assert!(!is_safe_image_url("https://[fc00::1]/a.jpg"));
        assert!(!is_safe_image_url("https://user@i.ibb.co/a.jpg"));
        assert!(!is_safe_image_url("https://i.ibb.co:8443/a.jpg"));
        assert!(!is_safe_image_url("https://i.ibb.co/a\"b.jpg"));
        assert!(!is_safe_image_url("https://i.ibb.co/a b.jpg"));
        assert!(!is_safe_image_url("https://example.com/"));
        assert!(!is_safe_image_url("javascript:alert(1)"));
        assert!(!is_safe_image_url("data:image/png;base64,AAAA"));
        assert!(crate::models::is_imgbb_url("https://i.ibb.co/abc123/a.jpg"));
        assert!(!crate::models::is_imgbb_url("https://upload.wikimedia.org/wikipedia/commons/a.jpg"));
    }
}
