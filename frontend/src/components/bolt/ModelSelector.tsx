import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Cpu } from "lucide-react";

export interface ModelOption {
  id: string;
  label: string;
  hint?: string;
}

interface Props {
  models: ModelOption[];
  value: string;
  onChange: (id: string) => void;
  compact?: boolean;
}

/** Rounded model pill + popover list (TailGrids composer control). */
export function ModelSelector({ models, value, onChange, compact }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const current = models.find((m) => m.id === value) ?? models[0];

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="ជ្រើសរើសម៉ូដែល"
        data-testid="model-selector"
        className="text-primary hover:bg-elevated inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-full px-2 text-sm font-medium transition-colors sm:px-3"
      >
        <Cpu className="text-primary size-4 shrink-0" aria-hidden />
        <span className={compact ? "hidden sm:inline" : "hidden sm:inline"}>
          {current?.label ?? "model"}
        </span>
        <ChevronDown
          className={`text-secondary size-4 shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>

      {open ? (
        <div
          role="listbox"
          aria-label="ម៉ូដែល"
          className="border-line bg-chat absolute right-0 bottom-11 z-50 w-64 overflow-hidden rounded-xl border p-1 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.9)]"
        >
          {models.map((m) => {
            const selected = m.id === (current?.id ?? "");
            return (
              <button
                key={m.id}
                type="button"
                role="option"
                aria-selected={selected}
                data-testid="model-option"
                onClick={() => {
                  onChange(m.id);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                  selected ? "bg-field text-primary" : "text-secondary hover:bg-field/60 hover:text-primary"
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold">{m.label}</span>
                  {m.hint ? (
                    <span className="text-tertiary block truncate text-[11.5px]">{m.hint}</span>
                  ) : null}
                </span>
                {selected ? <Check className="size-4 shrink-0" aria-hidden /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
