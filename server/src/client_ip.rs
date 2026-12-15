use axum::extract::ConnectInfo;
use hmac::{Hmac, Mac};
use http::{request::Parts, HeaderMap};
use sha2::Sha256;
use std::net::{IpAddr, SocketAddr};

pub fn peer_address(parts: &Parts) -> Option<IpAddr> {
    parts.extensions.get::<ConnectInfo<SocketAddr>>().map(|info| info.0.ip())
}

pub fn request_address(headers: &HeaderMap, peer: Option<IpAddr>, trust_proxy_headers: bool) -> Option<IpAddr> {
    let forwarded = trust_proxy_headers.then(|| {
        headers.get("cf-connecting-ip")
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.trim().parse::<IpAddr>().ok())
    }).flatten();
    forwarded.or(peer)
}

pub fn hash_address(address: Option<IpAddr>, secret: &[u8]) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret).expect("HMAC accepts keys of any size");
    mac.update(b"quizblast:client-ip:v1\0");
    mac.update(address.map(|value| value.to_string()).unwrap_or_else(|| "unknown".to_owned()).as_bytes());
    hex::encode(mac.finalize().into_bytes())
}

pub fn hash_session_id(session_id: &str, secret: &[u8]) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret).expect("HMAC accepts keys of any size");
    mac.update(b"quizblast:host-session:v1\0");
    mac.update(session_id.as_bytes());
    hex::encode(mac.finalize().into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[test]
    fn forwarded_ip_is_ignored_unless_proxy_trust_is_enabled() {
        let mut headers = HeaderMap::new();
        headers.insert("cf-connecting-ip", HeaderValue::from_static("203.0.113.10"));
        let peer = Some("192.0.2.2".parse().unwrap());
        assert_eq!(request_address(&headers, peer, false), peer);
        assert_eq!(request_address(&headers, peer, true), Some("203.0.113.10".parse().unwrap()));
    }

    #[test]
    fn malformed_forwarded_values_fall_back_to_peer() {
        let mut headers = HeaderMap::new();
        headers.insert("cf-connecting-ip", HeaderValue::from_static("203.0.113.10, 192.0.2.2"));
        let peer = Some("192.0.2.2".parse().unwrap());
        assert_eq!(request_address(&headers, peer, true), peer);
    }

    #[test]
    fn x_forwarded_for_is_never_trusted() {
        let mut headers = HeaderMap::new();
        headers.insert("x-forwarded-for", HeaderValue::from_static("203.0.113.10"));
        let peer = Some("192.0.2.2".parse().unwrap());
        assert_eq!(request_address(&headers, peer, true), peer);
    }

    #[test]
    fn ip_hashes_are_stable_and_secret_bound() {
        let address = Some("203.0.113.10".parse().unwrap());
        assert_eq!(hash_address(address, b"first-secret"), hash_address(address, b"first-secret"));
        assert_ne!(hash_address(address, b"first-secret"), hash_address(address, b"other-secret"));
        assert_ne!(hash_address(address, b"first-secret"), hash_address(Some("203.0.113.11".parse().unwrap()), b"first-secret"));
    }

    #[test]
    fn session_hashes_are_stable_secret_bound_and_domain_separated() {
        let session_id = "127.0.0.1";
        let hash = hash_session_id(session_id, b"first-secret");
        assert_eq!(hash, hash_session_id(session_id, b"first-secret"));
        assert_ne!(hash, hash_session_id(session_id, b"other-secret"));
        assert_ne!(hash, hash_address(Some(session_id.parse().unwrap()), b"first-secret"));
    }
}
