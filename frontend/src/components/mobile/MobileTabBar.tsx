import { BookOpen, History, MessageCircle, Settings } from "lucide-react";

export type MobileTab = "chat" | "library" | "history" | "settings";

const TABS: { key: MobileTab; label: string; icon: typeof BookOpen }[] = [
  { key: "chat", label: "ជជែក", icon: MessageCircle },
  { key: "library", label: "បណ្ណាល័យ", icon: BookOpen },
  { key: "history", label: "ប្រវត្តិ", icon: History },
  { key: "settings", label: "កំណត់", icon: Settings },
];

interface Props {
  active: MobileTab;
  onSelect: (tab: MobileTab) => void;
}

/**
 * Android bottom navigation. Replaces the desktop rail + contextual panel: four
 * destinations, 56px tall, with the gesture-bar inset added underneath so the
 * last row is never covered by the system navigation bar.
 */
export function MobileTabBar({ active, onSelect }: Props) {
  return (
    <nav
      data-testid="mobile-tabbar"
      aria-label="ការរុករក"
      className="border-line/60 bg-page pb-safe-bottom z-40 shrink-0 border-t lg:hidden"
    >
      <ul className="flex h-14 items-stretch">
        {TABS.map((tab) => {
          const selected = tab.key === active;
          return (
            <li key={tab.key} className="flex-1">
              <button
                type="button"
                onClick={() => onSelect(tab.key)}
                data-testid={`tab-${tab.key}`}
                aria-current={selected ? "page" : undefined}
                aria-label={tab.label}
                className="group relative flex h-full w-full cursor-pointer flex-col items-center justify-center gap-1 select-none active:opacity-70"
              >
                <span
                  className={`grid h-6 w-12 place-items-center rounded-full transition-colors ${
                    selected ? "bg-field" : "bg-transparent"
                  }`}
                >
                  <tab.icon
                    className={`size-[19px] transition-colors ${
                      selected ? "text-primary" : "text-secondary"
                    }`}
                    strokeWidth={selected ? 2.2 : 1.9}
                    aria-hidden
                  />
                </span>
                <span
                  className={`text-[10.5px] leading-none font-medium ${
                    selected ? "text-primary" : "text-tertiary"
                  }`}
                >
                  {tab.label}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
