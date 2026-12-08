//! `POST /api/chat` and `POST /api/chat-with-image`: the agent loop streamed as SSE.

use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Multipart, State};
use axum::response::sse::{KeepAlive, Sse};
use axum::Json;
use futures_util::StreamExt;
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::mpsc;
use tokio_stream::wrappers::ReceiverStream;
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::error::{AppError, AppResult};
use crate::events::StreamEvent;
use crate::llm::{message, LlmEvent, ToolCall};
use crate::prompt::system_prompt;
use crate::rag::Citation;
use crate::ratelimit::Bucket;
use crate::state::AppState;
use crate::store::Role;

const MAX_TOOL_ROUNDS: usize = 3;
const MAX_TOOL_FAILURES: usize = 3;
const CONTEXT_MESSAGES: usize = 10;

#[derive(Debug, Deserialize)]
pub struct ChatRequest {
    pub conversation_id: Option<Uuid>,
    pub message: String,
    #[serde(default)]
    pub grade: Option<u8>,
    /// Optional per-request model id (the UI's model selector). Anything the provider
    /// rejects surfaces as a normal upstream error.
    #[serde(default)]
    pub model: Option<String>,
}

fn validate_model(model: &Option<String>) -> AppResult<()> {
    if let Some(m) = model {
        if m.is_empty()
            || m.len() > 64
            || !m
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | ':' | '/'))
        {
            return Err(AppError::BadRequest("invalid model id".into()));
        }
    }
    Ok(())
}

fn sse(rx: mpsc::Receiver<StreamEvent>) -> impl axum::response::IntoResponse {
    Sse::new(ReceiverStream::new(rx).map(|e| Ok::<_, Infallible>(e.into_sse()))).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(15))
            .text("ping"),
    )
}

pub async fn chat(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<ChatRequest>,
) -> AppResult<impl axum::response::IntoResponse> {
    let text = req.message.trim().to_string();
    if text.is_empty() {
        return Err(AppError::BadRequest("message must not be empty".into()));
    }
    if text.chars().count() > state.cfg.max_message_chars {
        return Err(AppError::BadRequest(format!(
            "message exceeds {} characters",
            state.cfg.max_message_chars
        )));
    }
    validate_model(&req.model)?;
    state.limiter.check(&user.id, Bucket::Chat)?;

    let conv_id = match req.conversation_id {
        Some(id) => {
            state.store.get(&user.id, id)?; // ownership check -> 404 for others
            id
        }
        None => state.store.create(&user.id, &text)?,
    };
    state.store.append(&user.id, conv_id, Role::User, &text)?;

    let (tx, rx) = mpsc::channel::<StreamEvent>(64);
    let agent_state = state.clone();
    let agent_user = user.clone();
    tokio::spawn(async move {
        run_agent(agent_state, agent_user, conv_id, text, None, req.grade, req.model, tx).await;
    });
    Ok(sse(rx))
}

pub async fn chat_with_image(
    State(state): State<AppState>,
    user: AuthUser,
    mut multipart: Multipart,
) -> AppResult<impl axum::response::IntoResponse> {
    let mut prompt = String::new();
    let mut image: Option<(String, Vec<u8>)> = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("bad multipart: {e}")))?
    {
        match field.name().unwrap_or_default() {
            "message" | "prompt" => {
                prompt = field
                    .text()
                    .await
                    .map_err(|e| AppError::BadRequest(format!("bad message field: {e}")))?;
            }
            "image" => {
                let mime = field
                    .content_type()
                    .unwrap_or("application/octet-stream")
                    .to_string();
                if mime != "image/png" && mime != "image/jpeg" {
                    return Err(AppError::BadRequest(
                        "image must be PNG or JPEG".into(),
                    ));
                }
                let bytes = field
                    .bytes()
                    .await
                    .map_err(|e| AppError::BadRequest(format!("bad image field: {e}")))?;
                if bytes.len() > state.cfg.max_image_bytes {
                    return Err(AppError::PayloadTooLarge(format!(
                        "image exceeds {} bytes",
                        state.cfg.max_image_bytes
                    )));
                }
                image = Some((mime, bytes.to_vec()));
            }
            _ => {}
        }
    }

    let prompt = prompt.trim().to_string();
    if prompt.chars().count() > state.cfg.max_message_chars {
        return Err(AppError::BadRequest("prompt too long".into()));
    }
    if prompt.is_empty() && image.is_none() {
        return Err(AppError::BadRequest(
            "send a message, an image, or both".into(),
        ));
    }
    state.limiter.check(&user.id, Bucket::Chat)?;

    let stored = if prompt.is_empty() {
        "[រូបភាព]".to_string()
    } else {
        format!("{prompt} [រូបភាព]")
    };
    let conv_id = state.store.create(&user.id, &stored)?;
    state.store.append(&user.id, conv_id, Role::User, &stored)?;

    let (tx, rx) = mpsc::channel::<StreamEvent>(64);
    let agent_state = state.clone();
    let agent_user = user.clone();
    tokio::spawn(async move {
        run_agent(agent_state, agent_user, conv_id, prompt, image, None, None, tx).await;
    });
    Ok(sse(rx))
}

