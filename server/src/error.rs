use axum::{http::StatusCode, response::{IntoResponse, Response}, Json};
use serde::Serialize;
use std::collections::HashMap;

#[derive(Debug, Serialize)]
pub struct ErrorEnvelope {
    pub error: ErrorBody,
}
#[derive(Debug, Serialize)]
pub struct ErrorBody {
    pub code: &'static str,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fields: Option<HashMap<String, String>>,
}

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("invalid request")]
    Validation(String),
    #[error("authentication required")]
    Unauthorized,
    #[error("forbidden")]
    Forbidden,
    #[error("not found")]
    NotFound,
    #[error("conflict")]
    Conflict(String),
    #[error("rate limited")]
    RateLimited,
    #[error("service unavailable")]
    Unavailable,
    #[error("service unavailable: {0}")]
    ServiceUnavailable(String),
    #[error("internal server error")]
    Internal(#[from] anyhow::Error),
    #[error("database operation failed")]
    Database(#[from] sqlx::Error),
}

/// A stable, locale-independent error code for every user-facing message the
/// server can return. The message stays in English for API consumers that do
/// not read `code`; the web client translates `code` into the interface
/// language, so error text follows the user's locale too.
pub fn code_for_message(message: &str) -> Option<&'static str> {
    Some(match message {
        "A question has invalid text or options." => "question_invalid",
        "An account with this email already exists." => "email_taken",
        "Another student already uses that username." => "student_username_taken",
        "Answer must be a short text, number, or list of option IDs." => "answer_invalid",
        "Answer options must be 1–100 characters." => "options_invalid",
        "Auto mode is not available for a finished room." => "auto_unavailable",
        "Avatar must use a valid public HTTPS image URL." => "avatar_url_invalid",
        "Category filter is too long." => "category_filter_too_long",
        "Choice questions need at least two options." => "choice_too_few_options",
        "Choose a friendly nickname that is not “Host”." => "nickname_unfriendly",
        "Choose a new password that is different from your current one." => "password_same_as_current",
        "Choose a non-empty image to upload." => "image_empty",
        "Choose a password with at least 10 characters that is not commonly used." => "password_weak",
        "Choose a supported category." => "category_unsupported",
        "Choose a supported quiz language." => "language_unsupported",
        "Choose a valid due date." => "due_date_invalid",
        "Choose a valid quiz before creating a room." => "quiz_invalid",
        "Choose an image to upload." => "image_missing",
        "Choose one correct answer from the listed options." => "answer_required",
        "Choose one of the available avatars." => "avatar_invalid",
        "Choose one of the available room themes." => "theme_invalid",
        "Choose one or more correct options." => "multi_answer_required",
        "Choose students from your class list." => "students_invalid",
        "Choose your name from the class list." => "classwork_student_invalid",
        "Could not reach image storage right now. Please try again." => "image_storage_unreachable",
        "Could not read the uploaded image. Maximum file size is 10 MB." => "image_unreadable",
        "Current password is incorrect." => "current_password_incorrect",
        "Display name must be 2–40 characters." => "display_name_invalid",
        "Enter a valid email address." => "email_invalid",
        "Enter your current password to change your email address." => "email_change_password_required",
        "Enter your current password." => "current_password_required",
        "Give this assignment a short title." => "assignment_title_invalid",
        "Image questions need an uploaded image or a valid public HTTPS image URL." => "question_image_required",
        "Image storage rejected the upload. Check IMGBB_API_KEY and try again." => "image_storage_rejected",
        "Image storage returned an unexpected response. Please try again." => "image_storage_bad_response",
        "Image storage returned an unsupported URL." => "image_storage_unsupported_url",
        "Image uploads are not configured on the server yet. Add IMGBB_API_KEY in the Space settings." => "image_uploads_not_configured",
        "Images must be 10 MB or smaller." => "image_too_large",
        "Invalid or oversized image upload. Maximum file size is 10 MB." => "image_upload_invalid",
        "Invalid pagination cursor." => "cursor_invalid",
        "Nickname must be 2–20 characters and cannot contain control characters." => "nickname_invalid",
        "Number questions need a valid numeric answer." => "number_answer_invalid",
        "Provide a display name, email address, or avatar to update." => "profile_nothing_to_update",
        "Question image thumbnails must use a valid public HTTPS image URL." => "question_thumb_url_invalid",
        "Question images must use a valid public HTTPS image URL." => "question_image_url_invalid",
        "Question settings are outside allowed limits." => "question_settings_invalid",
        "Quiz content is outside allowed limits." => "quiz_content_invalid",
        "Quiz cover images must use a valid public HTTPS image URL." => "cover_url_invalid",
        "Quiz cover thumbnails must use a valid public HTTPS image URL." => "cover_thumb_url_invalid",
        "Quiz title, description, or question count is outside allowed limits." => "quiz_limits_invalid",
        "Search text is too long." => "search_too_long",
        "Share a location or an address to save it." => "location_missing",
        "Student name must be 2–60 characters." => "student_name_invalid",
        "That nickname is already in this room. Try a small variation." => "nickname_taken",
        "That reaction is not available." => "reaction_unavailable",
        "The due date must be within the next year." => "due_date_too_far",
        "The game is not paused." => "game_not_paused",
        "The game needs at least one player and an open lobby." => "game_cannot_start",
        "The most recently signed-in device cannot remove other devices. Sign in from another device or sign out from this one first." => "device_most_recent_protected",
        "The next question is not ready yet." => "next_not_ready",
        "The question is closed." => "question_closed",
        "There is no open question to skip." => "skip_unavailable",
        "This game cannot be paused right now." => "pause_unavailable",
        "This room has reached its 200-player limit." => "room_full",
        "This room is no longer accepting players." => "room_closed_for_players",
        "This session already hosts an active room." => "host_session_busy",
        "Time is up for this question." => "question_time_up",
        "True or false questions need exactly two choices." => "true_false_needs_two",
        "Type-answer questions need one or more accepted answers." => "type_answer_needs_answers",
        "Username may use 2–40 letters, numbers, dots, dashes, or underscores." => "student_username_invalid",
        "You cannot sign out the device you are using right now." => "device_current_protected",
        "You have reached the 500-assignment limit." => "assignment_limit",
        "You have reached the 500-student class list limit." => "student_limit",
        "Your answer has already been received." => "answer_already_received",
        // Room lifecycle reasons sent as `room:closed` reasons.
        "Room closed: no players joined in time." => "room_closed_no_players",
        "Room closed: the game was not started in time." => "room_closed_not_started",
        "Room closed: the host did not reconnect." => "room_closed_host_left",
        "The host removed you from this room." => "removed_by_host",
        "The host ended this game." => "host_ended_game",
        "This game has ended." => "game_ended",
        "This session was resumed in another tab." => "session_replaced",
        _ => return None,
    })
}

