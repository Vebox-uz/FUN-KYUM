use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;
use validator::Validate;

#[derive(Debug, Clone, Serialize, Deserialize, Validate)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QuizDraft {
    #[validate(length(min = 4, max = 90))]
    pub title: String,
    #[validate(length(max = 280))]
    pub description: String,
    #[validate(length(min = 2, max = 60))]
    pub category: String,
    pub difficulty: Difficulty,
    pub visibility: Visibility,
    #[serde(default = "default_background")]
    #[validate(length(min = 2, max = 24))]
    pub background: String,
    #[serde(default = "default_language")]
    #[validate(length(min = 2, max = 5))]
    pub language: String,
    #[serde(default)]
    pub cover_image_url: Option<String>,
    #[serde(default)]
    pub cover_thumb_url: Option<String>,
    #[validate(length(min = 1, max = 50))]
    pub questions: Vec<QuestionDraft>,
}

fn default_background() -> String { "orbit".to_owned() }
fn default_language() -> String { "en".to_owned() }

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]#[serde(rename_all = "lowercase")]
pub enum Difficulty { Easy, Medium, Hard, Expert }
impl Difficulty { pub fn as_str(&self) -> &'static str { match self { Self::Easy => "easy", Self::Medium => "medium", Self::Hard => "hard", Self::Expert => "expert" } } }
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]#[serde(rename_all = "lowercase")]
pub enum Visibility { Private, Unlisted, Public }
impl Visibility { pub fn as_str(&self) -> &'static str { match self { Self::Private => "private", Self::Unlisted => "unlisted", Self::Public => "public" } } }
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]#[serde(rename_all = "snake_case")]
pub enum QuestionType { MultipleChoice, MultiSelect, TrueFalse, TypeAnswer, NumberGuess, Image }
impl QuestionType { pub fn as_str(&self) -> &'static str { match self { Self::MultipleChoice => "multiple_choice", Self::MultiSelect => "multi_select", Self::TrueFalse => "true_false", Self::TypeAnswer => "type_answer", Self::NumberGuess => "number_guess", Self::Image => "image" } } }
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]#[serde(rename_all = "lowercase")]
pub enum Points { Standard, Double, None }
impl Points { pub fn as_str(&self) -> &'static str { match self { Self::Standard => "standard", Self::Double => "double", Self::None => "none" } } }

#[derive(Debug, Clone, Serialize, Deserialize, Validate)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QuestionDraft {
    pub id: Option<Uuid>,
    #[serde(rename = "type")]
    pub kind: QuestionType,
    #[validate(length(min = 4, max = 240))]
    pub prompt: String,
    #[serde(default)]
    pub options: Vec<QuestionOption>,
    pub answer: Value,
    #[serde(default)]
    pub accepted_answers: Vec<String>,
    #[serde(default)]
    pub tolerance: f64,
    #[serde(default = "default_timer")]
    pub timer_seconds: i16,
    #[serde(default)]
    pub points: Points,
    #[serde(default)]
    pub explanation: String,
    #[serde(default)]
    pub image_url: Option<String>,
    #[serde(default)]
    pub image_thumb_url: Option<String>,
}
fn default_timer() -> i16 { 20 }
impl Default for Points { fn default() -> Self { Self::Standard } }
#[derive(Debug, Clone, Serialize, Deserialize, Validate)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QuestionOption {
    pub id: String,
    #[validate(length(min = 1, max = 100))]
    pub text: String,
    pub shape: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuizOwner {
    pub id: String,
    pub name: String,
    pub verified: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar_url: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub demo: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuizQuestion {
    pub id: Uuid,
    #[serde(rename = "type")]
    pub kind: String,
    pub prompt: String,
    pub options: Vec<QuestionOption>,
    pub answer: Value,
    pub accepted_answers: Vec<String>,
    pub tolerance: f64,
    pub timer_seconds: i16,
    pub points: String,
    pub explanation: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image_thumb_url: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Quiz {
    pub id: Uuid,
    pub title: String,
    pub description: String,
    pub category: String,
    pub difficulty: String,
    pub visibility: String,
    pub questions: Vec<QuizQuestion>,
    pub question_count: i64,
    pub like_count: i64,
    pub play_count: i64,
    pub liked: bool,
    pub owner: QuizOwner,
    pub updated_at: DateTime<Utc>,
    pub background: String,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover_image_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover_thumb_url: Option<String>,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct User {
    pub id: Uuid,
    pub display_name: String,
    pub email: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub avatar_url: Option<String>,
}
#[derive(Debug, sqlx::FromRow)]
pub struct UserRow {
    pub id: Uuid,
    pub display_name: String,
    pub email: String,
    pub avatar_url: Option<String>,
    pub password_hash: String,
    pub verified: bool,
    pub failed_login_attempts: i32,
    pub locked_until: Option<DateTime<Utc>>,
    pub token_version: i32,
}
impl From<UserRow> for User {
    fn from(row: UserRow) -> Self {
        Self { id: row.id, display_name: row.display_name, email: row.email, avatar_url: row.avatar_url }
    }
}

pub fn clean_opt_url(value: &Option<String>) -> Option<String> {
    value.as_deref().map(str::trim).filter(|raw| !raw.is_empty()).map(str::to_owned)
}

fn is_public_ipv4(ip: std::net::Ipv4Addr) -> bool {
    let octets = ip.octets();
    let is_cgnat = octets[0] == 100 && (octets[1] & 0xc0) == 64;
    let is_benchmark = octets[0] == 198 && (octets[1] == 18 || octets[1] == 19);
    let is_reserved = octets[0] >= 240;
    let is_this_net = octets[0] == 0;
    !(ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || ip.is_broadcast()
        || ip.is_documentation()
        || ip.is_unspecified()
        || ip.is_multicast()
        || is_cgnat
        || is_benchmark
        || is_reserved
        || is_this_net)
}

fn is_public_ipv6(ip: std::net::Ipv6Addr) -> bool {
    if let Some(mapped) = ip.to_ipv4_mapped() {
        return is_public_ipv4(mapped);
    }
    let segments = ip.segments();
    let is_unique_local = (segments[0] & 0xfe00) == 0xfc00;
    let is_unicast_link_local = (segments[0] & 0xffc0) == 0xfe80;
    let is_site_local = (segments[0] & 0xffc0) == 0xfec0;
    let is_documentation = segments[0] == 0x2001 && segments[1] == 0x0db8;
    let is_discard = segments[0] == 0x0100 && segments[1] == 0 && segments[2] == 0 && segments[3] == 0;
    !(ip.is_loopback()
        || ip.is_unspecified()
        || ip.is_multicast()
        || is_unique_local
        || is_unicast_link_local
        || is_site_local
        || is_documentation
        || is_discard)
}

pub fn is_safe_image_url(raw: &str) -> bool {
    if raw.len() > 2048
        || raw.is_empty()
        || raw
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || matches!(c, '"' | '\'' | '<' | '>' | '`' | '\\'))
    {
        return false;
    }
    let Ok(parsed) = url::Url::parse(raw) else { return false; };
    if parsed.scheme() != "https"
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.port().is_some()
        || (parsed.path().len() <= 1 && parsed.query().is_none())
    {
        return false;
    }
    match parsed.host() {
        Some(url::Host::Domain(domain)) => {
            let lower = domain.to_ascii_lowercase();
            lower.contains('.')
                && !lower.starts_with('.')
                && !lower.ends_with('.')
                && !lower.contains("..")
                && lower != "localhost"
                && !lower.ends_with(".localhost")
                && !lower.ends_with(".local")
                && !lower.ends_with(".internal")
                && !lower.ends_with(".localdomain")
                && !lower.ends_with(".home.arpa")
        }
        Some(url::Host::Ipv4(ip)) => is_public_ipv4(ip),
        Some(url::Host::Ipv6(ip)) => is_public_ipv6(ip),
        None => false,
    }
}

pub fn is_imgbb_url(raw: &str) -> bool {
    if raw.len() > 512 || !is_safe_image_url(raw) {
        return false;
    }
    let Ok(parsed) = url::Url::parse(raw) else { return false; };
    matches!(parsed.host_str(), Some("i.ibb.co" | "ibb.co")) && parsed.path().len() > 1
}
