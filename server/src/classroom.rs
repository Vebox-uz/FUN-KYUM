//! Teacher workspace: students, the 30-day activity feed, homework assignments
//! and per-student completion status. Anonymous students open a share link and
//! pick their name from the roster; grading happens on the server so results
//! cannot be edited by the browser.

use axum::{extract::{Path, Query, State}, http::{HeaderMap, StatusCode}, Json};
use chrono::{DateTime, Duration, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::Row;
use uuid::Uuid;
use crate::{auth::AuthUser, error::{AppError, AppResult}, models::{clean_opt_url, is_safe_image_url, Quiz}, AppState};

const ACTIVITY_WINDOW_DAYS: i64 = 30;
const MAX_STUDENTS_PER_TEACHER: i64 = 500;
const MAX_ASSIGNMENTS_PER_TEACHER: i64 = 500;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StudentInput {
    display_name: String,
    #[serde(default)]
    username: Option<String>,
    #[serde(default)]
    avatar_url: Option<String>,
    #[serde(default)]
    grade: Option<String>,
    #[serde(default)]
    notes: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StudentPatch {
    #[serde(default)]
    display_name: Option<String>,
    #[serde(default)]
    username: Option<String>,
    #[serde(default)]
    avatar_url: Option<String>,
    #[serde(default)]
    grade: Option<String>,
    #[serde(default)]
    notes: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AssignmentInput {
    quiz_id: String,
    title: String,
    #[serde(default)]
    instructions: Option<String>,
    #[serde(default)]
    due_at: Option<String>,
    #[serde(default)]
    shuffle: Option<bool>,
    #[serde(default)]
    question_count: Option<i32>,
    #[serde(default)]
    student_ids: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AssignmentPatch {
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    instructions: Option<String>,
    #[serde(default)]
    due_at: Option<String>,
    #[serde(default)]
    shuffle: Option<bool>,
    #[serde(default)]
    question_count: Option<i32>,
    #[serde(default)]
    student_ids: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
pub struct ActivityQuery {
    days: Option<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SubmissionInput {
    student_id: String,
    answers: Vec<AnswerEntry>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AnswerEntry {
    question_id: String,
    answer: Value,
}

fn clean_name(raw: &str) -> AppResult<String> {
    let name: String = raw.trim().chars().filter(|c| !c.is_control()).collect();
    let length = name.chars().count();
    if !(2..=60).contains(&length) {
        return Err(AppError::Validation("Student name must be 2–60 characters.".into()));
    }
    Ok(name)
}

fn clean_username(raw: &Option<String>) -> AppResult<Option<String>> {
    match raw.as_deref().map(str::trim).filter(|value| !value.is_empty()) {
        None => Ok(None),
        Some(value) => {
            let lowered = value.trim_start_matches('@').to_lowercase();
            if lowered.len() < 2 || lowered.len() > 40 || !lowered.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-')) {
                return Err(AppError::Validation("Username may use 2–40 letters, numbers, dots, dashes, or underscores.".into()));
            }
            Ok(Some(lowered))
        }
    }
}

fn clean_optional_text(raw: &Option<String>, max: usize) -> String {
    raw.as_deref().map(|value| value.trim().chars().filter(|c| !c.is_control() || *c == '\n').take(max).collect::<String>()).unwrap_or_default()
}

fn clean_avatar(raw: &Option<String>) -> AppResult<Option<String>> {
    let cleaned = clean_opt_url(raw);
    if let Some(url) = cleaned.as_deref() {
        if !is_safe_image_url(url) {
            return Err(AppError::Validation("Avatar must use a valid public HTTPS image URL.".into()));
        }
    }
    Ok(cleaned)
}

fn parse_due(raw: &Option<String>) -> AppResult<Option<DateTime<Utc>>> {
    let Some(value) = raw.as_deref().map(str::trim).filter(|value| !value.is_empty()) else { return Ok(None); };
    let parsed = DateTime::parse_from_rfc3339(value).map_err(|_| AppError::Validation("Choose a valid due date.".into()))?;
    let due = parsed.with_timezone(&Utc);
    if due > Utc::now() + Duration::days(365) {
        return Err(AppError::Validation("The due date must be within the next year.".into()));
    }
    Ok(Some(due))
}

async fn student_ids_for(state: &AppState, teacher_id: Uuid, raw: &[String]) -> AppResult<Vec<Uuid>> {
    let mut ids = Vec::new();
    for item in raw {
        let id = Uuid::parse_str(item).map_err(|_| AppError::Validation("Choose students from your class list.".into()))?;
        let exists: i64 = sqlx::query_scalar("SELECT count(*) FROM students WHERE id=$1 AND teacher_id=$2 AND archived_at IS NULL")
            .bind(id).bind(teacher_id).fetch_one(&state.pool).await.map_err(|_| AppError::Unavailable)?;
        if exists == 0 { return Err(AppError::Validation("Choose students from your class list.".into())); }
        if !ids.contains(&id) { ids.push(id); }
    }
    Ok(ids)
}

async fn log_event(state: &AppState, teacher_id: Uuid, student_id: Uuid, kind: &str, summary: &str, meta: Value) -> AppResult<()> {
    sqlx::query("INSERT INTO student_events(teacher_id,student_id,kind,summary,meta) VALUES($1,$2,$3,$4,$5)")
        .bind(teacher_id).bind(student_id).bind(kind).bind(summary.chars().take(240).collect::<String>()).bind(meta)
        .execute(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    Ok(())
}

/// Best-effort: record a `login` event for any student records linked to the
/// account. Called from the auth login handler.
pub async fn record_account_login(pool: &sqlx::PgPool, user_id: Uuid, display_name: &str) {
    if let Ok(rows) = sqlx::query("SELECT id,teacher_id FROM students WHERE user_id=$1 AND archived_at IS NULL")
        .bind(user_id).fetch_all(pool).await {
        for row in rows {
            let student_id: Uuid = match row.try_get("id") { Ok(value) => value, Err(_) => continue };
            let teacher_id: Uuid = match row.try_get("teacher_id") { Ok(value) => value, Err(_) => continue };
            let summary = format!("{display_name} signed in to QuizBlast.");
            let _ = sqlx::query("INSERT INTO student_events(teacher_id,student_id,kind,summary,meta) VALUES($1,$2,'login',$3,$4)")
                .bind(teacher_id).bind(student_id).bind(summary).bind(json!({"source": "account"}))
                .execute(pool).await;
        }
    }
}

pub async fn list_students(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<Value>> {
    let rows = sqlx::query(
        "SELECT s.id,s.display_name,s.username,s.avatar_url,s.grade,s.notes,s.created_at,s.updated_at,\
         (SELECT count(*) FROM homework_targets t WHERE t.student_id=s.id AND t.assigned_at > now() - interval '30 days') AS assignment_count,\
         (SELECT count(*) FROM homework_submissions h WHERE h.student_id=s.id AND h.status='completed' AND h.completed_at > now() - interval '30 days') AS completed_count,\
         (SELECT max(e.created_at) FROM student_events e WHERE e.student_id=s.id) AS last_activity_at,\
         (SELECT count(*) FROM student_events e WHERE e.student_id=s.id AND e.created_at > now() - interval '30 days') AS event_count\
         FROM students s WHERE s.teacher_id=$1 AND s.archived_at IS NULL ORDER BY lower(s.display_name) LIMIT 500"
    ).bind(user.id).fetch_all(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    let items: Vec<Value> = rows.into_iter().map(|row| json!({
        "id": row.try_get::<Uuid, _>("id").ok(),
        "displayName": row.try_get::<String, _>("display_name").unwrap_or_default(),
        "username": row.try_get::<Option<String>, _>("username").ok().flatten(),
        "avatarUrl": row.try_get::<Option<String>, _>("avatar_url").ok().flatten(),
        "grade": row.try_get::<String, _>("grade").unwrap_or_default(),
        "notes": row.try_get::<String, _>("notes").unwrap_or_default(),
        "createdAt": row.try_get::<DateTime<Utc>, _>("created_at").ok(),
        "updatedAt": row.try_get::<DateTime<Utc>, _>("updated_at").ok(),
        "assignmentCount": row.try_get::<i64, _>("assignment_count").unwrap_or(0),
        "completedCount": row.try_get::<i64, _>("completed_count").unwrap_or(0),
        "eventCount": row.try_get::<i64, _>("event_count").unwrap_or(0),
        "lastActivityAt": row.try_get::<Option<DateTime<Utc>>, _>("last_activity_at").ok().flatten(),
    })).collect();
    Ok(Json(json!({ "items": items })))
}

pub async fn create_student(State(state): State<AppState>, user: AuthUser, Json(input): Json<StudentInput>) -> AppResult<(StatusCode, Json<Value>)> {
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM students WHERE teacher_id=$1 AND archived_at IS NULL")
        .bind(user.id).fetch_one(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    if count >= MAX_STUDENTS_PER_TEACHER { return Err(AppError::Conflict("You have reached the 500-student class list limit.".into())); }
    let name = clean_name(&input.display_name)?;
    let username = clean_username(&input.username)?;
    let avatar_url = clean_avatar(&input.avatar_url)?;
    let grade = clean_optional_text(&input.grade, 40);
    let notes = clean_optional_text(&input.notes, 400);
    let id = Uuid::new_v4();
    let inserted = sqlx::query("INSERT INTO students(id,teacher_id,display_name,username,avatar_url,grade,notes) VALUES($1,$2,$3,$4,$5,$6,$7)")
        .bind(id).bind(user.id).bind(&name).bind(&username).bind(&avatar_url).bind(&grade).bind(&notes)
        .execute(&state.pool).await;
    if let Err(error) = inserted {
        if error.as_database_error().and_then(|db| db.code()).as_deref() == Some("23505") {
            return Err(AppError::Conflict("Another student already uses that username.".into()));
        }
        return Err(AppError::Unavailable);
    }
    log_event(&state, user.id, id, "created", &format!("{name} was added to your class."), json!({})).await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id, "displayName": name, "username": username, "avatarUrl": avatar_url, "grade": grade, "notes": notes }))))
}

async fn ensure_student(state: &AppState, teacher_id: Uuid, student_id: Uuid) -> AppResult<()> {
    let exists: i64 = sqlx::query_scalar("SELECT count(*) FROM students WHERE id=$1 AND teacher_id=$2 AND archived_at IS NULL")
        .bind(student_id).bind(teacher_id).fetch_one(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    if exists == 0 { return Err(AppError::NotFound); }
    Ok(())
}

pub async fn update_student(State(state): State<AppState>, user: AuthUser, Path(student_id): Path<Uuid>, Json(input): Json<StudentPatch>) -> AppResult<Json<Value>> {
    ensure_student(&state, user.id, student_id).await?;
    let current = sqlx::query("SELECT display_name,username,avatar_url,grade,notes FROM students WHERE id=$1 AND teacher_id=$2")
        .bind(student_id).bind(user.id).fetch_optional(&state.pool).await.map_err(|_| AppError::Unavailable)?
        .ok_or(AppError::NotFound)?;
    let old_name: String = current.try_get("display_name").unwrap_or_default();
    let name = match input.display_name.as_deref() { Some(value) => clean_name(value)?, None => old_name };
    let username = match input.username.as_ref() { Some(value) => clean_username(&Some(value.clone()))?, None => current.try_get("username").ok().flatten() };
    let avatar_url = match input.avatar_url.as_ref() { Some(value) => clean_avatar(&Some(value.clone()))?, None => current.try_get("avatar_url").ok().flatten() };
    let grade = match input.grade.as_ref() { Some(value) => clean_optional_text(&Some(value.clone()), 40), None => current.try_get("grade").unwrap_or_default() };
    let notes = match input.notes.as_ref() { Some(value) => clean_optional_text(&Some(value.clone()), 400), None => current.try_get("notes").unwrap_or_default() };
    let updated = sqlx::query("UPDATE students SET display_name=$3,username=$4,avatar_url=$5,grade=$6,notes=$7 WHERE id=$1 AND teacher_id=$2")
        .bind(student_id).bind(user.id).bind(&name).bind(&username).bind(&avatar_url).bind(&grade).bind(&notes)
        .execute(&state.pool).await;
    if let Err(error) = updated {
        if error.as_database_error().and_then(|db| db.code()).as_deref() == Some("23505") {
            return Err(AppError::Conflict("Another student already uses that username.".into()));
        }
        return Err(AppError::Unavailable);
    }
    log_event(&state, user.id, student_id, "updated", &format!("{name}'s profile was updated."), json!({})).await?;
    Ok(Json(json!({ "id": student_id, "displayName": name, "username": username, "avatarUrl": avatar_url, "grade": grade, "notes": notes })))
}

pub async fn delete_student(State(state): State<AppState>, user: AuthUser, Path(student_id): Path<Uuid>) -> AppResult<StatusCode> {
    ensure_student(&state, user.id, student_id).await?;
    sqlx::query("UPDATE students SET archived_at=now() WHERE id=$1 AND teacher_id=$2")
        .bind(student_id).bind(user.id).execute(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn student_activity(State(state): State<AppState>, user: AuthUser, Path(student_id): Path<Uuid>, Query(query): Query<ActivityQuery>) -> AppResult<Json<Value>> {
    ensure_student(&state, user.id, student_id).await?;
    let days = query.days.unwrap_or(ACTIVITY_WINDOW_DAYS).clamp(1, 90);
    let since = Utc::now() - Duration::days(days);
    let rows = sqlx::query("SELECT id,kind,summary,meta,created_at FROM student_events WHERE teacher_id=$1 AND student_id=$2 AND created_at >= $3 ORDER BY created_at DESC LIMIT 400")
        .bind(user.id).bind(student_id).bind(since).fetch_all(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    let items: Vec<Value> = rows.into_iter().map(|row| json!({
        "id": row.try_get::<Uuid, _>("id").ok(),
        "kind": row.try_get::<String, _>("kind").unwrap_or_default(),
        "summary": row.try_get::<String, _>("summary").unwrap_or_default(),
        "meta": row.try_get::<Value, _>("meta").unwrap_or(Value::Null),
        "createdAt": row.try_get::<DateTime<Utc>, _>("created_at").ok(),
    })).collect();
    Ok(Json(json!({ "items": items, "days": days })))
}

pub async fn list_assignments(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<Value>> {
    let rows = sqlx::query(
        "SELECT a.id,a.quiz_id,a.title,a.instructions,a.due_at,a.shuffle,a.question_count,a.share_token,a.created_at,q.title AS quiz_title,q.category,\
         (SELECT count(*) FROM homework_targets t WHERE t.assignment_id=a.id) AS student_count,\
         (SELECT count(*) FROM homework_targets t JOIN homework_submissions h ON h.assignment_id=t.assignment_id AND h.student_id=t.student_id WHERE t.assignment_id=a.id AND h.status='completed') AS completed_count,\
         (SELECT count(*) FROM homework_targets t JOIN homework_submissions h ON h.assignment_id=t.assignment_id AND h.student_id=t.student_id WHERE t.assignment_id=a.id AND h.status='in_progress') AS in_progress_count\
         FROM homework_assignments a JOIN quizzes q ON q.id=a.quiz_id WHERE a.teacher_id=$1 AND a.archived_at IS NULL ORDER BY a.created_at DESC LIMIT 200"
    ).bind(user.id).fetch_all(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    let items: Vec<Value> = rows.into_iter().map(|row| {
        let student_count: i64 = row.try_get("student_count").unwrap_or(0);
        let completed_count: i64 = row.try_get("completed_count").unwrap_or(0);
        let in_progress_count: i64 = row.try_get("in_progress_count").unwrap_or(0);
        json!({
            "id": row.try_get::<Uuid, _>("id").ok(),
            "quizId": row.try_get::<Uuid, _>("quiz_id").ok(),
            "quizTitle": row.try_get::<String, _>("quiz_title").unwrap_or_default(),
            "category": row.try_get::<String, _>("category").unwrap_or_default(),
            "title": row.try_get::<String, _>("title").unwrap_or_default(),
            "instructions": row.try_get::<String, _>("instructions").unwrap_or_default(),
            "dueAt": row.try_get::<Option<DateTime<Utc>>, _>("due_at").ok().flatten(),
            "shuffle": row.try_get::<bool, _>("shuffle").unwrap_or(false),
            "questionCount": row.try_get::<Option<i16>, _>("question_count").ok().flatten(),
            "shareToken": row.try_get::<String, _>("share_token").unwrap_or_default(),
            "createdAt": row.try_get::<DateTime<Utc>, _>("created_at").ok(),
            "studentCount": student_count,
            "completedCount": completed_count,
            "inProgressCount": in_progress_count,
            "notStartedCount": (student_count - completed_count - in_progress_count).max(0),
        })
    }).collect();
    Ok(Json(json!({ "items": items })))
}

pub async fn create_assignment(State(state): State<AppState>, user: AuthUser, Json(input): Json<AssignmentInput>) -> AppResult<(StatusCode, Json<Value>)> {
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM homework_assignments WHERE teacher_id=$1 AND archived_at IS NULL")
        .bind(user.id).fetch_one(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    if count >= MAX_ASSIGNMENTS_PER_TEACHER { return Err(AppError::Conflict("You have reached the 500-assignment limit.".into())); }
    let quiz_id = Uuid::parse_str(input.quiz_id.trim()).map_err(|_| AppError::Validation("Choose a valid quiz before creating a room.".into()))?;
    let owns: i64 = sqlx::query_scalar("SELECT count(*) FROM quizzes WHERE id=$1 AND deleted_at IS NULL AND (owner_id=$2 OR is_official OR visibility IN ('public','unlisted'))")
        .bind(quiz_id).bind(user.id).fetch_one(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    if owns == 0 { return Err(AppError::NotFound); }
    let title: String = input.title.trim().chars().filter(|c| !c.is_control()).take(90).collect();
    if title.len() < 2 { return Err(AppError::Validation("Give this assignment a short title.".into())); }
    let instructions = clean_optional_text(&input.instructions, 500);
    let due_at = parse_due(&input.due_at)?;
    let shuffle = input.shuffle.unwrap_or(false);
    let question_count = match input.question_count {
        Some(value) if value < 1 => return Err(AppError::Validation("Question settings are outside allowed limits.".into())),
        Some(value) => Some(value.clamp(1, 50) as i16),
        None => None,
    };
    let student_ids = student_ids_for(&state, user.id, &input.student_ids).await?;
    let id = Uuid::new_v4();
    let mut tx = state.pool.begin().await.map_err(|_| AppError::Unavailable)?;
    sqlx::query("INSERT INTO homework_assignments(id,teacher_id,quiz_id,title,instructions,due_at,shuffle,question_count) VALUES($1,$2,$3,$4,$5,$6,$7,$8)")
        .bind(id).bind(user.id).bind(quiz_id).bind(&title).bind(&instructions).bind(due_at).bind(shuffle).bind(question_count)
        .execute(&mut *tx).await.map_err(|_| AppError::Unavailable)?;
    for student_id in &student_ids {
        sqlx::query("INSERT INTO homework_targets(assignment_id,student_id) VALUES($1,$2) ON CONFLICT DO NOTHING")
            .bind(id).bind(student_id).execute(&mut *tx).await.map_err(|_| AppError::Unavailable)?;
    }
    tx.commit().await.map_err(|_| AppError::Unavailable)?;
    for student_id in &student_ids {
        let _ = log_event(&state, user.id, *student_id, "homework_assigned", &format!("New homework: {title}."), json!({"assignmentId": id})).await;
    }
    let row = sqlx::query("SELECT share_token FROM homework_assignments WHERE id=$1").bind(id).fetch_optional(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    let share_token: String = row.and_then(|row| row.try_get("share_token").ok()).unwrap_or_default();
    Ok((StatusCode::CREATED, Json(json!({
        "id": id, "quizId": quiz_id, "title": title, "instructions": instructions, "dueAt": due_at,
        "shuffle": shuffle, "questionCount": question_count, "shareToken": share_token, "studentCount": student_ids.len()
    }))))
}

async fn ensure_assignment(state: &AppState, teacher_id: Uuid, assignment_id: Uuid) -> AppResult<()> {
    let exists: i64 = sqlx::query_scalar("SELECT count(*) FROM homework_assignments WHERE id=$1 AND teacher_id=$2 AND archived_at IS NULL")
        .bind(assignment_id).bind(teacher_id).fetch_one(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    if exists == 0 { return Err(AppError::NotFound); }
    Ok(())
}

pub async fn update_assignment(State(state): State<AppState>, user: AuthUser, Path(assignment_id): Path<Uuid>, Json(input): Json<AssignmentPatch>) -> AppResult<Json<Value>> {
    ensure_assignment(&state, user.id, assignment_id).await?;
    let current = sqlx::query("SELECT title,instructions,due_at,shuffle,question_count FROM homework_assignments WHERE id=$1 AND teacher_id=$2")
        .bind(assignment_id).bind(user.id).fetch_optional(&state.pool).await.map_err(|_| AppError::Unavailable)?
        .ok_or(AppError::NotFound)?;
    let title = match input.title.as_deref() {
        Some(value) => {
            let clean: String = value.trim().chars().filter(|c| !c.is_control()).take(90).collect();
            if clean.len() < 2 { return Err(AppError::Validation("Give this assignment a short title.".into())); }
            clean
        }
        None => current.try_get("title").unwrap_or_default(),
    };
    let instructions = match input.instructions.as_ref() { Some(value) => clean_optional_text(&Some(value.clone()), 500), None => current.try_get("instructions").unwrap_or_default() };
    let due_at = match input.due_at.as_ref() { Some(value) => parse_due(&Some(value.clone()))?, None => current.try_get("due_at").ok().flatten() };
    let shuffle = input.shuffle.unwrap_or_else(|| current.try_get("shuffle").unwrap_or(false));
    let question_count: Option<i16> = match input.question_count {
        Some(value) => {
            if value < 1 { return Err(AppError::Validation("Question settings are outside allowed limits.".into())); }
            Some(value.clamp(1, 50) as i16)
        }
        None => current.try_get("question_count").ok().flatten(),
    };
    sqlx::query("UPDATE homework_assignments SET title=$3,instructions=$4,due_at=$5,shuffle=$6,question_count=$7 WHERE id=$1 AND teacher_id=$2")
        .bind(assignment_id).bind(user.id).bind(&title).bind(&instructions).bind(due_at).bind(shuffle).bind(question_count)
        .execute(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    if let Some(ids) = input.student_ids.as_ref() {
        let student_ids = student_ids_for(&state, user.id, ids).await?;
        let mut tx = state.pool.begin().await.map_err(|_| AppError::Unavailable)?;
        sqlx::query("DELETE FROM homework_targets WHERE assignment_id=$1").bind(assignment_id).execute(&mut *tx).await.map_err(|_| AppError::Unavailable)?;
        for student_id in &student_ids {
            sqlx::query("INSERT INTO homework_targets(assignment_id,student_id) VALUES($1,$2) ON CONFLICT DO NOTHING")
                .bind(assignment_id).bind(student_id).execute(&mut *tx).await.map_err(|_| AppError::Unavailable)?;
        }
        tx.commit().await.map_err(|_| AppError::Unavailable)?;
    }
    Ok(Json(json!({ "id": assignment_id, "title": title, "instructions": instructions, "dueAt": due_at, "shuffle": shuffle, "questionCount": question_count })))
}

pub async fn delete_assignment(State(state): State<AppState>, user: AuthUser, Path(assignment_id): Path<Uuid>) -> AppResult<StatusCode> {
    ensure_assignment(&state, user.id, assignment_id).await?;
    sqlx::query("UPDATE homework_assignments SET archived_at=now() WHERE id=$1 AND teacher_id=$2")
        .bind(assignment_id).bind(user.id).execute(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn assignment_detail(State(state): State<AppState>, user: AuthUser, Path(assignment_id): Path<Uuid>) -> AppResult<Json<Value>> {
    ensure_assignment(&state, user.id, assignment_id).await?;
    let row = sqlx::query("SELECT a.id,a.quiz_id,a.title,a.instructions,a.due_at,a.shuffle,a.question_count,a.share_token,a.created_at,q.title AS quiz_title,q.category FROM homework_assignments a JOIN quizzes q ON q.id=a.quiz_id WHERE a.id=$1 AND a.teacher_id=$2")
        .bind(assignment_id).bind(user.id).fetch_optional(&state.pool).await.map_err(|_| AppError::Unavailable)?
        .ok_or(AppError::NotFound)?;
    let rows = sqlx::query(
        "SELECT s.id,s.display_name,s.avatar_url,h.status,h.correct_count,h.total_count,h.score,h.started_at,h.completed_at,h.updated_at \
         FROM homework_targets t JOIN students s ON s.id=t.student_id \
         LEFT JOIN homework_submissions h ON h.assignment_id=t.assignment_id AND h.student_id=t.student_id \
         WHERE t.assignment_id=$1 AND s.archived_at IS NULL ORDER BY lower(s.display_name)"
    ).bind(assignment_id).fetch_all(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    let students: Vec<Value> = rows.into_iter().map(|row| json!({
        "studentId": row.try_get::<Uuid, _>("id").ok(),
        "displayName": row.try_get::<String, _>("display_name").unwrap_or_default(),
        "avatarUrl": row.try_get::<Option<String>, _>("avatar_url").ok().flatten(),
        "status": row.try_get::<Option<String>, _>("status").ok().flatten().unwrap_or_else(|| "not_started".to_owned()),
        "correctCount": row.try_get::<Option<i32>, _>("correct_count").ok().flatten().unwrap_or(0),
        "totalCount": row.try_get::<Option<i32>, _>("total_count").ok().flatten().unwrap_or(0),
        "score": row.try_get::<Option<f64>, _>("score").ok().flatten().unwrap_or(0.0),
        "startedAt": row.try_get::<Option<DateTime<Utc>>, _>("started_at").ok().flatten(),
        "completedAt": row.try_get::<Option<DateTime<Utc>>, _>("completed_at").ok().flatten(),
        "updatedAt": row.try_get::<Option<DateTime<Utc>>, _>("updated_at").ok().flatten(),
    })).collect();
    Ok(Json(json!({
        "assignment": {
            "id": row.try_get::<Uuid, _>("id").ok(),
            "quizId": row.try_get::<Uuid, _>("quiz_id").ok(),
            "quizTitle": row.try_get::<String, _>("quiz_title").unwrap_or_default(),
            "category": row.try_get::<String, _>("category").unwrap_or_default(),
            "title": row.try_get::<String, _>("title").unwrap_or_default(),
            "instructions": row.try_get::<String, _>("instructions").unwrap_or_default(),
            "dueAt": row.try_get::<Option<DateTime<Utc>>, _>("due_at").ok().flatten(),
            "shuffle": row.try_get::<bool, _>("shuffle").unwrap_or(false),
            "questionCount": row.try_get::<Option<i16>, _>("question_count").ok().flatten(),
            "shareToken": row.try_get::<String, _>("share_token").unwrap_or_default(),
            "createdAt": row.try_get::<DateTime<Utc>, _>("created_at").ok(),
        },
        "students": students,
    })))
}

/// Public lookup used by the student share link (`/classwork/:token`).
pub async fn public_assignment(State(state): State<AppState>, Path(token): Path<String>, headers: HeaderMap) -> AppResult<Json<Value>> {
    let token = token.trim();
    if token.len() < 8 || token.len() > 64 || !token.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(AppError::NotFound);
    }
    let row = sqlx::query("SELECT id,quiz_id,title,instructions,due_at,shuffle,question_count,teacher_id FROM homework_assignments WHERE share_token=$1 AND archived_at IS NULL")
        .bind(token).fetch_optional(&state.pool).await.map_err(|_| AppError::Unavailable)?
        .ok_or(AppError::NotFound)?;
    let assignment_id: Uuid = row.try_get("id").map_err(|_| AppError::Unavailable)?;
    let quiz_id: Uuid = row.try_get("quiz_id").map_err(|_| AppError::Unavailable)?;
    let teacher_id: Uuid = row.try_get("teacher_id").map_err(|_| AppError::Unavailable)?;
    let user_id = crate::auth::user_id_from_header(&state, &headers).await;
    let quiz: Quiz = crate::routes::quizzes::load_for_student(&state.pool, quiz_id, user_id).await?;
    let rows = sqlx::query("SELECT s.id,s.display_name FROM homework_targets t JOIN students s ON s.id=t.student_id WHERE t.assignment_id=$1 AND s.archived_at IS NULL ORDER BY lower(s.display_name)")
        .bind(assignment_id).fetch_all(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    let students: Vec<Value> = rows.into_iter().map(|row| json!({
        "id": row.try_get::<Uuid, _>("id").ok(),
        "displayName": row.try_get::<String, _>("display_name").unwrap_or_default(),
    })).collect();
    let teacher_name: Option<String> = sqlx::query_scalar("SELECT display_name FROM users WHERE id=$1").bind(teacher_id).fetch_optional(&state.pool).await.ok().flatten();
    let question_count = row.try_get::<Option<i16>, _>("question_count").ok().flatten();
    Ok(Json(json!({
        "assignment": {
            "id": assignment_id,
            "title": row.try_get::<String, _>("title").unwrap_or_default(),
            "instructions": row.try_get::<String, _>("instructions").unwrap_or_default(),
            "dueAt": row.try_get::<Option<DateTime<Utc>>, _>("due_at").ok().flatten(),
            "shuffle": row.try_get::<bool, _>("shuffle").unwrap_or(false),
            "questionCount": question_count,
        },
        "teacherName": teacher_name,
        "quiz": {
            "id": quiz.id,
            "title": quiz.title,
            "description": quiz.description,
            "category": quiz.category,
            "difficulty": quiz.difficulty,
            "questions": quiz.questions,
        },
        "students": students,
    })))
}

fn answers_are_short(answer: &Value) -> bool {
    match answer {
        Value::String(text) => text.chars().count() <= 200,
        Value::Number(number) => number.as_f64().is_some_and(f64::is_finite),
        Value::Array(items) => items.len() <= 6 && items.iter().all(|item| item.as_str().is_some_and(|value| value.len() <= 16)),
        Value::Bool(_) => true,
        _ => false,
    }
}

pub async fn submit_classwork(State(state): State<AppState>, Path(token): Path<String>, Json(input): Json<SubmissionInput>) -> AppResult<Json<Value>> {
    let token = token.trim();
    if token.len() < 8 || token.len() > 64 || !token.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(AppError::NotFound);
    }
    let row = sqlx::query("SELECT id,quiz_id,teacher_id,due_at,question_count,shuffle FROM homework_assignments WHERE share_token=$1 AND archived_at IS NULL")
        .bind(token).fetch_optional(&state.pool).await.map_err(|_| AppError::Unavailable)?
        .ok_or(AppError::NotFound)?;
    let assignment_id: Uuid = row.try_get("id").map_err(|_| AppError::Unavailable)?;
    let quiz_id: Uuid = row.try_get("quiz_id").map_err(|_| AppError::Unavailable)?;
    let teacher_id: Uuid = row.try_get("teacher_id").map_err(|_| AppError::Unavailable)?;
    let student_id = Uuid::parse_str(&input.student_id).map_err(|_| AppError::Validation("Choose your name from the class list.".into()))?;
    let targeted: i64 = sqlx::query_scalar("SELECT count(*) FROM homework_targets t JOIN students s ON s.id=t.student_id WHERE t.assignment_id=$1 AND t.student_id=$2 AND s.archived_at IS NULL")
        .bind(assignment_id).bind(student_id).fetch_one(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    if targeted == 0 { return Err(AppError::Validation("Choose your name from the class list.".into())); }
    let quiz = crate::routes::quizzes::load_for_student(&state.pool, quiz_id, None).await?;
    let answers: Vec<&AnswerEntry> = input.answers.iter().collect();
    if answers.iter().any(|entry| !answers_are_short(&entry.answer)) {
        return Err(AppError::Validation("Answer must be a short text, number, or list of option IDs.".into()));
    }
    let mut correct = 0_i32;
    let mut graded: Vec<Value> = Vec::new();
    for entry in &answers {
        let Ok(question_id) = Uuid::parse_str(&entry.question_id) else { continue };
        let Some(question) = quiz.questions.iter().find(|question| question.id == question_id) else { continue };
        let is_right = crate::game::is_correct_answer_public(question, &entry.answer);
        if is_right { correct += 1; }
        graded.push(json!({"questionId": question_id, "answer": entry.answer, "correct": is_right}));
    }
    let total = graded.len() as i32;
    let round_size = match row.try_get::<Option<i16>, _>("question_count").ok().flatten() {
        Some(count) if count > 0 => (count as usize).min(quiz.questions.len().max(1)),
        _ => quiz.questions.len(),
    };
    let completed = round_size > 0 && graded.len() >= round_size;
    let status = if completed { "completed" } else { "in_progress" };
    let score = if round_size > 0 { (correct as f64 / round_size as f64) * 100.0 } else { 0.0 };
    let now = Utc::now();
    let previous = sqlx::query("SELECT status,started_at FROM homework_submissions WHERE assignment_id=$1 AND student_id=$2")
        .bind(assignment_id).bind(student_id).fetch_optional(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    let was_completed = previous.as_ref().and_then(|row| row.try_get::<String, _>("status").ok()).as_deref() == Some("completed");
    let started_at = previous.as_ref().and_then(|row| row.try_get::<Option<DateTime<Utc>>, _>("started_at").ok().flatten()).unwrap_or(now);
    let completed_at = if status == "completed" { Some(now) } else { None };
    sqlx::query("INSERT INTO homework_submissions(assignment_id,student_id,status,correct_count,total_count,score,answers,started_at,completed_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (assignment_id,student_id) DO UPDATE SET status=EXCLUDED.status,correct_count=EXCLUDED.correct_count,total_count=EXCLUDED.total_count,score=EXCLUDED.score,answers=EXCLUDED.answers,started_at=LEAST(homework_submissions.started_at,EXCLUDED.started_at),completed_at=COALESCE(EXCLUDED.completed_at,homework_submissions.completed_at),updated_at=now()")
        .bind(assignment_id).bind(student_id).bind(status).bind(correct).bind(total).bind(score)
        .bind(Value::Array(graded)).bind(started_at).bind(completed_at).bind(now)
        .execute(&state.pool).await.map_err(|_| AppError::Unavailable)?;
    if previous.is_none() {
        let _ = log_event(&state, teacher_id, student_id, "homework_started", "Started a homework assignment.", json!({"assignmentId": assignment_id})).await;
    }
    if status == "completed" && !was_completed {
        let _ = log_event(&state, teacher_id, student_id, "homework_completed", &format!("Completed homework with {correct}/{total} correct."), json!({"assignmentId": assignment_id, "correct": correct, "total": total})).await;
    }
    Ok(Json(json!({ "status": status, "correctCount": correct, "totalCount": total, "score": score })))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn student_names_and_usernames_are_validated() {
        assert!(clean_name("Ali").is_ok());
        assert!(clean_name("A").is_err());
        assert_eq!(clean_username(&Some("@Ali.Karimov".into())).unwrap(), Some("ali.karimov".into()));
        assert!(clean_username(&Some("has space".into())).is_err());
        assert!(clean_username(&Some("".into())).unwrap().is_none());
    }
    #[test]
    fn due_dates_are_parsed_and_bounded() {
        assert!(parse_due(&None).unwrap().is_none());
        assert!(parse_due(&Some("not-a-date".into())).is_err());
        assert!(parse_due(&Some("2999-01-01T00:00:00Z".into())).is_err());
        // Relative to now: the accepted date must stay inside the one-year window.
        let soon = (Utc::now() + Duration::days(30)).to_rfc3339();
        assert!(parse_due(&Some(soon)).is_ok());
        let too_far = (Utc::now() + Duration::days(400)).to_rfc3339();
        assert!(parse_due(&Some(too_far)).is_err());
    }
}
