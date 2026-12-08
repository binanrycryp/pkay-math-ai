//! SSE event vocabulary shared with the frontend.
//!
//! Wire format: `event: <name>` + one JSON object per `data:` line.
//!   context      { citations: [...] }
//!   token        { text }
//!   tool_start   { id, name, label, arguments }
//!   tool_result  { id, name, ok, preview, display }
//!   tool_error   { id, name, message }
//!   done         { conversation_id, finish_reason, chars, tool_calls }
//!   error        { code, message }

use axum::response::sse::Event;
use serde::Serialize;
use serde_json::json;

use crate::rag::Citation;

#[derive(Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum StreamEvent {
    Context {
        citations: Vec<Citation>,
    },
    Token {
        text: String,
    },
    ToolStart {
        id: String,
        name: String,
        label: String,
        arguments: serde_json::Value,
    },
    ToolResult {
        id: String,
        name: String,
        ok: bool,
        preview: String,
        display: Option<serde_json::Value>,
    },
    ToolError {
        id: String,
        name: String,
        message: String,
    },
    Done {
        conversation_id: String,
        finish_reason: String,
        chars: usize,
        tool_calls: usize,
    },
    Error {
        code: String,
        message: String,
    },
}

impl StreamEvent {
    pub fn name(&self) -> &'static str {
        match self {
            StreamEvent::Context { .. } => "context",
            StreamEvent::Token { .. } => "token",
            StreamEvent::ToolStart { .. } => "tool_start",
            StreamEvent::ToolResult { .. } => "tool_result",
            StreamEvent::ToolError { .. } => "tool_error",
            StreamEvent::Done { .. } => "done",
            StreamEvent::Error { .. } => "error",
        }
    }

    pub fn into_sse(self) -> Event {
        let name = self.name();
        let payload = match &self {
            StreamEvent::Context { citations } => json!({ "citations": citations }),
            StreamEvent::Token { text } => json!({ "text": text }),
            StreamEvent::ToolStart {
                id,
                name,
                label,
                arguments,
            } => json!({ "id": id, "name": name, "label": label, "arguments": arguments }),
            StreamEvent::ToolResult {
                id,
                name,
                ok,
                preview,
                display,
            } => json!({ "id": id, "name": name, "ok": ok, "preview": preview, "display": display }),
            StreamEvent::ToolError { id, name, message } => {
                json!({ "id": id, "name": name, "message": message })
            }
            StreamEvent::Done {
                conversation_id,
                finish_reason,
                chars,
                tool_calls,
            } => json!({
                "conversation_id": conversation_id,
                "finish_reason": finish_reason,
                "chars": chars,
                "tool_calls": tool_calls
            }),
            StreamEvent::Error { code, message } => json!({ "code": code, "message": message }),
        };
        Event::default().event(name).data(payload.to_string())
    }
}
