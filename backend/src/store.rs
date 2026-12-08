//! Conversation storage. In-memory by default; the same API is what a PostgreSQL
//! implementation (sqlx) would expose, so swapping it later is a single module change.

use std::collections::HashMap;
use std::sync::Mutex;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    User,
    Assistant,
    System,
    Tool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Message {
    pub id: Uuid,
    pub role: Role,
    pub content: String,
    pub created: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ConversationSummary {
    pub id: Uuid,
    pub title: String,
    pub created: DateTime<Utc>,
    pub updated: DateTime<Utc>,
    pub message_count: usize,
}

#[derive(Debug, Clone)]
pub struct Conversation {
    pub id: Uuid,
    pub user_id: String,
    pub title: String,
    pub created: DateTime<Utc>,
    pub updated: DateTime<Utc>,
    pub messages: Vec<Message>,
    pub summary: Option<String>,
}

pub struct Store {
    inner: Mutex<HashMap<Uuid, Conversation>>,
}

impl Store {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(HashMap::new()),
        }
    }

    fn lock(&self) -> AppResult<std::sync::MutexGuard<'_, HashMap<Uuid, Conversation>>> {
        self.inner
            .lock()
            .map_err(|_| AppError::Internal(anyhow::anyhow!("store poisoned")))
    }

    pub fn create(&self, user_id: &str, title: &str) -> AppResult<Uuid> {
        let now = Utc::now();
        let id = Uuid::new_v4();
        let conv = Conversation {
            id,
            user_id: user_id.to_string(),
            title: title.chars().take(80).collect(),
            created: now,
            updated: now,
            messages: Vec::new(),
            summary: None,
        };
        self.lock()?.insert(id, conv);
        Ok(id)
    }

    pub fn list(&self, user_id: &str) -> AppResult<Vec<ConversationSummary>> {
        let mut out: Vec<ConversationSummary> = self
            .lock()?
            .values()
            .filter(|c| c.user_id == user_id)
            .map(|c| ConversationSummary {
                id: c.id,
                title: c.title.clone(),
                created: c.created,
                updated: c.updated,
                message_count: c.messages.len(),
            })
            .collect();
        out.sort_by(|a, b| b.updated.cmp(&a.updated));
        Ok(out)
    }

    pub fn get(&self, user_id: &str, id: Uuid) -> AppResult<Conversation> {
        let guard = self.lock()?;
        match guard.get(&id) {
            Some(c) if c.user_id == user_id => Ok(c.clone()),
            // 404 for someone else's conversation: never leak existence
            _ => Err(AppError::NotFound),
        }
    }

    pub fn append(&self, user_id: &str, id: Uuid, role: Role, content: &str) -> AppResult<Message> {
        let mut guard = self.lock()?;
        let conv = guard
            .get_mut(&id)
            .filter(|c| c.user_id == user_id)
            .ok_or(AppError::NotFound)?;
        let msg = Message {
            id: Uuid::new_v4(),
            role,
            content: content.to_string(),
            created: Utc::now(),
        };
        conv.messages.push(msg.clone());
        conv.updated = msg.created;
        Ok(msg)
    }

    /// Keep the last `keep` messages verbatim and fold everything older into a running
    /// summary (extractive fallback; an LLM summarizer can replace `fold_into_summary`).
    pub fn window(&self, user_id: &str, id: Uuid, keep: usize) -> AppResult<Vec<Message>> {
        let mut guard = self.lock()?;
        let conv = guard
            .get_mut(&id)
            .filter(|c| c.user_id == user_id)
            .ok_or(AppError::NotFound)?;
        if conv.messages.len() > keep {
            let split = conv.messages.len() - keep;
            let older: Vec<Message> = conv.messages.drain(..split).collect();
            let folded = fold_into_summary(conv.summary.as_deref(), &older);
            conv.summary = Some(folded);
        }
        let mut out = Vec::with_capacity(keep + 1);
        if let Some(summary) = &conv.summary {
            out.push(Message {
                id: Uuid::nil(),
                role: Role::System,
                content: format!("Summary of the earlier conversation: {summary}"),
                created: Utc::now(),
            });
        }
        out.extend(conv.messages.iter().cloned());
        Ok(out)
    }

    pub fn delete(&self, user_id: &str, id: Uuid) -> AppResult<()> {
        let mut guard = self.lock()?;
        match guard.get(&id) {
            Some(c) if c.user_id == user_id => {
                guard.remove(&id);
                Ok(())
            }
            _ => Err(AppError::NotFound),
        }
    }
}

impl Default for Store {
    fn default() -> Self {
        Self::new()
    }
}

fn fold_into_summary(existing: Option<&str>, older: &[Message]) -> String {
    let mut parts: Vec<String> = Vec::new();
    if let Some(e) = existing {
        parts.push(e.to_string());
    }
    for m in older {
        let snippet: String = m.content.chars().take(140).collect();
        let who = match m.role {
            Role::User => "student",
            Role::Assistant => "tutor",
            _ => "note",
        };
        parts.push(format!("{who}: {snippet}"));
    }
    let joined = parts.join(" | ");
    // keep the summary bounded
    let chars: Vec<char> = joined.chars().collect();
    if chars.len() > 900 {
        chars[chars.len() - 900..].iter().collect()
    } else {
        joined
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn other_users_get_not_found() {
        let store = Store::new();
        let id = store.create("alice", "hi").unwrap();
        assert!(matches!(store.get("bob", id), Err(AppError::NotFound)));
    }

    #[test]
    fn window_folds_old_messages() {
        let store = Store::new();
        let id = store.create("alice", "hi").unwrap();
        for i in 0..15 {
            store.append("alice", id, Role::User, &format!("m{i}")).unwrap();
        }
        let win = store.window("alice", id, 10).unwrap();
        assert_eq!(win.len(), 11); // summary + 10 messages
        assert_eq!(win[0].role, Role::System);
        assert!(win[0].content.contains("m0"));
    }
}
