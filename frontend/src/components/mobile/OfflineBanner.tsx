import { RefreshCw, WifiOff } from "lucide-react";

interface Props {
  show: boolean;
  onRetry: () => void;
}

/** Thin inline banner shown while the device reports no connectivity. */
export function OfflineBanner({ show, onRetry }: Props) {
  if (!show) return null;
  return (
    <div
      data-testid="offline-banner"
      role="status"
      className="border-line/60 bg-field/70 text-secondary flex shrink-0 items-center gap-2 border-b px-3 py-1.5 text-[11.5px]"
    >
      <WifiOff className="size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 truncate">គ្មានការភ្ជាប់អ៊ីនធឺណិត · សារនឹងបញ្ជូនពេលភ្ជាប់ឡើងវិញ</span>
      <button
        type="button"
        onClick={onRetry}
        className="text-primary inline-flex cursor-pointer items-center gap-1 font-semibold"
      >
        <RefreshCw className="size-3" aria-hidden />
        ព្យាយាម
      </button>
    </div>
  );
}
