import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

interface Props {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Bottom sheet used for every secondary destination on phones. It owns a back
 * button handler, an Escape key handler and the safe-area padding, so callers
 * only supply content.
 */
export function BottomSheet({ open, title, onClose, children }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end lg:hidden" data-testid="bottom-sheet">
      <div
        className="bg-page/70 absolute inset-0 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="border-line bg-page animate-rise pb-safe-bottom relative flex max-h-[85dvh] w-full flex-col rounded-t-2xl border-t shadow-[0_-24px_60px_-24px_rgba(0,0,0,0.9)]"
      >
        <div className="relative shrink-0 pt-2.5">
          <span className="bg-line mx-auto block h-1 w-10 rounded-full" aria-hidden />
          <div className="flex items-center justify-between px-4 pt-2 pb-1">
            <h2 className="text-primary text-[15px] font-semibold">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="បិទ"
              className="text-secondary hover:bg-field active:bg-field grid size-9 cursor-pointer place-items-center rounded-full"
            >
              <X className="size-4.5" aria-hidden />
            </button>
          </div>
        </div>
        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-3 pb-4">{children}</div>
      </div>
    </div>
  );
}
