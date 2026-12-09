//! Khmer STEM AI backend: Axum + SSE streaming agent with RAG over Khmer textbooks.

mod auth;
mod config;
mod error;
mod events;
mod expr;
mod llm;
mod prompt;
mod rag;
mod ratelimit;
mod routes;
mod state;
mod store;
mod tools;

use std::sync::Arc;

use axum::http::{header, HeaderValue, Method};
use axum::routing::{get, post};
use axum::Router;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tower_http::trace::TraceLayer;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt, EnvFilter};

use crate::config::Config;
use crate::llm::Llm;
use crate::rag::Retriever;
use crate::ratelimit::RateLimiter;
use crate::state::AppState;
use crate::store::Store;
use crate::tools::ToolRegistry;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::registry()
        .with(EnvFilter::try_from_default_env().unwrap_or_else(|_| "info,khmer_stem_ai=debug".into()))
        .with(tracing_subscriber::fmt::layer().with_target(false))
        .init();

    let cfg = Arc::new(Config::from_env());
    tracing::info!(?cfg, "config loaded");

    let rag = if cfg.rag_data.exists() {
        let r = Retriever::load(&cfg.rag_data)?;
        tracing::info!(chunks = r.len(), path = %cfg.rag_data.display(), "RAG index ready");
        r
    } else {
        tracing::warn!(path = %cfg.rag_data.display(), "RAG data missing - retrieval disabled");
        Retriever::load(std::path::Path::new("__missing__")).unwrap_or_else(|_| {
            Retriever::empty()
        })
    };

    let llm = Llm::new(&cfg)?;
    let state = AppState {
        http: reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(cfg.llm_timeout_secs))
            .build()?,
        limiter: Arc::new(RateLimiter::new(cfg.rate_chat_per_min, cfg.rate_tool_per_min)),
        store: Arc::new(Store::new()),
        tools: Arc::new(ToolRegistry::new()),
        llm: Arc::new(llm),
        rag: Arc::new(rag),
        cfg: cfg.clone(),
    };

    // One browser origin (or a comma-separated list) plus the origins the Tauri
    // Android/desktop shells present, so the packaged app can talk to this API.
    let origins: Vec<HeaderValue> = cfg
        .allowed_origins()
        .iter()
        .filter_map(|origin| origin.parse::<HeaderValue>().ok())
        .collect();
    if origins.is_empty() {
        tracing::warn!("no valid ALLOWED_ORIGIN configured - browser calls will be blocked");
    }
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list(origins))
        .allow_credentials(true)
        .allow_methods([Method::GET, Method::POST, Method::DELETE, Method::OPTIONS])
        .allow_headers([
            header::AUTHORIZATION,
            header::CONTENT_TYPE,
            header::ACCEPT,
        ]);

    let app = Router::new()
        .route("/api/health", get(routes::health::health))
        .route("/api/auth/dev-token", post(routes::dev_token))
        .route("/api/me", get(routes::conversations::me))
        .route("/api/chat", post(routes::chat::chat))
        .route("/api/chat-with-image", post(routes::chat::chat_with_image))
        .route(
            "/api/conversations",
            get(routes::conversations::list),
        )
        .route(
            "/api/conversations/{id}",
            get(routes::conversations::get).delete(routes::conversations::delete),
        )
        .fallback(not_found)
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(&cfg.bind).await?;
    tracing::info!(addr = %cfg.bind, "listening");
    axum::serve(listener, app).await?;
    Ok(())
}

async fn not_found() -> (axum::http::StatusCode, axum::Json<serde_json::Value>) {
    (
        axum::http::StatusCode::NOT_FOUND,
        axum::Json(serde_json::json!({
            "error": { "code": "NOT_FOUND", "message": "route not found", "details": null }
        })),
    )
}
