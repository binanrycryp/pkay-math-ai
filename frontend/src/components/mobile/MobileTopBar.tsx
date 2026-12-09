import { PenSquare, WifiOff } from "lucide-react";

interface Props {
  title?: string;
  subtitle?: string;
  onNewChat: () => void;
  offline?: boolean;
}

/**
 * Compact app bar for phones: brand mark, the current thread title and a single
 * primary action. It sits inside the status-bar safe area so the system clock
 * never overlaps the controls.
 */
export function MobileTopBar({ title = "Pkay Math AI", subtitle, onNewChat, offline }: Props) {
  return (
    <header
      data-testid="mobile-topbar"
      className="border-line/50 bg-page/95 pt-safe-top sticky top-0 z-30 shrink-0 border-b backdrop-blur-md lg:hidden"
    >
      <div className="flex h-12 items-center gap-2.5 px-3">
        <span
          aria-hidden
          className="border-line/60 bg-field text-primary grid size-7 shrink-0 place-items-center rounded-lg border text-[12px] font-bold"
        >
          P
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-primary truncate text-[14px] leading-5 font-semibold">{title}</p>
          {subtitle ? (
            <p className="text-tertiary truncate text-[11px] leading-4">{subtitle}</p>
          ) : null}
        </div>
        {offline ? (
          <span
            className="text-secondary bg-field/60 grid size-8 place-items-center rounded-full"
            title="គ្មានការភ្ជាប់អ៊ីនធឺណិត"
          >
            <WifiOff className="size-4" aria-hidden />
            <span className="sr-only">គ្មានការភ្ជាប់អ៊ីនធឺណិត</span>
          </span>
        ) : null}
        <button
          type="button"
          onClick={onNewChat}
          aria-label="ការសន្ទនាថ្មី"
          data-testid="mobile-new-chat"
          className="text-primary border-line hover:bg-field active:bg-field grid size-9 cursor-pointer place-items-center rounded-full border"
        >
          <PenSquare className="size-4" aria-hidden />
        </button>
      </div>
    </header>
  );
}
