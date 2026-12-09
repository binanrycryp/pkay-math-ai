<p align="center">
  <a href="https://math.pkay.fun">
    <picture>
      <source srcset=".github/logo.png" media="(prefers-color-scheme: dark)">
      <source srcset=".github/logo.png" media="(prefers-color-scheme: light)">
      <img src=".github/logo.png" alt="Math Pkay Ai" width="120">
    </picture>
  </a>
</p>

<p align="center">Open source AI project solves math.</p>

<p align="center">
  <a href="https://t.me/+LpiP-t4lxMBmN2E1">
    <img alt="Telegram Community" src="https://img.shields.io/badge/Telegram-Community-26A5E4?style=flat-square&logo=telegram&logoColor=white" />
  </a>
</p>

A calm, Khmer-first tutor for grades 7-12 maths and chemistry, built on the textbook
corpus in `Book/` (OCR'd into `data/rag/`, published to Cloudflare R2). One React
codebase runs in the browser and, through a Tauri v2 shell, as a native Android app.

```
docs/       project specs (backend, frontend, security, tools, agent, android)
rag/        PDF -> OCR -> clean -> chunk -> R2 pipeline (Python)
data/rag/   the dataset this app retrieves from
backend/    Rust · Axum 0.8 · SSE streaming agent · BM25 retrieval · tools
frontend/   React 19 · Vite · Tailwind v4 · KaTeX · TailGrids AI-chat layout (Khmer)
frontend/src-tauri/   Tauri v2 shell + Rust commands -> Android APK/AAB
```

## Quickstart

```bash
# 1. backend (terminal 1) - boots in demo mode when no API key is set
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

## Android app

The same React screens run inside the Android System WebView; the Rust backend stays a
separate service reached over HTTPS, it is not embedded in the APK.

```bash
cd frontend
npm run android:dev            # hot-reload on a device or emulator
npm run android:build          # signed release APK + AAB
npm run android:build:debug    # debug APK
./scripts/android-check.sh     # install, launch, logcat smoke test
```

Build artefacts land in `frontend/src-tauri/gen/android/app/build/outputs/`.
Requirements: JDK 17, Android SDK platform 36, NDK 27.2, and the Android Rust targets.
Setup, architecture, capabilities, security notes and the verification log live in
**`docs/ANDROID.md`**.

Phones get a real mobile shell rather than a wrapped desktop page: an app bar inside the
status bar inset, a four destination bottom tab bar, bottom sheets for library history and
settings, a composer docked above the keyboard, safe area padding everywhere, and an
Android back button that closes sheets before it leaves the app.

## What already works

| area | state |
|---|---|
| SSE chat with streaming tokens, tool events, citations | working |
| Agent loop with up to 3 tool rounds + failure fallback | working (demo + OpenAI-compatible) |
| Retrieval over 1,337 Khmer chunks (BM25 + Khmer 3-grams) | working |
| Tools: `symplex`, `scioxide-rootfind`, `thales`, `chemdraw`, `plot_function` | working (real maths, not stubs) |
| JWT auth extractor, per-user rate limits, ownership checks, input caps | working |
| Task cards, KaTeX, explain panel, citations, canvas to `/api/chat-with-image` | working |
| Desktop layout: 48px rail + 260px contextual panel | working |
| Mobile layout: app bar, bottom tabs, bottom sheets, IME aware composer | working |
| Six tone palette (#202123 / #343541 / #40414F / #ECECEC / #B4B4B4 / #3B82F6) audited by tests | working |
| Conversation list / history / delete, 10-message window + rolling summary | working (in-memory) |
| Android shell: Keystore token storage, share sheet, deep links, notifications, biometric lock, offline state | working (APK/AAB built and run) |

## Tests

```bash
cd backend  && cargo test                 # 18 unit tests (parser, tools, rag, auth, cors, store)
python backend/scripts/smoke.py           # live API: auth, SSE, tools, validation (needs server)
node frontend/scripts/e2e.mjs             # headless Chrome UI test, desktop + phone viewport
cd frontend && npm run build              # typecheck + production build
cd frontend && npm run android:build:debug   # Android toolchain, Rust targets and Gradle
```

The Android app was additionally verified on an Android 15 emulator: Keystore round trip,
streamed answers, safe areas, keyboard insets, back button, share sheet, notifications and
deep links. What still needs a physical device is listed in `docs/ANDROID.md`.

## Status vs. docs

`docs/IMPLEMENTATION.md` lists what is implemented 1:1 with the specs and what is
deliberately simplified (BM25 instead of BGE-M3/Qdrant, in-memory store instead of
Postgres, custom `useChatStream` hook instead of `@ai-sdk/react`'s `useChat`).

## Data

The corpus is copyrighted school material: keep the R2 bucket private and treat retrieved
text as internal/educational reference.
