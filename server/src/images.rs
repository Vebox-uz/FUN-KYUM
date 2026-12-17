use axum::{extract::{Multipart, State}, Json};
use image::{
    codecs::{jpeg::JpegEncoder, webp::WebPEncoder},
    imageops::FilterType,
    DynamicImage, ImageDecoder, ImageFormat, ImageReader, Limits, Rgb, RgbImage,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::Row;
use std::{io::Cursor, time::Duration};
use crate::{auth::AuthUser, error::{AppError, AppResult}, models::is_safe_image_url, AppState};

const MAX_UPLOAD_BYTES: usize = 10 * 1024 * 1024;
const MAX_OUTPUT_BYTES: usize = 2 * 1024 * 1024;
const MAX_SOURCE_DIMENSION: u32 = 6144;
const MAX_SOURCE_PIXELS: u64 = 25_000_000;
const MAX_DECODE_ALLOC_BYTES: u64 = 128 * 1024 * 1024;
const MAX_LOSSLESS_WEBP_PIXELS: u64 = 1_048_576;
const HOURLY_UPLOAD_LIMIT: usize = 60;
const DAILY_UPLOAD_LIMIT: i64 = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImageKind {
    Avatar,
    Cover,
    Question,
}

impl ImageKind {
    fn parse(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "avatar" => Self::Avatar,
            "cover" => Self::Cover,
            _ => Self::Question,
        }
    }

    fn as_str(self) -> &'static str {
        match self {
            Self::Avatar => "avatar",
            Self::Cover => "cover",
            Self::Question => "question",
        }
    }

    fn max_dimensions(self) -> (u32, u32) {
        match self {
            Self::Avatar => (384, 384),
            Self::Cover => (1280, 960),
            Self::Question => (1280, 1280),
        }
    }

    fn target_bytes(self) -> usize {
        match self {
            Self::Avatar => 48 * 1024,
            Self::Cover => 180 * 1024,
            Self::Question => 220 * 1024,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadResult {
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub medium_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thumb_url: Option<String>,
    pub width: u32,
    pub height: u32,
    pub bytes: usize,
    pub mime_type: String,
}

#[derive(Debug)]
struct OptimizedImage {
    bytes: Vec<u8>,
    width: u32,
    height: u32,
    mime_type: &'static str,
    extension: &'static str,
}

#[derive(Deserialize)]
struct ImgBBResponse {
    data: ImgBBData,
}

#[derive(Deserialize)]
struct ImgBBData {
    url: String,
    #[serde(default)]
    width: Option<serde_json::Value>,
    #[serde(default)]
    height: Option<serde_json::Value>,
    #[serde(default)]
    medium: Option<serde_json::Value>,
    #[serde(default)]
    thumb: Option<serde_json::Value>,
    #[serde(default)]
    delete_url: Option<String>,
}

pub async fn upload(State(state): State<AppState>, user: AuthUser, mut multipart: Multipart) -> AppResult<Json<UploadResult>> {
    state.limits.check(&format!("image:{}", user.id), HOURLY_UPLOAD_LIMIT, Duration::from_secs(3600)).await?;
    let key = state.config.imgbb_api_key.as_ref().ok_or_else(|| {
        AppError::ServiceUnavailable("Image uploads are not configured on the server yet. Add IMGBB_API_KEY in the Space settings.".into())
    })?;

    let mut image_bytes: Option<Vec<u8>> = None;
    let mut kind = ImageKind::Question;
    while let Some(field) = multipart.next_field().await.map_err(|_| {
        AppError::Validation("Invalid or oversized image upload. Maximum file size is 10 MB.".into())
    })? {
        match field.name() {
            Some("image") if image_bytes.is_none() => {
                let data = field.bytes().await.map_err(|_| {
                    AppError::Validation("Could not read the uploaded image. Maximum file size is 10 MB.".into())
                })?;
                if data.is_empty() {
                    return Err(AppError::Validation("Choose a non-empty image to upload.".into()));
                }
                if data.len() > MAX_UPLOAD_BYTES {
                    return Err(AppError::Validation("Images must be 10 MB or smaller.".into()));
                }
                image_bytes = Some(data.to_vec());
            }
            Some("kind") => {
                if let Ok(text) = field.text().await {
                    if text.len() <= 32 {
                        kind = ImageKind::parse(&text);
                    }
                }
            }
            _ => {}
        }
    }

    let input = image_bytes.ok_or_else(|| AppError::Validation("Choose an image to upload.".into()))?;
    let optimized = tokio::task::spawn_blocking(move || optimize_image_bytes(&input, kind))
        .await
        .map_err(|_| AppError::Internal(anyhow::anyhow!("image optimization task panicked")))?
        .map_err(AppError::Validation)?;

    let mut hasher = Sha256::new();
    hasher.update(kind.as_str().as_bytes());
    hasher.update([0_u8]);
    hasher.update(&optimized.bytes);
    let content_hash = hasher.finalize().to_vec();

    if let Some(existing) = sqlx::query(
        "SELECT url,medium_url,thumb_url,width,height,bytes,mime_type FROM image_assets WHERE user_id=$1 AND content_hash=$2",
    )
        .bind(user.id)
        .bind(&content_hash)
        .fetch_optional(&state.pool)
        .await?
    {
        return Ok(Json(UploadResult {
            url: existing.try_get("url")?,
            medium_url: existing.try_get("medium_url")?,
            thumb_url: existing.try_get("thumb_url")?,
            width: existing.try_get::<i32, _>("width")? as u32,
            height: existing.try_get::<i32, _>("height")? as u32,
            bytes: existing.try_get::<i32, _>("bytes")? as usize,
            mime_type: existing.try_get("mime_type")?,
        }));
    }

    let day_count: i64 = sqlx::query(
        "SELECT count(*) AS count FROM image_assets WHERE user_id=$1 AND created_at >= date_trunc('day', now())",
    )
        .bind(user.id)
        .fetch_one(&state.pool)
        .await?
        .try_get("count")?;
    if day_count >= DAILY_UPLOAD_LIMIT {
        return Err(AppError::RateLimited);
    }

    let filename = format!("quizblast-{}.{}", kind.as_str(), optimized.extension);
    let part = reqwest::multipart::Part::bytes(optimized.bytes.clone())
        .file_name(filename)
        .mime_str(optimized.mime_type)
        .map_err(|_| AppError::Internal(anyhow::anyhow!("invalid multipart content type")))?;
    let form = reqwest::multipart::Form::new().part("image", part);
    let response = state.http
        .post("https://api.imgbb.com/1/upload")
        .query(&[("key", key.as_str())])
        .multipart(form)
        .send()
        .await
        .map_err(|_| {
            tracing::warn!("imgbb upload network request failed");
            AppError::ServiceUnavailable("Could not reach image storage right now. Please try again.".into())
        })?;
    if !response.status().is_success() {
        tracing::warn!(status = %response.status(), "imgbb upload rejected");
        return Err(AppError::ServiceUnavailable("Image storage rejected the upload. Check IMGBB_API_KEY and try again.".into()));
    }
    let parsed: ImgBBResponse = response.json().await.map_err(|_| {
        tracing::warn!("imgbb upload returned unexpected JSON");
        AppError::ServiceUnavailable("Image storage returned an unexpected response. Please try again.".into())
    })?;

    let url = parsed.data.url.trim().to_owned();
    if !is_safe_image_url(&url) {
        tracing::warn!("imgbb returned a URL outside approved domains");
        return Err(AppError::ServiceUnavailable("Image storage returned an unsupported URL.".into()));
    }
    let medium_url = variant_url(parsed.data.medium.as_ref()).filter(|candidate| candidate != &url);
    let thumb_url = variant_url(parsed.data.thumb.as_ref()).filter(|candidate| candidate != &url);
    let delete_url = parsed.data.delete_url
        .as_deref()
        .map(str::trim)
        .filter(|candidate| candidate.starts_with("https://ibb.co/delete/") && candidate.len() <= 512)
        .map(str::to_owned);
    let width = parse_dimension(parsed.data.width.as_ref(), optimized.width);
    let height = parse_dimension(parsed.data.height.as_ref(), optimized.height);
    let stored_bytes = optimized.bytes.len();

    sqlx::query(
        "INSERT INTO image_assets(user_id,content_hash,url,width,height,bytes,kind,mime_type,medium_url,thumb_url,delete_url) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (user_id, content_hash) DO NOTHING",
    )
        .bind(user.id)
        .bind(content_hash)
        .bind(&url)
        .bind(width.min(4096) as i32)
        .bind(height.min(4096) as i32)
        .bind(stored_bytes as i32)
        .bind(kind.as_str())
        .bind(optimized.mime_type)
        .bind(&medium_url)
        .bind(&thumb_url)
        .bind(&delete_url)
        .execute(&state.pool)
        .await?;

    Ok(Json(UploadResult {
        url,
        medium_url,
        thumb_url,
        width,
        height,
        bytes: stored_bytes,
        mime_type: optimized.mime_type.to_owned(),
    }))
}

fn detect_format(input: &[u8]) -> Option<ImageFormat> {
    if input.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some(ImageFormat::Jpeg)
    } else if input.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some(ImageFormat::Png)
    } else if input.starts_with(b"RIFF") && input.get(8..12) == Some(b"WEBP") {
        Some(ImageFormat::WebP)
    } else {
        None
    }
}

