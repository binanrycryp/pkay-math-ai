/**
 * `useChatStream` — the frontend's chat state machine.
 *
 * Mirrors the surface of `useChat` from `@ai-sdk/react` (messages, handleSubmit,
 * isLoading, data, onToolCall) but parses our typed SSE events instead of the AI-SDK
 * data-stream protocol, so tool progress, SVG molecules and plot specs survive intact.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  getConversation,
  streamChat,
  streamChatWithImage,
  type ChatMessage,
  type Citation,
  type ToolCallView,
} from "../lib/api";
import { isTransportError } from "../lib/network";

const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `m_${Math.random().toString(36).slice(2)}`;

export interface SubmitOptions {
  /** model id picked in the UI model selector */
  model?: string;
}

export interface UseChatStream {
  messages: ChatMessage[];
  isLoading: boolean;
  error: string | null;
  citations: Citation[];
  toolStatus: string | null;
  conversationId: string | null;
  handleSubmit: (text: string, options?: SubmitOptions) => Promise<void>;
  handleImageSubmit: (text: string, image: Blob) => Promise<void>;
  stop: () => void;
  reset: () => void;
  loadConversation: (id: string) => Promise<void>;
}

export function useChatStream(): UseChatStream {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [toolStatus, setToolStatus] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const assistantIdRef = useRef<string | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const patchAssistant = useCallback((patch: (msg: ChatMessage) => ChatMessage) => {
    const id = assistantIdRef.current;
    if (!id) return;
    setMessages((prev) => prev.map((m) => (m.id === id ? patch(m) : m)));
  }, []);

  const run = useCallback(
    async (text: string, image?: Blob, model?: string) => {
      const trimmed = text.trim();
      if (!trimmed && !image) return;

      setError(null);
      setCitations([]);
      setToolStatus(null);
      setIsLoading(true);

      const userMsg: ChatMessage = { id: uid(), role: "user", content: trimmed || "មើលរូបភាពនេះ" };
      const assistantMsg: ChatMessage = {
        id: uid(),
        role: "assistant",
        content: "",
        streaming: true,
        tools: [],
      };
      assistantIdRef.current = assistantMsg.id;
      setMessages((prev) => [...prev, userMsg, assistantMsg]);

      const controller = new AbortController();
      abortRef.current = controller;

      const handlers = {
        onContext: (c: Citation[]) => {
          setCitations(c);
          patchAssistant((m) => ({ ...m, citations: c }));
        },
        onToken: (t: string) => patchAssistant((m) => ({ ...m, content: m.content + t })),
        onToolStart: (tool: ToolCallView) => {
          setToolStatus(tool.label);
          patchAssistant((m) => ({ ...m, tools: [...(m.tools ?? []), tool] }));
        },
        onToolResult: (p: {
          id: string;
          name: string;
          ok: boolean;
          preview: string;
          display?: ToolCallView["display"];
        }) => {
          setToolStatus(null);
          patchAssistant((m) => ({
            ...m,
            tools: (m.tools ?? []).map((t) =>
              t.id === p.id ? { ...t, status: p.ok ? "done" : "error", preview: p.preview, display: p.display } : t,
            ),
          }));
        },
        onToolError: (p: { id: string; name: string; message: string }) => {
          setToolStatus(null);
          patchAssistant((m) => ({
            ...m,
            tools: (m.tools ?? []).map((t) =>
              t.id === p.id ? { ...t, status: "error", message: p.message } : t,
            ),
          }));
        },
        onDone: (p: { conversation_id: string }) => {
          setConversationId(p.conversation_id);
          patchAssistant((m) => ({ ...m, streaming: false }));
        },
        onError: (p: { message: string }) => {
          setToolStatus(null);
          setError(p.message);
          patchAssistant((m) => ({ ...m, streaming: false, error: p.message }));
        },
      };

      try {
        if (image) {
          await streamChatWithImage({ message: trimmed, image }, handlers, controller.signal);
        } else {
          await streamChat(
            { message: trimmed, conversationId, grade: undefined, model },
            handlers,
            controller.signal,
          );
        }
      } catch (err) {
        if ((err as Error).name === "AbortError") {
          patchAssistant((m) => ({ ...m, streaming: false }));
        } else {
          const message =
            err instanceof ApiError
              ? `${err.code}: ${err.message}`
              : isTransportError(err)
                ? "គ្មានការតភ្ជាប់។ សូមពិនិត្យអ៊ីនធឺណិត ហើយព្យាយាមម្ដងទៀត។"
                : "មានបញ្ហា។ សូមព្យាយាមម្ដងទៀត។";
          setError(message);
          patchAssistant((m) => ({ ...m, streaming: false, error: message }));
        }
      } finally {
        patchAssistant((m) => ({ ...m, streaming: false }));
        setIsLoading(false);
        setToolStatus(null);
        abortRef.current = null;
      }
    },
    [conversationId, patchAssistant],
  );

  const handleSubmit = useCallback(
    (text: string, options?: SubmitOptions) => run(text, undefined, options?.model),
    [run],
  );
  const handleImageSubmit = useCallback((text: string, image: Blob) => run(text, image), [run]);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    setIsLoading(false);
    setToolStatus(null);
  }, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setMessages([]);
    setCitations([]);
    setError(null);
    setConversationId(null);
    setIsLoading(false);
    setToolStatus(null);
  }, []);

  const loadConversation = useCallback(async (id: string) => {
    try {
      const data = await getConversation(id);
      setMessages(
        data.messages
          .filter((m) => m.role === "user" || m.role === "assistant")
          .map((m) => ({ id: m.id, role: m.role as "user" | "assistant", content: m.content })),
      );
      setConversationId(id);
      setCitations([]);
      setError(null);
    } catch (err) {
      setError(
        isTransportError(err)
          ? "គ្មានការតភ្ជាប់។ សូមពិនិត្យអ៊ីនធឺណិត។"
          : err instanceof ApiError
            ? `មិនអាចបើកការសន្ទនានេះបានទេ (${err.code})`
            : "មិនអាចបើកការសន្ទនានេះបានទេ",
      );
    }
  }, []);

  return {
    messages,
    isLoading,
    error,
    citations,
    toolStatus,
    conversationId,
    handleSubmit,
    handleImageSubmit,
    stop,
    reset,
    loadConversation,
  };
}
