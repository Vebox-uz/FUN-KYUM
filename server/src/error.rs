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

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, code, message) = match self {
            Self::Validation(message) => (StatusCode::UNPROCESSABLE_ENTITY, "validation_error", message),
            Self::Unauthorized => (StatusCode::UNAUTHORIZED, "unauthorized", "Please sign in to continue.".into()),
            Self::Forbidden => (StatusCode::FORBIDDEN, "forbidden", "You do not have permission to do that.".into()),
            Self::NotFound => (StatusCode::NOT_FOUND, "not_found", "That item could not be found.".into()),
            Self::Conflict(message) => (StatusCode::CONFLICT, "conflict", message),
            Self::RateLimited => (StatusCode::TOO_MANY_REQUESTS, "rate_limited", "Too many attempts. Please wait a moment and try again.".into()),
            Self::Unavailable => (StatusCode::SERVICE_UNAVAILABLE, "unavailable", "The game service is temporarily unavailable.".into()),
            Self::ServiceUnavailable(message) => (StatusCode::SERVICE_UNAVAILABLE, "unavailable", message),
            Self::Internal(error) => {
                tracing::error!(error = %error, "request failed");
                (StatusCode::INTERNAL_SERVER_ERROR, "internal_error", "The request could not be completed.".into())
            }
            Self::Database(error) => {
                tracing::error!(error = %error, "database operation failed");
                (StatusCode::INTERNAL_SERVER_ERROR, "internal_error", "The request could not be completed.".into())
            }
        };
        (status, Json(ErrorEnvelope { error: ErrorBody { code, message, fields: None } })).into_response()
    }
}

pub type AppResult<T> = Result<T, AppError>;
