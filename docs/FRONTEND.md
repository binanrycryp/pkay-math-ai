# FRONTEND-DOCS.md

## Khmer STEM AI — Frontend Documentation

### Stack
- **Framework**: React 19 + Vite
- **Chat State**: `@ai-sdk/react` (`useChat`) for streaming message state
- **Math Render**: KaTeX + remark-math
- **Canvas**: tldraw or react-sketch-canvas for student drawing input
- **3D Plot**: react-math-viz or uvte-3d for interactive 3D graphs
- **Font**: Noto Sans Khmer for Khmer script rendering

### Chat Hook
Use `useChat` from `@ai-sdk/react` with the `api` option pointing to `/api/chat`. The hook provides `messages`, `input`, `handleSubmit`, `isLoading`, and `data` (for custom SSE events). The `onToolCall` callback should update a local `toolStatus` state so the UI can show progress text such as "Drawing molecule..." while a tool runs.

### Task Card Rendering
AI responses are parsed into Task blocks using the delimiter pattern `[Task N: title] ... [END_TASK]`. The frontend splits the message content on this pattern and renders each segment inside a `TaskCard` component. Each card includes a title, a Markdown body with KaTeX rendering, and a collapsible "Explain more" button that expands the `ExplainPanel`.

### Chill Style Variables
Define CSS custom properties for the chill palette: `--chill-bg` (light mint), `--chill-card` (white), `--chill-border` (soft mint), `--chill-text` (dark green), `--chill-accent` (medium mint), and `--chill-shadow` (very soft drop shadow). Task cards use the card background, border, rounded corners, and shadow. Explanation panels use the background color with a left accent border and a slide-down animation.

### Canvas Drawing
The drawing modal wraps a canvas ref. On submit, call `toDataURL` to get a PNG data URL, convert it to a Blob, and send it as `multipart/form-data` to `/api/chat-with-image` along with the user's text prompt. The backend forwards the image to a multimodal LLM for understanding.

### Formula Rendering Setup
Wrap AI message content in `ReactMarkdown` with `remarkMath` as a remark plugin and `rehypeKatex` as a rehype plugin. Import `katex/dist/katex.min.css` once in the app entry. This handles both inline `$...$` and block `$$...$$` formulas.

### Khmer Font Loading
Import `@fontsource-variable/noto-sans-khmer` in the app entry and set it as the default font family in the global CSS. This ensures Khmer script renders correctly across all components, including inside KaTeX blocks.



---

## Implementation notes (v0.1)

* **Streaming hook.** `@ai-sdk/react`'s `useChat` speaks the AI-SDK data-stream protocol.
  The backend emits typed SSE events instead, so `src/hooks/useChatStream.ts` keeps the
  same surface (`messages`, `handleSubmit`, `isLoading`, citation `data`, tool state) and
  parses those events directly. Swap in `useChat` if the backend ever moves to that
  protocol.
* **Explain panel** renders the formulas actually present in the task block
  (`extractFormulas`) and offers a follow-up prompt, instead of a second model call.
* **Plot rendering** is an inline SVG polyline (`components/PlotView.tsx`) fed by the
  `plot_function` tool spec, so no charting dependency is required yet.
* **Dev auth.** The UI calls `/api/auth/dev-token` once per session and stores the JWT in
  `sessionStorage`; set `ALLOW_DEV_TOKEN=false` and add a real login before shipping.

---

## UI system (v0.3) — TailGrids AI Chat layout

Source of record: `https://21st.dev/@tailgrids/templates/tailgrids-ai-chat`, whose live demo
is `https://aichat.demos.tailgrids.com`. The registry file itself is not public, so the
layout below was measured from the running demo's DOM (headless Chrome, `work/tools/dump.mjs`
and `work/tools/probe.mjs`) rather than guessed — the numbers are the demo's own.

### Measured geometry (kept 1:1)

| region | demo | here |
|---|---|---|
| navigation | single 300 px sidebar | **dual sidebar** — 48 px rail + 260 px contextual panel (v0.6) |
| chat surface | `bg-… m-3 h-[calc(100%-1.5rem)] rounded-xl` card inset 12 px | same (`data-testid=hero` / chat card) |
| empty state | centred `max-w-3xl`, `h1` gradient `bg-clip-text`, `text-2xl lg:text-3xl` | same (`.text-gradient`) |
| composer | `max-w-[800px]`, `rounded-3xl`, `min-h-[120px]`, textarea `pt-5 pr-2 pb-3 pl-5` | same |
| composer controls | attach + *Tools* pill bottom-left; model pill + 36 px round send bottom-right | same |
| suggestion chips | `rounded-full border px-4 py-2.5 text-sm` + `size-5` icon | same |
| history | grouped `TODAY / YESTERDAY / EARLIER`, `h-9` rows, hover-reveal "…" | moved into the Home panel |

