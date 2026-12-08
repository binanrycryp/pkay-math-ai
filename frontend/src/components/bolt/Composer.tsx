import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Calculator,
  FlaskConical,
  LineChart,
  Paperclip,
  Sigma,
  SlidersHorizontal,
  Square,
  Target,
} from "lucide-react";
import { ModelSelector, type ModelOption } from "./ModelSelector";

interface Props {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  onOpenCanvas: () => void;
  isLoading: boolean;
  models: ModelOption[];
  model: string;
  onModelChange: (id: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
}

/** Template tool shortcuts — each one inserts a real prompt for a backend tool. */
const TOOLS = [
  { label: "ដោះស្រាយសមីការ", icon: Sigma, prompt: "ដោះស្រាយសមីការ x^2 - 5x + 6 = 0 ជាជំហានៗ" },
  { label: "គូរក្រាហ្វ", icon: LineChart, prompt: "គូរក្រាហ្វ y = x^2 - 4" },
  { label: "ម៉ូលេគុល", icon: FlaskConical, prompt: "គូររូបម៉ូលេគុល C6H6" },
  { label: "រកឫស", icon: Target, prompt: "រកឫសនៃ f(x) = x^3 - x - 2 ក្នុងចន្លោះ [1, 2]" },
  { label: "គណនាលេខ", icon: Calculator, prompt: "គណនា (3/4 + 5/6) * 12" },
];

/** Composer card: textarea + attach + tools + model + send (TailGrids geometry). */
export function Composer({
  value,
  onChange,
  onSubmit,
  onStop,
  onOpenCanvas,
  isLoading,
  models,
  model,
  onModelChange,
  placeholder = "សួរខ្ញុំបានគ្រប់យ៉ាង…",
  autoFocus,
}: Props) {
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsRef = useRef<HTMLDivElement | null>(null);
  const taRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!toolsOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (!toolsRef.current?.contains(e.target as Node)) setToolsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setToolsOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [toolsOpen]);

  // grow with content, like the template's resize-none autoresize
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "0px";
    ta.style.height = `${Math.min(Math.max(ta.scrollHeight, 70), 220)}px`;
  }, [value]);

  const canSend = value.trim().length > 0 && !isLoading;

  return (
    <div data-testid="prompt-input" className="relative z-30 mx-auto w-full max-w-[800px]">
      <div className="border-line bg-chat relative flex min-h-[120px] flex-col rounded-3xl border shadow-[0_20px_32px_0_rgba(0,0,0,0.28)]">
        <textarea
          ref={taRef}
          rows={1}
          value={value}
          autoFocus={autoFocus}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (canSend) onSubmit();
            }
          }}
          placeholder={placeholder}
          data-testid="composer-input"
          aria-label="សាររបស់អ្នក"
          className="custom-scrollbar text-primary placeholder:text-secondary block w-full resize-none border-0 bg-transparent pt-5 pr-2 pb-3 pl-5 text-base font-normal outline-none focus:outline-none focus:ring-0 focus-visible:outline-none sm:text-lg"
          style={{ height: 70 }}
        />

        <div className="mt-auto flex items-center justify-between px-3 pt-0 pb-3">
          <div className="flex items-center">
            <button
              type="button"
              onClick={onOpenCanvas}
              data-testid="draw-open"
              title="គូររូប / ថតរូប"
              aria-label="បើកក្តារគូរ"
              className="text-primary hover:bg-elevated inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors"
            >
              <Paperclip className="size-5" aria-hidden />
            </button>

            <div className="relative" ref={toolsRef}>
              <button
                type="button"
                onClick={() => setToolsOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={toolsOpen}
                data-testid="tools-toggle"
                className="text-primary hover:bg-elevated inline-flex h-9 w-9 cursor-pointer items-center justify-center gap-2 rounded-full font-medium transition-colors md:h-auto md:w-auto md:px-3 md:py-1.5"
              >
                <SlidersHorizontal className="size-4 shrink-0" aria-hidden />
                <span className="hidden md:inline">ឧបករណ៍</span>
              </button>

              {toolsOpen ? (
                <div
                  role="menu"
                  className="border-line bg-chat absolute bottom-11 left-0 z-50 w-60 overflow-hidden rounded-xl border p-1 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.9)]"
                >
                  {TOOLS.map((t) => (
                    <button
                      key={t.label}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onChange(t.prompt);
                        setToolsOpen(false);
                        taRef.current?.focus();
                      }}
                      className="text-secondary hover:bg-field hover:text-primary flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition-colors"
                    >
                      <t.icon className="size-4 shrink-0" aria-hidden />
                      {t.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-2">
            <ModelSelector models={models} value={model} onChange={onModelChange} />

            {isLoading ? (
              <button
                type="button"
                onClick={onStop}
                data-testid="stop-btn"
                aria-label="ឈប់"
                className="border-line text-primary hover:bg-elevated inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors"
              >
                <Square className="size-4 fill-current" aria-hidden />
              </button>
            ) : (
              <button
                type="button"
                onClick={onSubmit}
                disabled={!canSend}
                data-testid="send-btn"
                aria-label="ផ្ញើ"
                className={`inline-flex size-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                  canSend
                    ? "bg-primary text-accent cursor-pointer hover:opacity-90"
                    : "bg-field text-secondary cursor-not-allowed opacity-50"
                }`}
              >
                <ArrowUp
                  className={`size-5 ${canSend ? "text-accent" : ""}`}
                  strokeWidth={2.4}
                  aria-hidden
                />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
