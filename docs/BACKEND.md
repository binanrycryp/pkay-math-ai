# BACKEND-DOCS.md

## Khmer STEM AI — Backend Documentation

### Stack
- **Runtime**: Tokio
- **Framework**: Axum (HTTP routing + SSE streaming)
- **AI SDK**: `rust_ai_sdk` or `aisdk.rs` (LLM streaming + tool calling)
- **RAG**: FAISS or Qdrant (vector retrieval)
- **Auth**: `axum-jwt-auth` (JWT middleware)

### Core Dependencies
- `axum` (version 0.8)
- `tokio` (full features)
- `tower-http` (cors, trace)
- `serde` and `serde_json`
- `axum-jwt-auth`
- `rust_ai_sdk` (or local path)
- `reqwest` (stream features)

### SSE Streaming Pattern (Most Important)
The chat endpoint must use `axum::response::sse` to stream tokens one at a time. The flow is: create a channel pair (tx, rx) → spawn a task to perform RAG retrieval → build the prompt → stream the LLM response → forward tool calls as SSE events → return `Sse::new` with the receiver stream. The `react-axum-agent` reference project uses `AxumSseResponse` for exactly this pattern.

### Tool Execution
Tools are registered as callable functions. When the LLM returns a tool call, the backend executes it and streams progress events before and after execution. Each tool emits a `tool_start` event with the tool name and arguments, then a `tool_result` event with the output (such as an image URL or computed value).

### Environment Variables
- `DATABASE_URL` — PostgreSQL connection string
- `OPENAI_API_KEY` — OpenAI API key
- `ANTHROPIC_API_KEY` — Anthropic API key
- `JWT_SECRET` — Secret for JWT signing
- `RAG_INDEX_PATH` — Path to FAISS index files

### Error Handling
All routes return a consistent JSON error shape with `code`, `message`, and optional `details`. The SSE stream emits an `error` event type if the LLM or tool fails mid-stream, allowing the frontend to display a retry option without breaking the connection.

### Rate Limiting
Apply `tower::limit::RateLimitLayer` per user ID (extracted from JWT). The default limit is 20 requests per minute for chat and 60 per minute for tools.

---