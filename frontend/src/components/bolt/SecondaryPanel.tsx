import { useMemo } from "react";
import {
  BookOpen,
  Calculator,
  FlaskConical,
  LineChart,
  Sigma,
  Target,
  Trash2,
  Triangle,
} from "lucide-react";
import profile from "../../img/profile.png";
import type { ConversationSummary } from "../../lib/api";
import { ModelSelector, type ModelOption } from "./ModelSelector";
import type { NavKey } from "./Rail";

const GRADES = [7, 8, 9, 10, 11, 12];

const EXERCISES = [
  { icon: Sigma, label: "ពិជគណិត", prompt: "សូមផ្ដល់លំហាត់ពិជគណិត ៣ សម្រាប់ថ្នាក់ទី 10 រួមជាមួយដំណោះស្រាយ" },
  { icon: Triangle, label: "ធរណីមាត្រ", prompt: "សូមផ្ដល់លំហាត់ធរណីមាត្រ ៣ សម្រាប់ថ្នាក់ទី 9 រួមជាមួយដំណោះស្រាយ" },
  { icon: LineChart, label: "ត្រីកោណមាត្រ", prompt: "សូមពន្យល់រូបមន្តត្រីកោណមាត្រសំខាន់ៗ និងលំហាត់ឧទាហរណ៍" },
  { icon: FlaskConical, label: "គីមីវិទ្យា", prompt: "សូមផ្ដល់លំហាត់គីមីវិទ្យា ៣ ស្តីពីម៉ូល និងម៉ាសម៉ូលេគុល" },
  { icon: Calculator, label: "លេខនព្វន្ធ", prompt: "សូមផ្ដល់លំហាត់ភាគរយ និងការប្រាក់ ៣ សម្រាប់ថ្នាក់ទី 8" },
  { icon: Target, label: "ស្ថិតិ", prompt: "សូមពន្យល់មធ្យម មេដ្យាន និងម៉ូដ ជាមួយលំហាត់ឧទាហរណ៍" },
];

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

function groupByDay(conversations: ConversationSummary[]) {
  const today = dayStart(new Date());
  const yesterday = today - 86_400_000;
  const buckets: { label: string; items: ConversationSummary[] }[] = [
    { label: "ថ្ងៃនេះ", items: [] },
    { label: "ម្សិលមិញ", items: [] },
    { label: "មុននេះ", items: [] },
  ];
  for (const c of conversations) {
    const t = dayStart(new Date(c.updated));
    buckets[t >= today ? 0 : t >= yesterday ? 1 : 2].items.push(c);
  }
  return buckets.filter((b) => b.items.length > 0);
}

const panelTitle: Record<NavKey, string> = {
  home: "Pkay Math AI",
  grades: "បណ្ណាល័យថ្នាក់",
  exercises: "លំហាត់",
  history: "ប្រវត្តិសិក្សា",
  settings: "ការកំណត់",
};

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <h4 className="text-secondary mb-1.5 px-1 text-[11px] font-semibold tracking-wider uppercase">
      {children}
    </h4>
  );
}

function ConversationRow({
  conversation,
  active,
  onSelect,
  onDelete,
}: {
  conversation: ConversationSummary;
  active: boolean;
  onSelect: (id: string) => void;
  onDelete?: (id: string) => void;
}) {
  return (
    <li className="group relative">
      <button
        type="button"
        onClick={() => onSelect(conversation.id)}
        data-testid="conversation-item"
        aria-current={active ? "true" : undefined}
        className={`flex h-9 w-full cursor-pointer items-center overflow-hidden rounded-lg px-2 pr-8 text-left text-[13px] transition-colors ${
          active
            ? "bg-field text-primary font-medium"
            : "text-secondary hover:bg-field/60 hover:text-primary"
        }`}
      >
        <span className="line-clamp-1">{conversation.title}</span>
      </button>
      {onDelete ? (
        <button
          type="button"
          onClick={() => onDelete(conversation.id)}
          aria-label={`លុប ${conversation.title}`}
          data-testid="conversation-delete"
          className="text-secondary hover:text-primary hover:bg-elevated absolute top-1/2 right-1 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded-md opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
        >
          <Trash2 className="size-3.5" aria-hidden />
        </button>
      ) : null}
    </li>
  );
}