/// The agent loop: retrieve -> prompt -> stream -> (tool -> stream)* -> done.
async fn run_agent(
    state: AppState,
    user: AuthUser,
    conv_id: Uuid,
    user_text: String,
    image: Option<(String, Vec<u8>)>,
    grade: Option<u8>,
    model: Option<String>,
    tx: mpsc::Sender<StreamEvent>,
) {
    let query = if user_text.is_empty() {
        "គណិតវិទ្យា".to_string()
    } else {
        user_text.clone()
    };

    let hits = state.rag.search_filtered(&query, state.cfg.rag_top_k, grade);
    let citations: Vec<Citation> = hits.iter().map(Citation::from).collect();
    if tx
        .send(StreamEvent::Context {
            citations: citations.clone(),
        })
        .await
        .is_err()
    {
        return;
    }

    let history = match state.store.window(&user.id, conv_id, CONTEXT_MESSAGES) {
        Ok(h) => h,
        Err(e) => {
            let _ = tx
                .send(StreamEvent::Error {
                    code: e.code().to_string(),
                    message: e.message(),
                })
                .await;
            return;
        }
    };

    let system = system_prompt(&citations, true);
    let mut convo: Vec<Value> = vec![message("system", &system)];
    for m in &history {
        let role = match m.role {
            Role::User => "user",
            Role::Assistant => "assistant",
            Role::System => "system",
            Role::Tool => "user",
        };
        convo.push(message(role, &m.content));
    }
    match image {
        Some((mime, bytes)) => {
            use base64_lite::encode;
            let data_url = format!("data:{mime};base64,{}", encode(&bytes));
            convo.push(json!({
                "role": "user",
                "content": [
                    { "type": "text", "text": if user_text.is_empty() { "សូមមើលរូបភាពនេះ" } else { user_text.as_str() } },
                    { "type": "image_url", "image_url": { "url": data_url } }
                ]
            }));
        }
        None => {}
    }

    let llm_cfg = match &model {
        Some(m) if m != &state.cfg.llm_model => {
            let mut cfg = (*state.cfg).clone();
            cfg.llm_model = m.clone();
            Arc::new(cfg)
        }
        _ => state.cfg.clone(),
    };

    let tools = state.tools.openai_tools();
    let mut answer = String::new();
    let mut tool_calls_total = 0usize;
    let mut failures = 0usize;
    let mut finish_reason = "stop".to_string();

    for round in 0..=MAX_TOOL_ROUNDS {
        let (llm_tx, mut llm_rx) = mpsc::channel::<LlmEvent>(64);
        let llm = state.llm.clone();
        let cfg = llm_cfg.clone();
        let msgs = convo.clone();
        let tools_json = tools.clone();
        let handle = tokio::spawn(async move {
            llm.stream_chat(&cfg, &msgs, &tools_json, llm_tx).await
        });

        let mut text_this_round = String::new();
        let mut calls: Vec<ToolCall> = Vec::new();
        while let Some(ev) = llm_rx.recv().await {
            match ev {
                LlmEvent::Token(t) => {
                    text_this_round.push_str(&t);
                    if tx.send(StreamEvent::Token { text: t }).await.is_err() {
                        handle.abort();
                        return; // client disconnected
                    }
                }
                LlmEvent::ToolCalls(c) => calls.extend(c),
            }
        }

        match handle.await {
            Ok(Ok(())) => {}
            Ok(Err(e)) => {
                let _ = tx
                    .send(StreamEvent::Error {
                        code: e.code().to_string(),
                        message: e.message(),
                    })
                    .await;
                finish_reason = "error".into();
                break;
            }
            Err(join_err) => {
                let _ = tx
                    .send(StreamEvent::Error {
                        code: "INTERNAL_ERROR".into(),
                        message: format!("agent task failed: {join_err}"),
                    })
                    .await;
                finish_reason = "error".into();
                break;
            }
        }

        answer.push_str(&text_this_round);
        if calls.is_empty() {
            break;
        }
        if round == MAX_TOOL_ROUNDS {
            finish_reason = "tool_limit".into();
            break;
        }

        // assistant turn that requested the tools
        convo.push(json!({
            "role": "assistant",
            "content": if text_this_round.is_empty() { Value::Null } else { json!(text_this_round) },
            "tool_calls": calls.iter().map(|c| json!({
                "id": c.id,
                "type": "function",
                "function": { "name": c.name, "arguments": c.arguments }
            })).collect::<Vec<_>>()
        }));

        for call in &calls {
            tool_calls_total += 1;
            let args: Value = serde_json::from_str(&call.arguments).unwrap_or(json!({}));
            let label = state.tools.label(&call.name);
            if tx
                .send(StreamEvent::ToolStart {
                    id: call.id.clone(),
                    name: call.name.clone(),
                    label,
                    arguments: args.clone(),
                })
                .await
                .is_err()
            {
                return;
            }

            let outcome = state
                .limiter
                .check(&user.id, Bucket::Tool)
                .and_then(|_| state.tools.execute(&call.name, &args));

            match outcome {
                Ok(out) => {
                    let preview: String = out.content.chars().take(240).collect();
                    let _ = tx
                        .send(StreamEvent::ToolResult {
                            id: call.id.clone(),
                            name: call.name.clone(),
                            ok: out.ok,
                            preview: preview.clone(),
                            display: out.display.clone(),
                        })
                        .await;
                    convo.push(json!({
                        "role": "tool",
                        "tool_call_id": call.id,
                        "name": call.name,
                        "content": out.content
                    }));
                }
                Err(e) => {
                    failures += 1;
                    let msg = e.message();
                    let _ = tx
                        .send(StreamEvent::ToolError {
                            id: call.id.clone(),
                            name: call.name.clone(),
                            message: msg.clone(),
                        })
                        .await;
                    convo.push(json!({
                        "role": "tool",
                        "tool_call_id": call.id,
                        "name": call.name,
                        "content": format!("ERROR: {msg}")
                    }));
                    if failures >= MAX_TOOL_FAILURES {
                        convo.push(message(
                            "system",
                            "Tools keep failing. Answer in text only and tell the student which step could not be computed.",
                        ));
                        finish_reason = "tool_error".into();
                        break;
                    }
                }
            }
        }
        if finish_reason == "tool_error" {
            break;
        }
    }

    let trimmed = answer.trim();
    if !trimmed.is_empty() {
        let _ = state
            .store
            .append(&user.id, conv_id, Role::Assistant, trimmed);
    }
    let _ = tx
        .send(StreamEvent::Done {
            conversation_id: conv_id.to_string(),
            finish_reason,
            chars: trimmed.chars().count(),
            tool_calls: tool_calls_total,
        })
        .await;
}

/// Tiny helper so we do not pull a full base64 crate for one call site.
mod base64_lite {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

    pub fn encode(input: &[u8]) -> String {
        let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
        for chunk in input.chunks(3) {
            let b = [
                chunk[0],
                *chunk.get(1).unwrap_or(&0),
                *chunk.get(2).unwrap_or(&0),
            ];
            let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
            out.push(TABLE[(n >> 18) as usize & 63] as char);
            out.push(TABLE[(n >> 12) as usize & 63] as char);
            out.push(if chunk.len() > 1 {
                TABLE[(n >> 6) as usize & 63] as char
            } else {
                '='
            });
            out.push(if chunk.len() > 2 {
                TABLE[n as usize & 63] as char
            } else {
                '='
            });
        }
        out
    }
}
