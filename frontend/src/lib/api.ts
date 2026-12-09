/**
 * API client: token bootstrap, SSE chat streaming, conversation history.
 *
 * Every URL goes through `apiUrl()` so the same code works behind the Vite proxy
 * in a browser and against an absolute HTTPS origin inside the Android app.
 * The session token is kept in Keystore-backed storage on Android and in
 * sessionStorage on the web (see `lib/platform.ts`).
 */

import { markRequestFailed, markRequestOk, isTransportError } from "./network";
import { apiUrl, clearStoredToken, readToken, writeToken } from "./platform";

export interface Citation {
  chunk_id: string;
  book_id: string;
  grade: number;
  page_start: number;
  page_end: number;
  chunk_type: string;
  score: number;
  snippet: string;
}

export interface ToolCallView {
  id: string;
  name: string;
  label: string;
  arguments: Record<string, unknown>;
  status: "running" | "done" | "error";
  preview?: string;
  display?: { kind: string; [key: string]: unknown } | null;
  message?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  tools?: ToolCallView[];
  streaming?: boolean;
  error?: string;
}

export interface ConversationSummary {
  id: string;
  title: string;
  created: string;
  updated: string;
  message_count: number;
}

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** 401 retries have to be bounded so a broken session cannot loop forever. */
const MAX_AUTH_RETRIES = 1;

let cachedToken: string | null = null;

/** The dev-token bootstrap can be compiled out of a store build. */
const DEV_AUTH_ALLOWED = import.meta.env.VITE_ALLOW_DEV_AUTH !== "false";

/** Ask the backend for a token once, then reuse it for the session. */
export async function ensureToken(): Promise<string> {
  if (cachedToken) return cachedToken;
  const stored = await readToken();
  if (stored) {
    cachedToken = stored;
    return stored;
  }
  if (!DEV_AUTH_ALLOWED) {
    throw new ApiError(401, "AUTH_REQUIRED", "Sign-in required");
  }
  const res = await fetch(apiUrl("/api/auth/dev-token"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "សិស្ស" }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(res.status, body?.error?.code ?? "AUTH_FAILED", "Cannot sign in");
  }
  const data = (await res.json()) as { token: string };
  if (typeof data.token !== "string" || data.token.length < 20) {
    throw new ApiError(502, "AUTH_FAILED", "Malformed token response");
  }
  cachedToken = data.token;
  await writeToken(data.token);
  return data.token;
}

export async function clearToken(): Promise<void> {
  cachedToken = null;
  await clearStoredToken();
}

async function authFetch(path: string, init: RequestInit = {}, attempt = 0): Promise<Response> {
  const token = await ensureToken();
  let res: Response;
  try {
    res = await fetch(apiUrl(path), {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
    });
  } catch (err) {
    markRequestFailed();
    throw err;
  }
  markRequestOk();
  if (res.status === 401 && attempt < MAX_AUTH_RETRIES) {
    await clearToken();
    return authFetch(path, init, attempt + 1);
  }
  return res;
}

/** Small cache in front of the conversation list so tab switches are instant. */
let conversationsCache: { at: number; value: ConversationSummary[] } | null = null;
const CONVERSATIONS_TTL = 15_000;

export async function listConversations(force = false): Promise<ConversationSummary[]> {
  if (!force && conversationsCache && Date.now() - conversationsCache.at < CONVERSATIONS_TTL) {
    return conversationsCache.value;
  }
  const res = await authFetch("/api/conversations");
  if (!res.ok) return conversationsCache?.value ?? [];
  const data = (await res.json()) as { conversations: ConversationSummary[] };
  const value = data.conversations ?? [];
  conversationsCache = { at: Date.now(), value };
  return value;
}

export function invalidateConversations(): void {
  conversationsCache = null;
}

export async function getConversation(id: string): Promise<{ id: string; messages: StoredMessage[] }> {
  const res = await authFetch(`/api/conversations/${encodeURIComponent(id)}`);
  if (!res.ok) throw new ApiError(res.status, "NOT_FOUND", "Conversation not found");
  return res.json();
}

