use axum::{extract::{Multipart, State}, Json};
use image::{imageops::FilterType, ImageFormat};
use serde::Serialize;
use sha2::{Digest, Sha256};
use sqlx::Row;
use std::io::Cursor;
use crate::{auth::AuthUser, error::{AppError, AppResult}, AppState};

#[derive(Serialize)]#[serde(rename_all = "camelCase")]pub struct UploadResult { url: String, width: u32, height: u32 }
#[derive(serde::Deserialize)]struct ImgBBResponse { data: ImgBBData }
#[derive(serde::Deserialize)]struct ImgBBData { url: String, width: String, height: String }

pub async fn upload(State(state): State<AppState>, user: AuthUser, mut multipart: Multipart) -> AppResult<Json<UploadResult>> {
    state.limits.check(&format!("image:{}", user.id), 12, std::time::Duration::from_secs(3600)).await?;
    let key = state.config.imgbb_api_key.as_ref().ok_or(AppError::Unavailable)?;
    let mut bytes = None;
    while let Some(field) = multipart.next_field().await.map_err(|_| AppError::Validation("Invalid multipart upload.".into()))? {
        if field.name() != Some("image") { continue; }
        let field_bytes = field.bytes().await.map_err(|_| AppError::Validation("Could not read the image.".into()))?;
        if field_bytes.len() > 3 * 1024 * 1024 { return Err(AppError::Validation("Images must be under 3 MB after compression.".into())); }
        bytes = Some(field_bytes.to_vec());
        break;
    }
    let input = bytes.ok_or_else(|| AppError::Validation("Choose an image to upload.".into()))?;
    let allowed_magic = input.starts_with(&[0xFF,0xD8,0xFF]) || input.starts_with(b"\x89PNG\r\n\x1a\n") || input.starts_with(b"RIFF") && input.get(8..12).map(|bytes| bytes == b"WEBP").unwrap_or(false);
    if !allowed_magic { return Err(AppError::Validation("Use JPEG, PNG or WebP. SVG and unsupported image formats are not accepted.".into())); }
    let decoded = image::load_from_memory(&input).map_err(|_| AppError::Validation("The uploaded image is invalid.".into()))?;
    let (width, height) = (decoded.width(), decoded.height());
    if width == 0 || height == 0 || width > 4096 || height > 4096 { return Err(AppError::Validation("Image dimensions must be at most 4096 by 4096 pixels.".into())); }
    let image = decoded.resize(1920, 1920, FilterType::Lanczos3).to_rgb8();
    let dims = (image.width(), image.height());
    let mut sanitized = Cursor::new(Vec::new());
    image::DynamicImage::ImageRgb8(image).write_to(&mut sanitized, ImageFormat::Jpeg).map_err(|_| AppError::Internal(anyhow::anyhow!("image encoder failed")))?;
    let output = sanitized.into_inner();
    if output.len() > 3 * 1024 * 1024 { return Err(AppError::Validation("Compressed image is too large.".into())); }
    let content_hash = Sha256::digest(&output).to_vec();
    let day_count: i64 = sqlx::query("SELECT count(*) AS count FROM image_assets WHERE user_id=$1 AND created_at >= date_trunc('day', now())").bind(user.id).fetch_one(&state.pool).await?.try_get("count")?;
    if day_count >= 30 { return Err(AppError::RateLimited); }
    if let Some(existing) = sqlx::query("SELECT url,width,height FROM image_assets WHERE user_id=$1 AND content_hash=$2").bind(user.id).bind(&content_hash).fetch_optional(&state.pool).await? {
        return Ok(Json(UploadResult { url: existing.try_get("url")?, width: existing.try_get::<i32,_>("width")? as u32, height: existing.try_get::<i32,_>("height")? as u32 }));
    }
    let part = reqwest::multipart::Part::bytes(output.clone()).file_name("quiz-image.jpg").mime_str("image/jpeg").map_err(|_| AppError::Internal(anyhow::anyhow!("invalid multipart content type")))?;
    let form = reqwest::multipart::Form::new().part("image", part);
    let response = reqwest::Client::new().post("https://api.imgbb.com/1/upload").query(&[("key", key)]).multipart(form).timeout(std::time::Duration::from_secs(18)).send().await.map_err(|_| AppError::Unavailable)?;
    if !response.status().is_success() { return Err(AppError::Unavailable); }
    let result: ImgBBResponse = response.json().await.map_err(|_| AppError::Unavailable)?;
    if !result.data.url.starts_with("https://i.ibb.co/") && !result.data.url.starts_with("https://ibb.co/") { return Err(AppError::Unavailable); }
    let width = result.data.width.parse().unwrap_or(dims.0) as u32;
    let height = result.data.height.parse().unwrap_or(dims.1) as u32;
    sqlx::query("INSERT INTO image_assets(user_id,content_hash,url,width,height,bytes) VALUES($1,$2,$3,$4,$5,$6)")
        .bind(user.id).bind(content_hash).bind(&result.data.url).bind(width as i32).bind(height as i32).bind(output.len() as i32).execute(&state.pool).await?;
    Ok(Json(UploadResult { url: result.data.url, width, height }))
}
