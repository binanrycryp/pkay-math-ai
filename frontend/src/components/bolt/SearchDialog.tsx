import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import type { ConversationSummary } from "../../lib/api";

interface Props {
  open: boolean;
  onClose: () => void;
  conversations: ConversationSummary[];
  onSelect: (id: string) => void;
}

/** Centred search dialog: filters the conversation list as you type. */
export function SearchDialog({ open, onClose, conversations, onSelect }: Props) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    const id = window.setTimeout(() => inputRef.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const results = (q ? conversations.filter((c) => c.title.toLowerCase().includes(q)) : conversations).slice(
    0,
    8,
  );

  return (
    <div className="fixed inset-0 z-60 flex items-start justify-center px-4 pt-[18vh]" data-testid="search-dialog">
      <div className="bg-page/80 absolute inset-0 backdrop-blur-sm" onClick={onClose} aria-hidden />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="ស្វែងរកការសន្ទនា"
        className="border-line bg-chat animate-rise relative w-full max-w-xl overflow-hidden rounded-2xl border shadow-[0_32px_80px_-24px_rgba(0,0,0,0.9)]"
      >
        <div className="border-line/60 flex items-center gap-2.5 border-b px-4 py-3">
          <Search className="text-secondary size-4 shrink-0" aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && results[0]) {
                onSelect(results[0].id);
                onClose();
              }
            }}
            placeholder="ស្វែងរកការសន្ទនា…"
            aria-label="ស្វែងរកការសន្ទនា"
            data-testid="search-input"
            className="text-primary placeholder:text-secondary w-full bg-transparent text-[15px] outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="បិទ"
            className="text-secondary hover:text-primary hover:bg-field grid size-7 shrink-0 cursor-pointer place-items-center rounded-md transition-colors"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <div className="custom-scrollbar max-h-[50vh] overflow-y-auto p-2">
          {results.length === 0 ? (
            <p className="text-secondary px-2 py-6 text-center text-[13px]">
              រកមិនឃើញការសន្ទនាទេ។
            </p>
          ) : (
            <ul className="space-y-0.5">
              {results.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    data-testid="search-result"
                    onClick={() => {
                      onSelect(c.id);
                      onClose();
                    }}
                    className="hover:bg-field w-full cursor-pointer rounded-lg px-2.5 py-2 text-left transition-colors"
                  >
                    <span className="text-primary line-clamp-1 text-[13.5px] font-medium">
                      {c.title}
                    </span>
                    <span className="text-tertiary text-[11px]">
                      {new Date(c.updated).toLocaleDateString("km-KH")} · {c.message_count} សារ
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