### Surface rule (v0.4)

The app is one continuous `#202123` plane: the sidebar and the main pane share the exact
same background, the sidebar is separated only by a `1px` `border-line/50` divider, and the
main pane has **no** card chrome — no background, radius, inset margin or extra padding.
Depth comes from raised surfaces only (`#343541` composer / cards / menus on top of the
plane), so the interface reads as a single seamless sheet.

### Layout skeleton (v0.5)

One full-height column, identical in both states, so nothing shifts when a new chat becomes
a conversation:

```
<div class="flex h-dvh overflow-hidden">
  <aside  w-[300px] shrink-0 />                     ← rail, border-r/50 divider
  <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
    <main class="flex min-h-0 flex-1 flex-col overflow-hidden">
          <region class="flex min-h-0 flex-1 flex-col overflow-y-auto">
         EmptyState  → inner block `my-auto` (centred in the space above the composer)
         Conversation → message list (the only scroller in a chat)
      </region>
      <div data-testid="composer-dock" class="shrink-0 px-3 pt-1 pb-2">
        <Composer />                                  ← always docked, never scrolls
      </div>
    </main>
  </div>
</div>
```

Bottom spacing on the composer dock: `pb-[max(1rem,env(safe-area-inset-bottom))]` with
`md:pb-[max(2rem,env(safe-area-inset-bottom))]` — 16 px on phones (plus the notch inset) and
32 px from `md` up. `index.html` carries `viewport-fit=cover` so the inset is real.

Rules this encodes: `flex: 1` + `min-height: 0` on every vertical link (otherwise a flex child
refuses to shrink and the page scrolls instead of the thread); exactly one scroller per state;
the composer lives outside the scroller with `shrink-0`. Verified gaps: 32 px on desktop (1440/1280/768 px wide), 16 px at 390 px, composer card
800×123 at `rounded-3xl` on desktop and 366×120 on the phone, horizontally centred
(`offCentre 0`), `dockTop` identical (`646`) before and after the first message, page
`scrollHeight - innerHeight = 0` (nothing clipped, no page scrolling). The e2e suite asserts all four (`composer docked in new-chat state too`,
`welcome block centred above the composer`, `no layout shift new chat → conversation`,
`only the thread scrolls, composer stays fixed`, `mobile: docked composer…`).

### Components

| file | role |
|---|---|
| `bolt/Rail.tsx` | 48 px icon rail: brand, 5 sections with tooltips, profile at the bottom |
| `bolt/SecondaryPanel.tsx` | 260 px contextual panel: home / grades / exercises / history / settings (text-only rows) |
| `bolt/SearchDialog.tsx` | centred search box (Esc closes, Enter opens the first hit) |
| `bolt/EmptyState.tsx` | gradient headline + composer + 4 chips |
| `bolt/Composer.tsx` | textarea + attach + tools menu + model pill + send/stop |
| `bolt/ModelSelector.tsx` | model pill + `role=listbox` popover |
| `bolt/Conversation.tsx` | avatar'd assistant turns, right-aligned user bubbles, copy / regenerate |
| `bolt/TaskCard.tsx`, `ToolPanel.tsx`, `Citations.tsx` | answer blocks, tool artefacts, sources |
| `bolt/DrawModal.tsx` | canvas → `/api/chat-with-image` |

The template's "Projects" rail is repurposed as the grade rail (ថ្នាក់ទី ៧–១២): clicking a
grade sends a real starter prompt, so the slot carries live behaviour instead of a fake count.
The *Tools* pill opens our real tools (solve / plot / molecule / root / arithmetic), each of
which just inserts a prompt that triggers the matching backend tool.

Deleted with this restyle: `GlowRays` (the template has no glow), `HistoryDrawer`, `Sidebar`
(→ dual navigation), `PromptInput` (→ `Composer`), `HeroChat` (→ `EmptyState`).

### Profile (v0.7)

The account picture is `frontend/src/img/profile.png` (736×981, opaque) — rendered
`size-8 rounded-full object-cover` on the rail's bottom button and in the Settings → គណនី card,
so the portrait is cropped to a circle rather than squashed. Note the asset is ~1 MB; it ships
as-is (Vite hashes it, no inlining).

