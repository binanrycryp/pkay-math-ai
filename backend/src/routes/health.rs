use axum::extract::State;
use axum::Json;
use serde_json::{json, Value};

use crate::state::AppState;

/// Public liveness probe: no auth required.
pub async fn health(State(state): State<AppState>) -> Json<Value> {
    Json(json!({
        "status": "ok",
        "service": "khmer-stem-ai",
        "version": env!("CARGO_PKG_VERSION"),
        "rag_chunks": state.rag.len(),
        "llm_mode": state.cfg.llm_mode(),
        "model": state.cfg.llm_model,
        "tools": state.tools.specs().iter().map(|t| t.name).collect::<Vec<_>>(),
    }))
}