fn optimize_image_bytes(input: &[u8], kind: ImageKind) -> Result<OptimizedImage, String> {
    let format = detect_format(input)
        .ok_or_else(|| "Use JPEG, PNG or WebP. SVG and unsupported image formats are not accepted.".to_owned())?;
    let mut reader = ImageReader::with_format(Cursor::new(input), format);
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_SOURCE_DIMENSION);
    limits.max_image_height = Some(MAX_SOURCE_DIMENSION);
    limits.max_alloc = Some(MAX_DECODE_ALLOC_BYTES);
    reader.limits(limits);

    let mut decoder = reader.into_decoder()
        .map_err(|_| "The uploaded image could not be decoded or exceeds 6144×6144 pixels.".to_owned())?;
    let (src_w, src_h) = decoder.dimensions();
    if src_w == 0 || src_h == 0 || u64::from(src_w) * u64::from(src_h) > MAX_SOURCE_PIXELS {
        return Err("Image dimensions must be at most 6144×6144 (25 megapixels).".to_owned());
    }
    let orientation = decoder.orientation().ok();
    let mut decoded = DynamicImage::from_decoder(decoder)
        .map_err(|_| "The uploaded image is invalid or corrupted.".to_owned())?;
    if let Some(orientation) = orientation {
        decoded.apply_orientation(orientation);
    }

    let (w, h) = (decoded.width(), decoded.height());
    let (max_w, max_h) = kind.max_dimensions();
    let resized = if kind == ImageKind::Avatar {
        let side = w.min(h).min(max_w);
        if w == side && h == side {
            decoded
        } else {
            decoded.resize_to_fill(side, side, FilterType::Lanczos3)
        }
    } else if w > max_w || h > max_h {
        decoded.resize(max_w, max_h, FilterType::Lanczos3)
    } else {
        decoded
    };

    let (out_w, out_h) = (resized.width(), resized.height());
    let rgba = resized.to_rgba8();
    let has_transparency = rgba.pixels().any(|pixel| pixel[3] < 250);
    let mut rgb = RgbImage::new(out_w, out_h);
    if has_transparency {
        // Composite transparent pixels over the app's warm cream surface (#fffdf7)
        // instead of dropping alpha straight to black.
        for (src, dst) in rgba.pixels().zip(rgb.pixels_mut()) {
            let a = u16::from(src[3]);
            let inv = 255 - a;
            let r = ((u16::from(src[0]) * a + 255 * inv + 127) / 255) as u8;
            let g = ((u16::from(src[1]) * a + 253 * inv + 127) / 255) as u8;
            let b = ((u16::from(src[2]) * a + 247 * inv + 127) / 255) as u8;
            *dst = Rgb([r, g, b]);
        }
    } else {
        for (src, dst) in rgba.pixels().zip(rgb.pixels_mut()) {
            *dst = Rgb([src[0], src[1], src[2]]);
        }
    }

    let target = kind.target_bytes();
    let rgb_dyn = DynamicImage::ImageRgb8(rgb);
    let mut best_jpeg: Vec<u8> = Vec::new();
    // Stay in the high-fidelity 74–84 JPEG range so images stay sharp while
    // trimming file size for slower connections.
    for quality in [84_u8, 78, 74] {
        let mut candidate = Vec::new();
        JpegEncoder::new_with_quality(&mut candidate, quality)
            .encode_image(&rgb_dyn)
            .map_err(|_| "Could not encode image as JPEG.".to_owned())?;
        best_jpeg = candidate;
        if best_jpeg.len() <= target {
            break;
        }
    }

    let mut output = best_jpeg;
    let mut mime_type = "image/jpeg";
    let mut extension = "jpg";

    // For diagrams, flat graphics, or transparent cutouts up to ~1 MP, check
    // pure-Rust lossless WebP: pick it whenever it beats JPEG in size (or stays
    // within +20% while preserving real transparency).
    if u64::from(out_w) * u64::from(out_h) <= MAX_LOSSLESS_WEBP_PIXELS {
        let mut webp_buf = Vec::new();
        let encoded = if has_transparency {
            rgba.write_with_encoder(WebPEncoder::new_lossless(&mut webp_buf))
        } else if let Some(raw_rgb) = rgb_dyn.as_rgb8() {
            raw_rgb.write_with_encoder(WebPEncoder::new_lossless(&mut webp_buf))
        } else {
            Ok(())
        };
        if encoded.is_ok() && !webp_buf.is_empty() && webp_buf.len() <= MAX_OUTPUT_BYTES {
            let prefer_webp = if has_transparency {
                webp_buf.len() <= output.len().saturating_add(output.len() / 5)
            } else {
                webp_buf.len() < output.len()
            };
            if prefer_webp {
                output = webp_buf;
                mime_type = "image/webp";
                extension = "webp";
            }
        }
    }

    if output.is_empty() || output.len() > MAX_OUTPUT_BYTES {
        return Err("Compressed image is still too large. Try a smaller image.".to_owned());
    }

    Ok(OptimizedImage { bytes: output, width: out_w, height: out_h, mime_type, extension })
}

