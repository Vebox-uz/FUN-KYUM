//! Interface-language packs.
//!
//! The browser bundle ships English only. Every other interface locale is a
//! JSON pack served from here (`GET /api/v1/locales/:locale`, plus the list at
//! `GET /api/v1/locales`), so a visitor downloads extra languages only when
//! they pick one. Packs are compiled into the API binary and carry a content
//! ETag, which lets the client cache them on the device indefinitely and
//! revalidate with `If-None-Match`.

use axum::{
    extract::Path,
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
};
use sha2::{Digest, Sha256};

use crate::error::AppError;

/// Locale id → embedded pack. English is the bundle language and has no pack.
pub const PACKS: [(&str, &str); 6] = [
    ("de", include_str!("../locales/de.json")),
    ("es", include_str!("../locales/es.json")),
    ("fr", include_str!("../locales/fr.json")),
    ("pt", include_str!("../locales/pt.json")),
    ("ru", include_str!("../locales/ru.json")),
    ("uz", include_str!("../locales/uz.json")),
];

/// Locale id → strong ETag (hex sha256 of the pack body).
fn pack_etag(body: &str) -> String {
    let digest = Sha256::digest(body.as_bytes());
    format!("\"{}\"", digest.iter().map(|byte| format!("{byte:02x}")).collect::<String>())
}

fn find_pack(locale: &str) -> Option<&'static str> {
    let wanted = locale.trim().to_ascii_lowercase();
    if wanted.is_empty() || wanted.len() > 12 {
        return None;
    }
    PACKS.iter().find(|(id, _)| *id == wanted).map(|(_, body)| *body)
}

/// `GET /api/v1/locales` — the interface languages the client may download.
pub async fn list_locales() -> Response {
    let mut body = String::from("{\"items\":[");
    for (index, (id, pack)) in PACKS.iter().enumerate() {
        if index > 0 {
            body.push(',');
        }
        // The pack body already contains `"id":"<locale>"`; reuse its byte length
        // and ETag so clients can size and validate a download up front.
        body.push_str(&format!(
            "{{\"id\":\"{id}\",\"bytes\":{},\"etag\":{}}}",
            pack.len(),
            serde_json::to_string(&pack_etag(pack)).unwrap_or_else(|_| "\"\"".into())
        ));
    }
    body.push_str("],\"english\":\"en\"}");
    let mut response = (StatusCode::OK, body).into_response();
    response.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_static("application/json; charset=utf-8"));
    response.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("public, max-age=600"));
    response
}

/// `GET /api/v1/locales/:locale` — one interface-language pack.
pub async fn get_locale(Path(locale): Path<String>, headers: HeaderMap) -> Result<Response, AppError> {
    let body = find_pack(&locale).ok_or(AppError::NotFound)?;
    let etag = pack_etag(body);
    let if_none_match = headers
        .get(header::IF_NONE_MATCH)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    let matches = if_none_match
        .split(',')
        .map(|candidate| candidate.trim().trim_start_matches("W/"))
        .any(|candidate| candidate == etag || candidate == "*");
    let mut response = if matches {
        StatusCode::NOT_MODIFIED.into_response()
    } else {
        let mut response = (StatusCode::OK, body).into_response();
        response.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_static("application/json; charset=utf-8"));
        response
    };
    let response_headers = response.headers_mut();
    if let Ok(value) = HeaderValue::from_str(&etag) {
        response_headers.insert(header::ETAG, value);
    }
    response_headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("public, max-age=31536000, immutable"));
    response_headers.insert(header::VARY, HeaderValue::from_static("accept-encoding"));
    Ok(response)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_pack_is_valid_json_and_unique() {
        let mut seen = std::collections::HashSet::new();
        for (id, body) in PACKS {
            assert!(seen.insert(id), "duplicate locale {id}");
            let parsed: serde_json::Value = serde_json::from_str(body).expect("valid locale JSON");
            assert_eq!(parsed["id"], serde_json::json!(id));
            assert!(parsed["messages"].as_object().is_some_and(|map| !map.is_empty()), "{id} messages");
            assert!(parsed["strings"].as_object().is_some_and(|map| map.len() > 500), "{id} strings");
        }
        assert!(find_pack("uz").is_some());
        assert!(find_pack("UZ").is_some());
        assert!(find_pack("en").is_none());
        assert!(find_pack("../uz").is_none());
    }

    #[test]
    fn packs_are_not_served_as_english() {
        assert!(PACKS.iter().all(|(id, _)| *id != "en"));
        assert_eq!(PACKS.len(), 6);
        assert_eq!(find_pack("ru").map(str::len), Some(PACKS.iter().find(|(id, _)| *id == "ru").unwrap().1.len()));
    }
}
