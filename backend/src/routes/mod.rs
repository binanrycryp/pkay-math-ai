pub mod chat;
pub mod conversations;
pub mod health;

use axum::extract::State;
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::auth::issue_token;
use crate::error::{AppError, AppResult};
use crate::state::AppState;

#[derive(Deserialize)]
pub struct DevTokenRequest {
    #[serde(default)]
    pub name: Option<String>,
}

/// Dev-only login: hands out an HS256 token for a random user id.
/// Disabled with ALLOW_DEV_TOKEN=false in production; a real deployment swaps this for
/// an OAuth/password flow that calls the same `issue_token`.
pub async fn dev_token(
    State(state): State<AppState>,
    Json(req): Json<DevTokenRequest>,
) -> AppResult<Json<Value>> {
    if !state.cfg.allow_dev_token {
        return Err(AppError::Forbidden);
    }
    let user_id = format!("u_{}", &uuid::Uuid::new_v4().simple().to_string()[..12]);
    let name = req.name.unwrap_or_else(|| "សិស្ស".to_string());
    let (token, exp) = issue_token(
        &state.cfg.jwt_secret,
        state.cfg.jwt_ttl_hours,
        &user_id,
        Some(&name),
    )?;
    Ok(Json(json!({
        "token": token,
        "user_id": user_id,
        "name": name,
        "expires_at": exp,
        "ttl_hours": state.cfg.jwt_ttl_hours,
    })))
}
