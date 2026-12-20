mod auth;
#[path = "../images.rs"]
mod images;
pub mod quizzes;
mod rooms;
use crate::{classroom, devices, locales};

use axum::{extract::DefaultBodyLimit, routing::{get, post}, Json, Router};
use serde_json::json;
use crate::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/health", get(|| async { Json(json!({"status":"ok"})) }))
        .route("/categories", get(quizzes::categories))
        .route("/locales", get(locales::list_locales))
        .route("/locales/:locale", get(locales::get_locale))
        .route("/auth/register", post(auth::register))
        .route("/auth/login", post(auth::login))
        .route("/auth/refresh", post(auth::refresh))
        .route("/auth/logout", post(auth::logout))
        .route("/me", get(auth::me).patch(auth::patch_me).delete(auth::delete_me))
        .route("/me/password", post(auth::change_password))
        .route("/me/logout-all", post(auth::logout_all))
        .route("/me/quizzes", get(quizzes::mine))
        .route("/me/likes", get(quizzes::liked))
        .route("/quizzes", get(quizzes::list).post(quizzes::create))
        .route("/quizzes/:id", get(quizzes::detail).put(quizzes::update).delete(quizzes::delete))
        .route("/quizzes/:id/duplicate", post(quizzes::duplicate))
        .route("/quizzes/:id/like", axum::routing::put(quizzes::like).delete(quizzes::unlike))
        .route("/quizzes/:id/play", post(quizzes::record_play))
        .route("/rooms/check", post(rooms::check))
        .route("/rooms/:pin/public", get(rooms::public_info))
        .route("/images", post(images::upload).layer(DefaultBodyLimit::max(10 * 1024 * 1024)))
        .route("/devices", get(devices::list_devices))
        .route("/devices/:id", axum::routing::delete(devices::revoke_device))
        .route("/devices/location", post(devices::update_location))
        .route("/devices/sign-out-others", post(devices::sign_out_others))
        .route("/notifications", get(devices::list_notifications))
        .route("/notifications/read-all", post(devices::mark_all_notifications_read))
        .route("/notifications/:id/read", post(devices::mark_notification_read))
        .route("/teacher/students", get(classroom::list_students).post(classroom::create_student))
        .route("/teacher/students/:id", axum::routing::patch(classroom::update_student).delete(classroom::delete_student))
        .route("/teacher/students/:id/activity", get(classroom::student_activity))
        .route("/teacher/assignments", get(classroom::list_assignments).post(classroom::create_assignment))
        .route("/teacher/assignments/:id", get(classroom::assignment_detail).patch(classroom::update_assignment).delete(classroom::delete_assignment))
        .route("/classwork/:token", get(classroom::public_assignment).post(classroom::submit_classwork))
}

pub async fn docs() -> axum::response::Html<&'static str> {
    axum::response::Html("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><title>QuizBlast API</title><body><h1>QuizBlast API v1</h1><p>Versioned JSON REST API: <code>/api/v1</code>.</p><p>Socket.IO endpoint: <code>/socket.io</code>. Events are documented in the repository's <code>docs/SOCKET_EVENTS.md</code>.</p><a href=\"/api/v1/health\">Health check</a></body></html>")
}
