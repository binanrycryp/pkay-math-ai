use axum::extract::{Path, State};
use axum::Json;
use serde_json::{json, Value};
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::error::{AppError, AppResult};
use crate::state::AppState;

pub async fn list(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<Value>> {
    let items = state.store.list(&user.id)?;
    Ok(Json(json!({ "conversations": items })))
}

pub async fn get(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<Value>> {
    let conv = state.store.get(&user.id, id)?;
    Ok(Json(json!({
        "id": conv.id,
        "title": conv.title,
        "created": conv.created,
        "updated": conv.updated,
        "messages": conv.messages,
    })))
}

pub async fn delete(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<Value>> {
    state.store.delete(&user.id, id)?;
    Ok(Json(json!({ "deleted": id })))
}

/// Simple echo used by the frontend smoke test to confirm auth wiring.
pub async fn me(user: AuthUser) -> AppResult<Json<Value>> {
    if user.id.is_empty() {
        return Err(AppError::Unauthorized);
    }
    Ok(Json(json!({ "id": user.id, "name": user.name })))
}