export async function deleteConversation(id: string): Promise<boolean> {
  const res = await authFetch(`/api/conversations/${encodeURIComponent(id)}`, { method: "DELETE" });
  invalidateConversations();
  return res.ok;
}

export interface StoredMessage {
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  created: string;
}

export interface StreamHandlers {
  onContext?: (citations: Citation[]) => void;
  onToken?: (text: string) => void;
  onToolStart?: (tool: ToolCallView) => void;
  onToolResult?: (payload: {
    id: string;
    name: string;
    ok: boolean;
    preview: string;
    display?: ToolCallView["display"];
  }) => void;
  onToolError?: (payload: { id: string; name: string; message: string }) => void;
  onDone?: (payload: { conversation_id: string; finish_reason: string; chars: number; tool_calls: number }) => void;
  onError?: (payload: { code: string; message: string }) => void;
}

/** Parse one SSE frame ("event: x\ndata: {...}"). */
function parseFrame(frame: string): { name: string; data: unknown } | null {
  let name = "";
  let data = "";
  for (const line of frame.split("\n")) {
    if (line.startsWith("event:")) name = line.slice(6).trim();
    else if (line.startsWith("data:")) data += line.slice(5).trim();
  }
  if (!name || !data) return null;
  try {
    return { name, data: JSON.parse(data) };
  } catch {
    return null;
  }
}

async function consumeStream(res: Response, handlers: StreamHandlers): Promise<void> {
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const err = body?.error ?? {};
    throw new ApiError(res.status, err.code ?? "REQUEST_FAILED", err.message ?? `HTTP ${res.status}`);
  }
  if (!res.body) throw new ApiError(500, "NO_STREAM", "Streaming is not supported by this WebView");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const parsed = parseFrame(frame);
      if (!parsed) continue;
      switch (parsed.name) {
        case "context":
          handlers.onContext?.((parsed.data as { citations: Citation[] }).citations);
          break;
        case "token":
          handlers.onToken?.((parsed.data as { text: string }).text);
          break;
        case "tool_start": {
          const d = parsed.data as {
            id: string;
            name: string;
            label: string;
            arguments: Record<string, unknown>;
          };
          handlers.onToolStart?.({ ...d, status: "running" });
          break;
        }
        case "tool_result":
          handlers.onToolResult?.(
            parsed.data as {
              id: string;
              name: string;
              ok: boolean;
              preview: string;
              display?: ToolCallView["display"];
            },
          );
          break;
        case "tool_error":
          handlers.onToolError?.(parsed.data as { id: string; name: string; message: string });
          break;
        case "done":
          handlers.onDone?.(
            parsed.data as { conversation_id: string; finish_reason: string; chars: number; tool_calls: number },
          );
          break;
        case "error":
          handlers.onError?.(parsed.data as { code: string; message: string });
          break;
        default:
          break;
      }
    }
  }
}

export async function streamChat(
  params: {
    message: string;
    conversationId?: string | null;
    grade?: number;
    model?: string;
  },
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const res = await authFetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({
      message: params.message,
      conversation_id: params.conversationId ?? null,
      grade: params.grade,
      model: params.model,
    }),
    signal,
  });
  await consumeStream(res, handlers);
}

export async function streamChatWithImage(
  params: { message: string; image: Blob },
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const form = new FormData();
  form.set("message", params.message);
  form.set("image", params.image, "drawing.png");
  const res = await authFetch("/api/chat-with-image", {
    method: "POST",
    body: form,
    headers: { Accept: "text/event-stream" },
    signal,
  });
  await consumeStream(res, handlers);
}

export async function health(): Promise<{ rag_chunks: number; llm_mode: string; model: string }> {
  try {
    const res = await fetch(apiUrl("/api/health"));
    if (!res.ok) throw new ApiError(res.status, "HEALTH_FAILED", `HTTP ${res.status}`);
    markRequestOk();
    return (await res.json()) as { rag_chunks: number; llm_mode: string; model: string };
  } catch (err) {
    if (isTransportError(err)) markRequestFailed();
    throw err;
  }
}
