# Implementation status

What is built, how it maps to the specs in this folder, and what is deliberately
simplified so the app runs end-to-end today.

## Implemented 1:1

| Spec | Where |
|---|---|
| Axum 0.8 + tokio, SSE streaming, `tower-http` cors/trace | `backend/src/main.rs`, `routes/chat.rs` |
| Channel pair → spawn agent → `Sse::new(rx)` + keep-alive | `routes/chat.rs::sse` |
| Tool events before/after execution (`tool_start`, `tool_result`, `tool_error`) | `events.rs`, `routes/chat.rs` |
| Consistent error shape `{code, message, details}` | `error.rs` |
| JWT (HS256) on every route except `/api/health` | `auth.rs` (extractor), `main.rs` |
| 404 (not 403) for another user's conversation | `store.rs::get` |
| Input caps: message 4000 chars, image 5 MB, PNG/JPEG only | `routes/chat.rs` |
| Rate limits 20 chat / 60 tool per minute per user | `ratelimit.rs`, `routes/chat.rs` |
| RAG context block + citation instruction + injection stripping | `prompt.rs` |
| Task-block format `[Task N: title] … [END_TASK]` | `prompt.rs`, `frontend/src/lib/tasks.ts` |
| Tool schemas + validation before execution | `tools/mod.rs` |
| Tool failure → `tool_error` → text-only answer after 3 failures | `routes/chat.rs` |
| React 19 + Vite, KaTeX via remark-math/rehype-katex | `frontend/` |
| TailGrids AI-chat layout, Tailwind v4, lucide-react | `frontend/src/components/bolt/` |
| Model selector wired to the request (`model` field) | `PromptInput.tsx` → `routes/chat.rs` |
| 3-color palette enforced by a headless audit | `frontend/scripts/e2e.mjs::auditPalette` |
| Task cards with collapsible explain panel | `components/TaskCard.tsx` |
| Chill palette CSS variables, Noto Sans Khmer | `styles.css` |
| Canvas drawing → `toDataURL` → multipart `/api/chat-with-image` | `components/DrawModal.tsx` |
| Conversation window of 10 + rolling summary | `store.rs::window` |

## Deliberate simplifications (and why)

1. **Retrieval is BM25, not BGE-M3/Qdrant.**
   `rag.rs` scores word tokens plus Khmer character 3-grams (Khmer has no inter-word
   spaces, so n-grams keep recall sane). `Retriever::search_filtered` is the seam: swap in
   a Qdrant/Vectorize lookup that returns the same `Hit` and nothing else changes. To make
   the switch, embed `data/rag/chunks.jsonl` with BGE-M3 and store `{id, vector}` next to
   the chunk metadata.

2. **Conversations are in memory, not PostgreSQL.**
   `Store` exposes `create/list/get/append/window/delete`; a sqlx implementation replaces
   the file without touching routes. Restarting the backend clears history.

3. **`useChatStream` instead of `@ai-sdk/react`'s `useChat`.**
   `useChat` expects the AI-SDK data-stream protocol. We emit typed events instead
   (`context`, `token`, `tool_start`, `tool_result`, `done`) because the UI needs the
   SVG molecule, plot spec and step list intact. The hook keeps the same surface:
   `messages`, `handleSubmit`, `isLoading`, `data`-like `citations`, `onToolCall`-like
   tool state.

4. **`jsonwebtoken` instead of `axum-jwt-auth`.**
   Same HS256 behaviour, one small extractor (`impl FromRequestParts for AuthUser`), no
   extra dependency to track.

5. **Tool coverage.** `symplex` (differentiate/simplify/solve/integrate),
   `scioxide-rootfind` (bisection/newton), `thales` (step list), `chemdraw` (SMILES → SVG),
   `plot_function` (sampled points for the inline plot) are implemented in Rust. ODE
   solving (`diffsol`), arbitrary precision (`malachite`) and MCP-based chemistry are not
   wired in yet — the registry is where they slot in.

6. **Explain panel.** It expands into the real LaTeX formulas found in that task block and
   offers a follow-up question, rather than a second model call per card.
7. **UI source.** `https://21st.dev/@tailgrids/templates/tailgrids-ai-chat` — the registry
   file is not public, so the layout was measured from its live demo
   (`aichat.demos.tailgrids.com`) with headless Chrome and rebuilt 1:1 on Tailwind v4:
   300 px rail, inset rounded chat card, gradient headline, `rounded-3xl` composer with
   attach/tools/model/send, grouped history.
8. **Palette.** Six neutral tones — page `#212121`, chat `#343541`, sidebar `#202123`,
   field `#40414F`, text `#ECECEC`, secondary `#B4B4B4` — declared once in the Tailwind
   `@theme`; every other tone is a `color-mix()` of them, and the e2e suite fails on any
   colour outside the set. Body contrast is ~9.5:1, secondary ~5.6:1 (WCAG AA).

## Next steps

1. Embed the corpus (BGE-M3) and add a Qdrant adapter behind `Retriever`.
2. SQLx/Postgres store + migrations; move summaries to a cheap model call.
3. Real login (OAuth or email + argon2) behind `POST /api/auth/*`; keep `ALLOW_DEV_TOKEN=false`.
4. Panel SSE for tool images/plots so long renders can stream partial results.
5. Wire `chemdraw-mcp` over stdio MCP and `diffsol` for ODE questions.
6. Add `cargo audit` + `npm audit` to CI with the two test suites already in the repo.
