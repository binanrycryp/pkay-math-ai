import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Copy, RefreshCw } from "lucide-react";
import type { ChatMessage } from "../../lib/api";
import { parseTasks } from "../../lib/tasks";
import { Markdown } from "../Markdown";
import { Citations } from "./Citations";
import { TaskCard } from "./TaskCard";
import { ToolPanel } from "./ToolPanel";

interface Props {
  messages: ChatMessage[];
  toolStatus: string | null;
  onAskMore: (prompt: string) => void;
  isLoading: boolean;
}

function CopyButton({ text, label = "ចម្លង" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        } catch {
          /* clipboard blocked */
        }
      }}
      aria-label={label}
      title={label}
      className="text-secondary hover:bg-field hover:text-primary inline-flex size-7 cursor-pointer items-center justify-center rounded-lg transition-colors"
    >
      {done ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
    </button>
  );
}

function AssistantTurn({
  message,
  onAskMore,
  isLoading,
  regenerate,
}: {
  message: ChatMessage;
  onAskMore: (prompt: string) => void;
  isLoading: boolean;
  regenerate?: string;
}) {
  const { tasks, preamble } = parseTasks(message.content);
  const empty = message.content.trim() === "";

  return (
    <article className="animate-rise flex gap-3">
      <span className="border-line/50 bg-field text-primary mt-0.5 grid size-8 shrink-0 place-items-center rounded-full border text-[12px] font-semibold">
        P
      </span>

      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex items-center gap-2">
          <span className="text-primary text-[13px] font-semibold">Pkay Math AI</span>
          {message.streaming ? (
            <span className="border-line-soft border-t-primary size-3 animate-spin rounded-full border-2" />
          ) : null}
        </div>

        <div className="flex flex-col gap-2.5">
          <ToolPanel tools={message.tools} />

          {preamble ? (
            <div className="text-primary max-w-full">
              <Markdown>{preamble}</Markdown>
            </div>
          ) : null}

          {tasks.map((t) => (
            <TaskCard
              key={`${message.id}-${t.index}`}
              task={t}
              onAskMore={onAskMore}
              disabled={isLoading}
            />
          ))}

          {empty && message.streaming ? (
            <div className="text-secondary border-line-soft bg-field/50 flex w-fit items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[12.5px]">
              <span className="border-line-soft border-t-primary size-3.5 animate-spin rounded-full border-2" />
              កំពុងគិត…
            </div>
          ) : null}

          {message.error ? (
            <div className="border-primary/60 text-primary flex w-fit items-center gap-2 rounded-lg border border-dashed px-2.5 py-1.5 text-[12.5px] font-medium">
              <AlertCircle className="size-3.5" aria-hidden />
              {message.error}
            </div>
          ) : null}

          <Citations citations={message.citations} />
        </div>

        {!message.streaming && !message.error ? (
          <div className="mt-2 flex items-center gap-1">
            <CopyButton text={message.content} />
            {regenerate ? (
              <button
                type="button"
                onClick={() => onAskMore(regenerate)}
                disabled={isLoading}
                aria-label="សួរម្ដងទៀត"
                title="សួរម្ដងទៀត"
                className="text-secondary hover:bg-field hover:text-primary inline-flex size-7 cursor-pointer items-center justify-center rounded-lg transition-colors disabled:opacity-40"
              >
                <RefreshCw className="size-3.5" aria-hidden />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function Conversation({ messages, toolStatus, onAskMore, isLoading }: Props) {
  const endRef = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(true);

  useEffect(() => {
    if (pinned) endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages, pinned, toolStatus]);

  const lastUserBefore = (index: number) => {
    for (let i = index - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m.role === "user") return m.content;
    }
    return undefined;
  };

  return (
    <div
      data-testid="conversation"
      className="custom-scrollbar min-h-0 flex-1 overflow-y-auto"
      onScroll={(e) => {
        const el = e.currentTarget;
        setPinned(el.scrollHeight - el.scrollTop - el.clientHeight < 120);
      }}
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-7 px-4 py-6 sm:px-6">
        {messages.map((m, i) =>
          m.role === "user" ? (
            <div key={m.id} className="animate-rise flex flex-col items-end gap-1">
              <div className="bg-field text-primary max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5">
                <Markdown>{m.content}</Markdown>
              </div>
              <CopyButton text={m.content} label="ចម្លងសារ" />
            </div>
          ) : (
            <div key={m.id} aria-live="polite">
              <AssistantTurn
                message={m}
                onAskMore={onAskMore}
                isLoading={isLoading}
                regenerate={lastUserBefore(i)}
              />
            </div>
          ),
        )}

        {toolStatus ? (
          <div className="text-secondary border-line-soft bg-field/50 flex w-fit items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[12.5px]">
            <span className="border-line-soft border-t-primary size-3.5 animate-spin rounded-full border-2" />
            {toolStatus}
          </div>
        ) : null}

        <div ref={endRef} className="h-1" />
      </div>
    </div>
  );
}
