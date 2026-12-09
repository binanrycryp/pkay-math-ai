# Pkay Math AI · handoff show

## RAG corpus (done)
1,337 chunks / 1,539 Khmer textbook pages (grades 7–12).
Local `data/rag/`, remote Cloudflare R2 `math-rag` / `rag/v1/` (17 objects, private).

## App (v0.2, running)
- backend/  Rust + Axum 0.8 · SSE agent loop · tools · JWT · rate limits · BM25 RAG
- frontend/ React 19 + Vite + **Tailwind v4** · TailGrids AI-chat layout
             · no navbar · dual sidebar nav (48px rail + 260px panel) · KaTeX cards · canvas modal
- Palette (v0.4): page/sidebar #202123 (unified plane) · chat #343541 · field #40414F
             · text #ECECEC · secondary #B4B4B4 — enforced by the e2e audit.

## Run
    cd backend  && cargo run     # :8080 (demo mode without OPENAI_API_KEY)
    cd frontend && npm run dev   # :5173 (proxies /api)

## Layout notes
- composer dock: 32px bottom on desktop, 16px + safe-area on mobile.

## Verify
    cargo test                       # 16 tests
    python backend/scripts/smoke.py  # live API
    node frontend/scripts/e2e.mjs    # 20 headless-UI checks incl. palette audit

## Notes
- tailgrids-ai-chat registry is gated; layout measured from aichat.demos.tailgrids.com.
- Next: BGE-M3 + Qdrant behind Retriever, Postgres store, real login.
