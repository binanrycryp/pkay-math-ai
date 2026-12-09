//! Environment configuration. Secrets are never logged (Debug is redacted).

use std::env;
use std::fmt;
use std::path::PathBuf;

#[derive(Clone)]
pub struct Config {
    pub bind: String,
    pub jwt_secret: String,
    pub jwt_ttl_hours: i64,
    pub allow_dev_token: bool,
    pub allowed_origin: String,
    /// OpenAI-compatible base URL, e.g. https://api.openai.com/v1
    pub llm_base_url: String,
    pub llm_api_key: Option<String>,
    pub llm_model: String,
    pub llm_timeout_secs: u64,
    pub rag_data: PathBuf,
    pub rag_top_k: usize,
    pub rate_chat_per_min: u32,
    pub rate_tool_per_min: u32,
    pub max_message_chars: usize,
    pub max_image_bytes: usize,
}

fn var(key: &str, default: &str) -> String {
    env::var(key).unwrap_or_else(|_| default.to_string())
}

impl Config {
    pub fn from_env() -> Self {
        let api_key = env::var("OPENAI_API_KEY")
            .or_else(|_| env::var("LLM_API_KEY"))
            .ok()
            .filter(|k| !k.trim().is_empty());

        Self {
            bind: var("APP_BIND", "127.0.0.1:8080"),
            jwt_secret: env::var("JWT_SECRET").unwrap_or_else(|_| {
                // Dev-only fallback so `cargo run` works out of the box.
                tracing::warn!("JWT_SECRET not set - using an insecure development secret");
                "dev-only-insecure-secret-change-me".to_string()
            }),
            jwt_ttl_hours: var("JWT_TTL_HOURS", "24").parse().unwrap_or(24),
            allow_dev_token: var("ALLOW_DEV_TOKEN", "true") == "true",
            allowed_origin: var("ALLOWED_ORIGIN", "http://localhost:5173"),
            llm_base_url: var("OPENAI_BASE_URL", "https://api.openai.com/v1"),
            llm_api_key: api_key,
            llm_model: var("LLM_MODEL", "gpt-4o-mini"),
            llm_timeout_secs: var("LLM_TIMEOUT_SECS", "120").parse().unwrap_or(120),
            rag_data: PathBuf::from(var("RAG_DATA", "../data/rag/chunks.jsonl")),
            rag_top_k: var("RAG_TOP_K", "5").parse().unwrap_or(5),
            rate_chat_per_min: var("RATE_CHAT_PER_MIN", "20").parse().unwrap_or(20),
            rate_tool_per_min: var("RATE_TOOL_PER_MIN", "60").parse().unwrap_or(60),
            max_message_chars: var("MAX_MESSAGE_CHARS", "4000").parse().unwrap_or(4000),
            max_image_bytes: var("MAX_IMAGE_BYTES", "5242880").parse().unwrap_or(5_242_880),
        }
    }

    pub fn llm_mode(&self) -> &'static str {
        if self.llm_api_key.is_some() {
            "openai"
        } else {
            "demo"
        }
    }

    /// Origins allowed to call the API from a browser or a webview.
    ///
    /// `ALLOWED_ORIGIN` takes a comma-separated list (web app, admin, ...). The
    /// origins a Tauri shell presents are always added: Android uses
    /// `http://tauri.localhost`, iOS/macOS `tauri://localhost`.
    pub fn allowed_origins(&self) -> Vec<String> {
        let mut origins: Vec<String> = self
            .allowed_origin
            .split(',')
            .map(|origin| origin.trim().to_string())
            .filter(|origin| !origin.is_empty())
            .collect();

        for shell_origin in [
            "http://tauri.localhost",
            "https://tauri.localhost",
            "tauri://localhost",
        ] {
            if !origins.iter().any(|o| o == shell_origin) {
                origins.push(shell_origin.to_string());
            }
        }
        origins
    }
}

impl fmt::Debug for Config {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Config")
            .field("bind", &self.bind)
            .field("jwt_secret", &"<redacted>")
            .field("allow_dev_token", &self.allow_dev_token)
            .field("allowed_origin", &self.allowed_origin)
            .field("llm_base_url", &self.llm_base_url)
            .field(
                "llm_api_key",
                &self.llm_api_key.as_ref().map(|_| "<redacted>"),
            )
            .field("llm_model", &self.llm_model)
            .field("rag_data", &self.rag_data)
            .field("rag_top_k", &self.rag_top_k)
            .finish()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cfg_with_origin(origin: &str) -> Config {
        let mut cfg = Config::from_env();
        cfg.allowed_origin = origin.to_string();
        cfg
    }

    #[test]
    fn allowed_origins_always_include_the_app_shells() {
        let origins = cfg_with_origin("https://math.pkay.fun").allowed_origins();
        assert!(origins.contains(&"https://math.pkay.fun".to_string()));
        assert!(origins.contains(&"http://tauri.localhost".to_string()));
        assert!(origins.contains(&"tauri://localhost".to_string()));
    }

    #[test]
    fn allowed_origins_accepts_a_comma_separated_list() {
        let origins =
            cfg_with_origin("https://math.pkay.fun, https://admin.pkay.fun ,,").allowed_origins();
        assert!(origins.contains(&"https://admin.pkay.fun".to_string()));
        // no empty entries, no duplicates
        assert!(origins.iter().all(|o| !o.is_empty()));
        let mut sorted = origins.clone();
        sorted.dedup();
        assert_eq!(sorted.len(), origins.len());
    }
}
