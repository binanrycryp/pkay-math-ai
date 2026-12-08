/**
 * API client: token bootstrap, SSE chat streaming, conversation history.
 *
 * The backend emits typed SSE frames (`event: <name>` + `data: <json>`). `useChat` from
 * `@ai-sdk/react` expects the AI-SDK data-stream protocol, so `useChatStream` mirrors its
 * surface (messages, handleSubmit, isLoading, data, onToolCall) on top of this parser.
 */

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

const TOKEN_KEY = "khmer-stem-token";
let cachedToken: string | null = null;

/** Ask the backend for a dev JWT once, then reuse it for the session. */
export async function ensureToken(): Promise<string> {
  if (cachedToken) return cachedToken;
  const stored = sessionStorage.getItem(TOKEN_KEY);
  if (stored) {
    cachedToken = stored;
    return stored;
  }
  const res = await fetch("/api/auth/dev-token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "សិស្ស" }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(res.status, body?.error?.code ?? "AUTH_FAILED", "Cannot sign in");
  }
  const data = (await res.json()) as { token: string };
  cachedToken = data.token;
  sessionStorage.setItem(TOKEN_KEY, data.token);
  return data.token;
}

export function clearToken() {
  cachedToken = null;
  sessionStorage.removeItem(TOKEN_KEY);
}

async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await ensureToken();
  const res = await fetch(path, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) {
    clearToken();
    const retryToken = await ensureToken();
    return fetch(path, {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: `Bearer ${retryToken}` },
    });
  }
  return res;
}

export async function listConversations(): Promise<ConversationSummary[]> {
  const res = await authFetch("/api/conversations");
  if (!res.ok) return [];
  const data = (await res.json()) as { conversations: ConversationSummary[] };
  return data.conversations ?? [];
}

export async function getConversation(id: string): Promise<{ id: string; messages: StoredMessage[] }> {
  const res = await authFetch(`/api/conversations/${id}`);
  if (!res.ok) throw new ApiError(res.status, "NOT_FOUND", "Conversation not found");
  return res.json();
}

export async function deleteConversation(id: string): Promise<boolean> {
  const res = await authFetch(`/api/conversations/${id}`, { method: "DELETE" });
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
  if (!res.body) throw new ApiError(500, "NO_STREAM", "Streaming is not supported by this browser");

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
  const res = await fetch("/api/health");
  return res.json();
}
