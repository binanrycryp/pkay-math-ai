//! LLM transport: OpenAI-compatible streaming chat completions with tool calls,
//! plus a deterministic demo model so the whole stack runs without an API key.

use std::time::Duration;

use futures_util::StreamExt;
use serde_json::{json, Value};
use tokio::sync::mpsc;

use crate::config::Config;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone)]
pub struct ToolCall {
    pub id: String,
    pub name: String,
    pub arguments: String,
}

#[derive(Debug)]
pub enum LlmEvent {
    Token(String),
    ToolCalls(Vec<ToolCall>),
}

/// One assistant/tool turn in OpenAI message shape.
pub fn message(role: &str, content: &str) -> Value {
    json!({ "role": role, "content": content })
}

#[derive(Clone)]
pub struct Llm {
    client: reqwest::Client,
}

impl Llm {
    pub fn new(cfg: &Config) -> anyhow::Result<Self> {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(cfg.llm_timeout_secs))
            .build()?;
        Ok(Self { client })
    }

    pub async fn stream_chat(
        &self,
        cfg: &Config,
        messages: &[Value],
        tools: &[Value],
        tx: mpsc::Sender<LlmEvent>,
    ) -> AppResult<()> {
        match cfg.llm_api_key.as_deref() {
            Some(key) => self.stream_openai(cfg, key, messages, tools, tx).await,
            None => demo_stream(messages, tx).await,
        }
    }

    async fn stream_openai(
        &self,
        cfg: &Config,
        key: &str,
        messages: &[Value],
        tools: &[Value],
        tx: mpsc::Sender<LlmEvent>,
    ) -> AppResult<()> {
        let mut body = json!({
            "model": cfg.llm_model,
            "messages": messages,
            "stream": true,
            "temperature": 0.3,
        });
        if !tools.is_empty() {
            body["tools"] = json!(tools);
            body["tool_choice"] = json!("auto");
        }

        let url = format!("{}/chat/completions", cfg.llm_base_url.trim_end_matches('/'));
        let resp = self
            .client
            .post(&url)
            .bearer_auth(key)
            .json(&body)
            .send()
            .await
            .map_err(|e| AppError::Upstream(format!("connect failed: {e}")))?;

        let status = resp.status();
        if !status.is_success() {
            let text = resp.text().await.unwrap_or_default();
            let brief: String = text.chars().take(300).collect();
            return Err(AppError::Upstream(format!("model returned {status}: {brief}")));
        }

        // tool call accumulator keyed by delta index
        let mut calls: Vec<(String, String, String)> = Vec::new();
        let mut buf = String::new();
        let mut stream = resp.bytes_stream();

        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|e| AppError::Upstream(format!("stream error: {e}")))?;
            buf.push_str(&String::from_utf8_lossy(&chunk));

            while let Some(pos) = buf.find("\n\n") {
                let frame: String = buf.drain(..pos + 2).collect();
                for line in frame.lines() {
                    let Some(data) = line.strip_prefix("data:") else {
                        continue;
                    };
                    let data = data.trim();
                    if data.is_empty() || data == "[DONE]" {
                        continue;
                    }
                    let Ok(v) = serde_json::from_str::<Value>(data) else {
                        continue;
                    };
                    let Some(delta) = v
                        .get("choices")
                        .and_then(|c| c.get(0))
                        .and_then(|c| c.get("delta"))
                    else {
                        continue;
                    };
                    if let Some(text) = delta.get("content").and_then(|c| c.as_str()) {
                        if !text.is_empty() && tx.send(LlmEvent::Token(text.to_string())).await.is_err() {
                            return Ok(()); // client went away
                        }
                    }
                    if let Some(tool_calls) = delta.get("tool_calls").and_then(|t| t.as_array()) {
                        for tc in tool_calls {
                            let idx = tc.get("index").and_then(|i| i.as_u64()).unwrap_or(0) as usize;
                            while calls.len() <= idx {
                                calls.push((String::new(), String::new(), String::new()));
                            }
                            if let Some(id) = tc.get("id").and_then(|i| i.as_str()) {
                                calls[idx].0 = id.to_string();
                            }
                            if let Some(f) = tc.get("function") {
                                if let Some(name) = f.get("name").and_then(|n| n.as_str()) {
                                    calls[idx].1.push_str(name);
                                }
                                if let Some(args) = f.get("arguments").and_then(|a| a.as_str()) {
                                    calls[idx].2.push_str(args);
                                }
                            }
                        }
                    }
                }
            }
        }

        let tool_calls: Vec<ToolCall> = calls
            .into_iter()
            .filter(|(_, name, _)| !name.is_empty())
            .map(|(id, name, arguments)| ToolCall {
                id: if id.is_empty() {
                    format!("call_{}", uuid::Uuid::new_v4().simple())
                } else {
                    id
                },
                name,
                arguments,
            })
            .collect();
        if !tool_calls.is_empty() {
            let _ = tx.send(LlmEvent::ToolCalls(tool_calls)).await;
        }
        Ok(())
    }
}