function HomePanel({
  conversations,
  activeId,
  onNewChat,
  onSelect,
  onOpenSearch,
}: {
  conversations: ConversationSummary[];
  activeId?: string | null;
  onNewChat: () => void;
  onSelect: (id: string) => void;
  onOpenSearch: () => void;
}) {
  const groups = useMemo(() => groupByDay(conversations), [conversations]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="space-y-1">
        <button
          type="button"
          onClick={onNewChat}
          data-testid="new-chat"
          className="text-primary hover:bg-field flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium transition-colors"
        >
          ការសន្ទនាថ្មី
        </button>
        <button
          type="button"
          onClick={onOpenSearch}
          data-testid="search-toggle"
          className="text-primary hover:bg-field flex w-full cursor-pointer items-center rounded-lg px-2 py-2 text-sm font-medium transition-colors"
        >
          ស្វែងរក
        </button>
      </div>

      <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
        {groups.length === 0 ? (
          <p className="text-secondary px-1 text-[12.5px]">មិនទាន់មានប្រវត្តិសន្ទនាទេ។</p>
        ) : (
          <div className="space-y-3">
            {groups.map((g) => (
              <div key={g.label}>
                <Heading>{g.label}</Heading>
                <ul className="space-y-0.5">
                  {g.items.map((c) => (
                    <ConversationRow
                      key={c.id}
                      conversation={c}
                      active={c.id === activeId}
                      onSelect={onSelect}
                    />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function PanelHeader({ nav }: { nav: NavKey }) {
  return (
    <div className="border-line/50 mb-3 flex h-9 shrink-0 items-center border-b pb-2">
      <span className="text-primary text-[13px] font-semibold">{panelTitle[nav]}</span>
    </div>
  );
}

export interface SecondaryPanelProps {
  nav: NavKey | null;
  /** `panel` is the 260px desktop column; `sheet` fills the mobile bottom sheet. */
  variant?: "panel" | "sheet";
  conversations: ConversationSummary[];
  activeId?: string | null;
  onNewChat: () => void;
  onSelectConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onPrompt: (prompt: string) => void;
  models: ModelOption[];
  model: string;
  onModelChange: (id: string) => void;
  onOpenCanvas: () => void;
  onOpenSearch: () => void;
  info?: { rag_chunks: number; llm_mode: string } | null;
}

/** 260px contextual panel whose body follows the rail selection. */
export function SecondaryPanel({
  nav,
  variant = "panel",
  conversations,
  activeId,
  onNewChat,
  onSelectConversation,
  onDeleteConversation,
  onPrompt,
  models,
  model,
  onModelChange,
  onOpenCanvas,
  onOpenSearch,
  info,
}: SecondaryPanelProps) {
  if (!nav) return null;

  return (
    <aside
      data-testid="secondary-panel"
      data-panel={nav}
      aria-label={panelTitle[nav]}
      className={
        variant === "sheet"
          ? "bg-page flex w-full flex-col"
          : "bg-page border-line/50 animate-rise flex h-full w-[260px] shrink-0 flex-col rounded-xl border p-3"
      }
    >
      <PanelHeader nav={nav} />

      {nav === "home" ? (
        <HomePanel
          conversations={conversations}
          activeId={activeId}
          onNewChat={onNewChat}
          onSelect={onSelectConversation}
          onOpenSearch={onOpenSearch}
        />
      ) : null}

      {nav === "grades" ? (
        <ul className="custom-scrollbar min-h-0 flex-1 space-y-1 overflow-y-auto" data-testid="grade-list">
          {GRADES.map((g) => (
            <li key={g}>
              <button
                type="button"
                onClick={() => onPrompt(`សូមពន្យល់មេរៀនសង្ខេប ថ្នាក់ទី ${g}`)}
                className="text-secondary hover:bg-field hover:text-primary flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-[13px] transition-colors"
              >
                <BookOpen className="size-4 shrink-0" aria-hidden />
                <span className="line-clamp-1">ថ្នាក់ទី {g}</span>
                <span className="bg-field text-primary ml-auto rounded-2xl px-2 py-0.5 text-[11px] font-medium">
                  {g}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {nav === "exercises" ? (
        <ul className="custom-scrollbar min-h-0 flex-1 space-y-1 overflow-y-auto" data-testid="exercise-list">
          {EXERCISES.map((e) => (
            <li key={e.label}>
              <button
                type="button"
                onClick={() => onPrompt(e.prompt)}
                className="text-secondary hover:bg-field hover:text-primary flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-[13px] transition-colors"
              >
                <e.icon className="size-4 shrink-0" aria-hidden />
                <span className="line-clamp-1">{e.label}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {nav === "history" ? (
        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto" data-testid="history-list">
          {conversations.length === 0 ? (
            <p className="text-secondary px-1 text-[12.5px]">មិនទាន់មានសកម្មភាពទេ។</p>
          ) : (
            <ul className="space-y-0.5">
              {conversations.map((c) => (
                <li key={c.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => onSelectConversation(c.id)}
                    data-testid="conversation-item"
                    className="text-secondary hover:bg-field/60 hover:text-primary flex w-full cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="text-primary line-clamp-1 text-[12.5px] font-medium">
                        {c.title}
                      </span>
                      <span className="text-tertiary text-[11px]">
                        {new Date(c.updated).toLocaleDateString("km-KH")} · {c.message_count} សារ
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteConversation(c.id)}
                    aria-label={`លុប ${c.title}`}
                    data-testid="conversation-delete"
                    className="text-secondary hover:text-primary hover:bg-elevated absolute top-1.5 right-1 grid size-6 cursor-pointer place-items-center rounded-md opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Trash2 className="size-3" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {nav === "settings" ? (
        <div className="custom-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto">
          <div>
            <Heading>គណនី</Heading>
            <div className="border-line/50 bg-field/40 flex items-center gap-2.5 rounded-lg border p-2">
              <img
                src={profile}
                alt="គណនី"
                className="border-line size-8 shrink-0 rounded-full border object-cover"
              />
              <div className="min-w-0">
                <p className="text-primary text-[12.5px] font-semibold">សិស្ស</p>
                <p className="text-tertiary text-[11px]">
                  {info?.llm_mode ?? "guest"} · {info?.rag_chunks ?? 0} កថាខណ្ឌ
                </p>
              </div>
            </div>
          </div>

          <div>
            <Heading>ម៉ូដែល</Heading>
            <div className="border-line/50 bg-field/40 flex items-center justify-between rounded-lg border px-2 py-1">
              <span className="text-secondary max-w-[92px] truncate text-[12px]">{model}</span>
              <ModelSelector models={models} value={model} onChange={onModelChange} compact />
            </div>
          </div>

          <div>
            <Heading>កម្មវិធី</Heading>
            <div className="space-y-1">
              <button
                type="button"
                onClick={onNewChat}
                className="text-primary hover:bg-field flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-[13px] font-medium transition-colors"
              >
                ការសន្ទនាថ្មី
              </button>
              <button
                type="button"
                onClick={onOpenCanvas}
                className="text-primary hover:bg-field flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-[13px] font-medium transition-colors"
              >
                ក្តារគូរ
              </button>
            </div>
          </div>

          <p className="text-tertiary px-1 text-[11px] leading-relaxed">
            Pkay Math AI · ថ្នាក់ទី ៧–១២ · ភាសាខ្មែរ
          </p>
        </div>
      ) : null}

      <div className="border-line/50 text-tertiary mt-2 shrink-0 border-t pt-2 text-[10.5px]">
        Pkay Math AI v0.2
      </div>
    </aside>
  );
}