fn variant_url(value: Option<&serde_json::Value>) -> Option<String> {
    let raw = value?.get("url")?.as_str()?.trim();
    is_safe_image_url(raw).then(|| raw.to_owned())
}

fn parse_dimension(value: Option<&serde_json::Value>, fallback: u32) -> u32 {
    match value {
        Some(serde_json::Value::Number(num)) => num.as_u64().and_then(|v| u32::try_from(v).ok()).filter(|&v| v > 0).unwrap_or(fallback),
        Some(serde_json::Value::String(text)) => text.parse::<u32>().ok().filter(|&v| v > 0).unwrap_or(fallback),
        _ => fallback,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgba, RgbaImage};

    fn encode_png(image: &RgbaImage) -> Vec<u8> {
        let mut cursor = Cursor::new(Vec::new());
        DynamicImage::ImageRgba8(image.clone()).write_to(&mut cursor, ImageFormat::Png).expect("encode png");
        cursor.into_inner()
    }

    #[test]
    fn detects_only_supported_raster_magic_bytes() {
        assert_eq!(detect_format(&[0xFF, 0xD8, 0xFF, 0xE0]), Some(ImageFormat::Jpeg));
        assert_eq!(detect_format(b"\x89PNG\r\n\x1a\nrest"), Some(ImageFormat::Png));
        assert_eq!(detect_format(b"RIFF1234WEBPdata"), Some(ImageFormat::WebP));
        assert_eq!(detect_format(b"<svg xmlns='http://www.w3.org/2000/svg'/>"), None);
    }

    #[test]
    fn optimizes_avatar_as_square_and_caps_question_dimensions_without_upscaling() {
        let wide = RgbaImage::from_fn(800, 400, |x, y| Rgba([(x % 256) as u8, (y % 256) as u8, 120, 255]));
        let avatar = optimize_image_bytes(&encode_png(&wide), ImageKind::Avatar).expect("avatar");
        assert_eq!((avatar.width, avatar.height), (384, 384));
        assert!(avatar.bytes.len() <= 48 * 1024);

        let huge = RgbaImage::from_fn(2000, 1000, |x, y| Rgba([(x % 200) as u8, (y % 200) as u8, 90, 255]));
        let question = optimize_image_bytes(&encode_png(&huge), ImageKind::Question).expect("question");
        assert_eq!((question.width, question.height), (1280, 640));

        let small = RgbaImage::from_pixel(320, 200, Rgba([40, 120, 100, 255]));
        let kept = optimize_image_bytes(&encode_png(&small), ImageKind::Question).expect("small");
        assert_eq!((kept.width, kept.height), (320, 200));
        assert_eq!(kept.mime_type, "image/webp");
    }

    #[test]
    fn handles_transparent_png_and_rejects_svg() {
        let transparent = RgbaImage::from_fn(120, 120, |x, y| {
            if (x + y) % 2 == 0 { Rgba([240, 90, 58, 255]) } else { Rgba([0, 0, 0, 0]) }
        });
        let result = optimize_image_bytes(&encode_png(&transparent), ImageKind::Cover).expect("transparent");
        assert_eq!((result.width, result.height), (120, 120));
        assert!(optimize_image_bytes(b"<svg/>", ImageKind::Question).is_err());
    }

    #[test]
    fn parses_imgbb_string_or_numeric_dimensions_and_variants() {
        let from_strings: ImgBBResponse = serde_json::from_str(
            r#"{"data":{"url":"https://i.ibb.co/abc/a.jpg","width":"1280","height":"720","medium":{"url":"https://i.ibb.co/med/a.jpg"},"thumb":{"url":"https://i.ibb.co/th/a.jpg"}}}"#,
        ).expect("string dims");
        assert_eq!(parse_dimension(from_strings.data.width.as_ref(), 1), 1280);
        assert_eq!(variant_url(from_strings.data.medium.as_ref()).as_deref(), Some("https://i.ibb.co/med/a.jpg"));

        let from_numbers: ImgBBResponse = serde_json::from_str(
            r#"{"data":{"url":"https://i.ibb.co/abc/b.webp","width":384,"height":384,"medium":[]}}"#,
        ).expect("numeric dims");
        assert_eq!(parse_dimension(from_numbers.data.height.as_ref(), 1), 384);
        assert!(variant_url(from_numbers.data.medium.as_ref()).is_none());
    }
}