impl AppError {
    /// Returns the HTTP status, stable code and English fallback message.
    pub fn parts(&self) -> (StatusCode, &'static str, String) {
        match self {
            Self::Validation(message) => (StatusCode::UNPROCESSABLE_ENTITY, code_for_message(message).unwrap_or("validation_error"), message.clone()),
            Self::Unauthorized => (StatusCode::UNAUTHORIZED, "unauthorized", "Please sign in to continue.".into()),
            Self::Forbidden => (StatusCode::FORBIDDEN, "forbidden", "You do not have permission to do that.".into()),
            Self::NotFound => (StatusCode::NOT_FOUND, "not_found", "That item could not be found.".into()),
            Self::Conflict(message) => (StatusCode::CONFLICT, code_for_message(message).unwrap_or("conflict"), message.clone()),
            Self::RateLimited => (StatusCode::TOO_MANY_REQUESTS, "rate_limited", "Too many attempts. Please wait a moment and try again.".into()),
            Self::Unavailable => (StatusCode::SERVICE_UNAVAILABLE, "unavailable", "The game service is temporarily unavailable.".into()),
            Self::ServiceUnavailable(message) => (StatusCode::SERVICE_UNAVAILABLE, code_for_message(message).unwrap_or("unavailable"), message.clone()),
            Self::Internal(error) => {
                tracing::error!(error = %error, "request failed");
                (StatusCode::INTERNAL_SERVER_ERROR, "internal_error", "The request could not be completed.".into())
            }
            Self::Database(error) => {
                tracing::error!(error = %error, "database operation failed");
                (StatusCode::INTERNAL_SERVER_ERROR, "internal_error", "The request could not be completed.".into())
            }
        }
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, code, message) = self.parts();
        (status, Json(ErrorEnvelope { error: ErrorBody { code, message, fields: None } })).into_response()
    }
}

pub type AppResult<T> = Result<T, AppError>;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_server_message_has_a_distinct_snake_case_code() {
        let mut seen = std::collections::HashSet::new();
        for message in [
            "A question has invalid text or options.",
            "An account with this email already exists.",
            "Choose a password with at least 10 characters that is not commonly used.",
            "That nickname is already in this room. Try a small variation.",
            "You cannot sign out the device you are using right now.",
        ] {
            let code = code_for_message(message).expect("code");
            assert!(code.chars().all(|c| c.is_ascii_lowercase() || c == '_'), "{code}");
            assert!(seen.insert(code), "duplicate code {code}");
        }
        assert!(code_for_message("Some brand new message.").is_none());
    }
}