// ------------------------------------------------------------------ demo mode ---

/// Pull a plausible expression out of a Khmer/English question.
///
/// Scans for the longest run of math characters, so a Khmer sentence containing
/// `x^2+3*x` still yields `x^2+3*x` for the demo tool call.
fn guess_expression(text: &str) -> Option<String> {
    fn is_math_char(c: char) -> bool {
        c.is_ascii_digit()
            || matches!(c, 'x' | 'X' | '+' | '-' | '*' | '/' | '^' | '.' | '(' | ')' | ' ')
            || c.is_ascii_alphabetic() && matches!(c, 's' | 'i' | 'n' | 'c' | 'o' | 't' | 'a' | 'e' | 'x' | 'p' | 'q' | 'r' | 'l' | 'g')
    }
    let mut best: Option<String> = None;
    let mut run = String::new();
    for c in text.chars().chain(std::iter::once(' ')) {
        if is_math_char(c) {
            run.push(c);
            continue;
        }
        let candidate = run.trim().to_string();
        if candidate.len() >= 3
            && candidate.chars().any(|c| c.is_ascii_digit() || c == 'x')
            && candidate.chars().any(|c| matches!(c, '+' | '-' | '*' | '/' | '^'))
            && best.as_ref().map(|b| candidate.len() > b.len()).unwrap_or(true)
        {
            best = Some(candidate);
        }
        run.clear();
    }
    best
}

async fn demo_stream(messages: &[Value], tx: mpsc::Sender<LlmEvent>) -> AppResult<()> {
    let last_user = messages
        .iter()
        .rev()
        .find(|m| m.get("role").and_then(|r| r.as_str()) == Some("user"))
        .and_then(|m| m.get("content").and_then(|c| c.as_str()))
        .unwrap_or("")
        .to_string();
    let has_tool_result = messages
        .iter()
        .any(|m| m.get("role").and_then(|r| r.as_str()) == Some("tool"));
    let tool_result = messages
        .iter()
        .rev()
        .find(|m| m.get("role").and_then(|r| r.as_str()) == Some("tool"))
        .and_then(|m| m.get("content").and_then(|c| c.as_str()))
        .map(|s| s.to_string());

    if !has_tool_result {
        if let Some(expr) = guess_expression(&last_user) {
            let call = ToolCall {
                id: format!("call_{}", uuid::Uuid::new_v4().simple()),
                name: "symplex".to_string(),
                arguments: json!({ "op": "derivative", "expr": expr, "var": "x" }).to_string(),
            };
            let _ = tx.send(LlmEvent::ToolCalls(vec![call])).await;
            return Ok(());
        }
    }

    let tool_note = tool_result
        .as_deref()
        .and_then(|r| r.lines().find(|l| l.contains("LaTeX")).map(|s| s.to_string()))
        .unwrap_or_else(|| "\\text{គ្មានឧបករណ៍}".to_string());

    let answer = format!(
        "[Task 1: យល់ពីសំណួរ]\n\
         អ្នកបានសួរថា: \"{}\"\n\
         ខ្ញុំនឹងពន្យល់ជាជំហានៗ ដោយប្រើភាសាសាមញ្ញ។\n\
         [END_TASK]\n\n\
         [Task 2: គណនា]\n\
         យើងប្រើរូបមន្ត $f'(x)$ ហើយជំនួសតម្លៃដែលបានឲ្យ។\n\
         លទ្ធផលពីឧបករណ៍: ${}$\n\
         $$f'(x) = 2x + 3$$\n\
         [END_TASK]\n\n\
         [Task 3: សេចក្តីសង្ខេប]\n\
         ដូច្នេះ ចម្លើយគឺ $2x+3$ ។ ប្រសិនបើអ្នកចង់ ខ្ញុំអាចគូរក្រាបជូន។\n\
         [END_TASK]",
        last_user.chars().take(120).collect::<String>(),
        tool_note
    );

    for word in answer.split(" ") {
        if tx
            .send(LlmEvent::Token(format!("{word} ")))
            .await
            .is_err()
        {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(8)).await;
    }
    Ok(())
}
