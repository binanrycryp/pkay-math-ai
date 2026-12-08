# Kru STEM — Khmer STEM tutor

A calm, Khmer-first tutor for grades 7–12 maths and chemistry, built on the textbook
corpus in `Book/` (OCR'd into `data/rag/`, published to Cloudflare R2).

```
docs/       project specs (backend, frontend, security, tools, agent)
rag/        PDF -> OCR -> clean -> chunk -> R2 pipeline (Python)
data/rag/   the dataset this app retrieves from
backend/    Rust · Axum 0.8 · SSE streaming agent · BM25 retrieval · tools
frontend/   React 19 · Vite · Tailwind v4 · KaTeX · TailGrids AI-chat layout (Khmer)
```

## Quickstart

```bash
# 1. backend (terminal 1) — boots in demo mode when no API key is set
cd backend
cp .env.example .env          # optional: add OPENAI_API_KEY for a real model
cargo run                     # http://127.0.0.1:8080

# 2. frontend (terminal 2)
cd frontend
npm install
npm run dev                   # http://localhost:5173
```

The dev server proxies `/api` to the backend, and the UI signs itself in with a dev JWT
(`POST /api/auth/dev-token`, disable with `ALLOW_DEV_TOKEN=false`).

## What already works

| area | state |
|---|---|
| SSE chat with streaming tokens, tool events, citations | working |
| Agent loop with up to 3 tool rounds + failure fallback | working (demo + OpenAI-compatible) |
| Retrieval over 1,337 Khmer chunks (BM25 + Khmer 3-grams) | working |
| Tools: `symplex`, `scioxide-rootfind`, `thales`, `chemdraw`, `plot_function` | working (real maths, not stubs) |
| JWT auth extractor, per-user rate limits, ownership checks, input caps | working |
| Task cards, KaTeX, explain panel, citations, canvas → `/api/chat-with-image` | working |
| TailGrids layout + dual sidebar nav (48px rail, 260px panel) | working |
| 3-color palette (#1F2937 / #3B82F6 / #1E3A8A) enforced by tests | working |
| Conversation list / history / delete, 10-message window + rolling summary | working (in-memory) |

## Tests

```bash
cd backend  && cargo test                 # 16 unit tests (parser, tools, rag, auth, store)
python backend/scripts/smoke.py           # live API: auth, SSE, tools, validation (needs server)
node frontend/scripts/e2e.mjs             # headless Chrome UI test (needs both servers)
cd frontend && npm run build              # production build + typecheck
```

## Status vs. docs

`docs/IMPLEMENTATION.md` lists what is implemented 1:1 with the specs and what is
deliberately simplified (BM25 instead of BGE-M3/Qdrant, in-memory store instead of
Postgres, custom `useChatStream` hook instead of `@ai-sdk/react`'s `useChat`).

## Data

The corpus is copyrighted school material: keep the R2 bucket private and treat retrieved
text as internal/educational reference.
