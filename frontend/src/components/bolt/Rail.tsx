import {
  BookOpen,
  Home,
  History,
  PenLine,
  PenSquare,
  Settings,
  type LucideIcon,
} from "lucide-react";
import profile from "../../img/profile.png";

export type NavKey = "home" | "grades" | "exercises" | "history" | "settings";

export const NAV_ITEMS: { key: NavKey; label: string; icon: LucideIcon }[] = [
  { key: "home", label: "Pkay Math AI", icon: Home },
  { key: "grades", label: "បណ្ណាល័យថ្នាក់", icon: BookOpen },
  { key: "exercises", label: "លំហាត់", icon: PenSquare },
  { key: "history", label: "ប្រវត្តិសិក្សា", icon: History },
  { key: "settings", label: "ការកំណត់", icon: Settings },
];

interface Props {
  active: NavKey | null;
  open: boolean;
  onSelect: (key: NavKey) => void;
  onOpenCanvas: () => void;
  className?: string;
}

/** 48px icon-only navigation rail with tooltips and a profile button at the bottom. */
export function Rail({ active, open, onSelect, onOpenCanvas, className = "" }: Props) {
  return (
    <nav
      data-testid="nav-rail"
      aria-label="ការរុករកមេ"
      className={`bg-page border-line/50 relative z-40 flex h-full w-12 shrink-0 flex-col items-center border-r py-3 ${className}`}
    >
      <ul className="flex flex-col items-center gap-1">
        {NAV_ITEMS.map((item) => {
          const isActive = active === item.key && open;
          return (
            <li key={item.key}>
              <button
                type="button"
                onClick={() => onSelect(item.key)}
                data-testid={`nav-${item.key}`}
                data-active={isActive ? "true" : "false"}
                aria-label={item.label}
                aria-current={isActive ? "page" : undefined}
                aria-expanded={active === item.key ? open : false}
                className={`group relative grid size-9 cursor-pointer place-items-center rounded-lg transition-colors ${
                  isActive
                    ? "bg-field text-primary"
                    : "text-secondary hover:bg-field/60 hover:text-primary"
                }`}
              >
                <item.icon className="size-5" aria-hidden />
                <span
                  role="tooltip"
                  className="border-line bg-chat text-primary pointer-events-none absolute top-1/2 left-[calc(100%+8px)] z-50 -translate-y-1/2 rounded-md border px-2 py-1 text-[11.5px] font-semibold whitespace-nowrap opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
                >
                  {item.label}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {/* the pencil moved here when the chat navbar was removed */}
      <div className="mt-1">
        <button
          type="button"
          onClick={onOpenCanvas}
          data-testid="rail-draw"
          aria-label="ក្តារគូរ"
          className="group text-secondary hover:bg-field/60 hover:text-primary relative grid size-9 cursor-pointer place-items-center rounded-lg transition-colors"
        >
          <PenLine className="size-5" aria-hidden />
          <span
            role="tooltip"
            className="border-line bg-chat text-primary pointer-events-none absolute top-1/2 left-[calc(100%+8px)] z-50 -translate-y-1/2 rounded-md border px-2 py-1 text-[11.5px] font-semibold whitespace-nowrap opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
          >
            ក្តារគូរ
          </span>
        </button>
      </div>

      <div className="mt-auto pt-2">
        <button
          type="button"
          onClick={() => onSelect("settings")}
          data-testid="rail-profile"
          aria-label="គណនី"
          className="group relative grid size-8 place-items-center rounded-full"
        >
          <img
            src={profile}
            alt="គណនី"
            data-testid="profile-photo"
            className="border-line size-8 rounded-full border object-cover"
          />
          <span
            role="tooltip"
            className="border-line bg-chat text-primary pointer-events-none absolute top-1/2 left-[calc(100%+8px)] z-50 -translate-y-1/2 rounded-md border px-2 py-1 text-[11.5px] font-semibold whitespace-nowrap opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100"
          >
            គណនី
          </span>
        </button>
      </div>
    </nav>
  );
}