### No navbar (v0.7)

The conversation no longer has a top bar — no title strip, no `gpt-4o-mini` badge. The chat is
just the scroll region plus the docked composer, so the thread starts at the very top of the
column. The pencil (canvas) action moved into the 48 px rail (`data-testid=rail-draw`), next to
the five sections; on mobile a floating `mobile-menu` button (top-left, `lg:hidden`) opens the
navigation drawer since the header used to carry it.

Sidebar rows are text-only — the Plus, Search, chat-bubble and refresh glyphs are gone. Search
opens `SearchDialog`, a centred modal (`max-w-xl`, top at ~18vh) with a live-filtered list of
conversations: Esc closes it, Enter opens the first result.

### Dual sidebar navigation (v0.6)

```
<nav>  Rail          48px   fixed, icon-only: Home · Grades · Exercises · History · Settings
                            tooltips on hover/focus, aria-current on the active item,
                            profile photo (`src/img/profile.png`, `object-cover` in a 32 px circle) pinned to the bottom
<div>  panel slot    w: 0 → 268px   transition-[width] 200ms ease-out, overflow-hidden
                            so <main> reflows smoothly instead of jumping
<aside> SecondaryPanel 260px, rounded-xl, 1px border — body follows the rail selection
```

Branding: the rail has **no logo mark of any kind** — no image, no monogram box; it opens
straight into the nav icons. The first section is labelled **Pkay Math AI** in both its
tooltip and its panel header, so the product name lives in the navigation itself. In the
thread the assistant turn is marked with a small `#40414F` circle + `P` (not a light box).
`frontend/src/img/logo.png` remains on disk but unreferenced, so Vite ships no logo asset.

Behaviour (`App.selectNav`): the rail is permanently visible on desktop and the panel
**starts collapsed**; clicking an icon opens it, clicking the *same* icon closes it, clicking a
different icon swaps the content in place. Panel bodies:

| rail item | panel |
|---|---|
| **Pkay Math AI** (home icon) | New chat · Search · recent conversations grouped by day |
| Grade Library | ថ្នាក់ទី 7–12 → sends a starter prompt |
| Exercises | subject categories (ពិជគណិត, ធរណីមាត្រ, ត្រីកោណមាត្រ, គីមីវិទ្យា, នព្វន្ធ, ស្ថិតិ) |
| Learning History | every conversation with date + message count, per-row delete (`DELETE /api/conversations/{id}`) |
| Settings | account, default model (real selector), app actions, version |

Mobile (`< lg`) hides the rail and renders rail + panel together in an overlay drawer opened
from the chat header's menu button (308 px, `max-w-[86vw]`). Everything keeps the unified
`#202123` plane: the rail and the panel share the page background and are separated only by
1 px `border-line/50`. The chat column keeps `flex-1 min-w-0`, so no horizontal overflow
appears at any panel state.

### Palette (v0.3) — six neutral tones

| token | hex | role |
|---|---|---|
| `--color-page` | `#202123` | page / app background — **same tone as the sidebar** |
| `--color-chat` | `#343541` | raised surfaces: composer, cards, menus, modal |
| `--color-sidebar` | `#202123` | sidebar rail |
| `--color-field` | `#40414F` | input box, borders, raised controls |
| `--color-primary` | `#ECECEC` | body text, primary actions |
| `--color-secondary` | `#B4B4B4` | secondary text, labels |
| `--color-accent` | `#3B82F6` | **single accent** — the composer's send arrow only |

Derived tones (`line-soft`, `tertiary`, `elevated`) are `color-mix()` of the six, so the UI
cannot drift off-palette. Contrast: `#ECECEC` on `#343541` ≈ 9.5:1, `#B4B4B4` on
`#343541` ≈ 5.6:1, `#212121` text on an `#ECECEC` button ≈ 12.6:1 — all above WCAG AA.

The accent is deliberate and limited: one blue arrow, nothing else. Everything else must
stay neutral, and `frontend/scripts/e2e.mjs` enforces it: it walks every painting element's
`color / background-color / border-color / outline-color` and fails if a value is not one
of the six, a blend of them (the palette is neutral, so any blend keeps
`max(r,g,b) − min(r,g,b) ≤ 36`), or the single accent `#3B82F6`.

The composer box has **no focus outline**: the textarea carries
`focus:outline-none focus:ring-0 focus-visible:outline-none`, and the card no longer tints its
border on `focus-within`, so focus does not shift the box's appearance (`composer box has no
focus outline` is asserted in the e2e suite).
