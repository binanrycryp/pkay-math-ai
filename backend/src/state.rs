//! Shared application state (cheap to clone: everything behind Arc).

use std::sync::Arc;

use crate::config::Config;
use crate::llm::Llm;
use crate::rag::Retriever;
use crate::ratelimit::RateLimiter;
use crate::store::Store;
use crate::tools::ToolRegistry;

pub struct AppState {
    pub cfg: Arc<Config>,
    pub rag: Arc<Retriever>,
    pub http: reqwest::Client,
    pub store: Arc<Store>,
    pub limiter: Arc<RateLimiter>,
    pub tools: Arc<ToolRegistry>,
    pub llm: Arc<Llm>,
}

impl Clone for AppState {
    fn clone(&self) -> Self {
        Self {
            cfg: self.cfg.clone(),
            rag: self.rag.clone(),
            http: self.http.clone(),
            store: self.store.clone(),
            limiter: self.limiter.clone(),
            tools: self.tools.clone(),
            llm: self.llm.clone(),
        }
    }
}
