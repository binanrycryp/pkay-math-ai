//! Per-user sliding-window rate limiting (chat vs tool budgets).

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use crate::error::{AppError, AppResult};

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Bucket {
    Chat,
    Tool,
}

struct Window {
    hits: Vec<Instant>,
}

pub struct RateLimiter {
    windows: Mutex<HashMap<(String, Bucket), Window>>,
    chat_per_min: u32,
    tool_per_min: u32,
}

impl RateLimiter {
    pub fn new(chat_per_min: u32, tool_per_min: u32) -> Self {
        Self {
            windows: Mutex::new(HashMap::new()),
            chat_per_min,
            tool_per_min,
        }
    }

    pub fn check(&self, user: &str, bucket: Bucket) -> AppResult<()> {
        let limit = match bucket {
            Bucket::Chat => self.chat_per_min,
            Bucket::Tool => self.tool_per_min,
        } as usize;
        if limit == 0 {
            return Ok(());
        }
        let now = Instant::now();
        let cutoff = Duration::from_secs(60);
        let mut guard = self
            .windows
            .lock()
            .map_err(|_| AppError::Internal(anyhow::anyhow!("rate limiter poisoned")))?;
        let entry = guard
            .entry((user.to_string(), bucket))
            .or_insert_with(|| Window { hits: Vec::new() });
        entry.hits.retain(|t| now.duration_since(*t) < cutoff);
        if entry.hits.len() >= limit {
            return Err(AppError::RateLimited);
        }
        entry.hits.push(now);
        Ok(())
    }
}
