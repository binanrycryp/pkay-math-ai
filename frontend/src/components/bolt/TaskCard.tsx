import { useState } from "react";
import { ChevronDown, Sparkles } from "lucide-react";
import { extractFormulas, khmerNumber, type TaskBlock } from "../../lib/tasks";
import { Formula, Markdown } from "../Markdown";

interface Props {
  task: TaskBlock;
  onAskMore?: (prompt: string) => void;
  disabled?: boolean;
}

/** One numbered answer block: markdown + KaTeX, with a collapsible detail panel. */
export function TaskCard({ task, onAskMore, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const formulas = extractFormulas(task.body);

  return (
    <article data-testid="task-card" className="border-line bg-field/35 animate-rise overflow-hidden rounded-xl border">
      <header className="border-line-soft flex items-center gap-2.5 border-b px-3.5 py-2.5">
        <span className="bg-primary text-on-primary grid size-6 shrink-0 place-items-center rounded-md text-[12px] font-bold">
          {khmerNumber(task.index)}
        </span>
        <h3 className="text-primary min-w-0 flex-1 truncate text-[14.5px] font-bold">
          {task.title}
        </h3>
        <Sparkles className="text-tertiary size-3.5 shrink-0" aria-hidden />
      </header>

      <div className="overflow-x-auto px-3.5 py-3">
        <Markdown>{task.body}</Markdown>
      </div>

      {formulas.length > 0 || onAskMore ? (
        <div className="flex justify-end px-3 pb-3">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            data-testid="explain-toggle"
            className="border-line-soft bg-field text-secondary hover:border-primary hover:text-primary flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12.5px] font-semibold transition-colors"
          >
            {open ? "បិទ" : "ពន្យល់បន្ថែម"}
            <ChevronDown className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        </div>
      ) : null}

      {open ? (
        <div
          data-testid="explain-panel"
          className="border-line-soft bg-page/40 animate-rise border-t border-dashed px-3.5 py-3"
        >
          {formulas.length > 0 ? (
            <>
              <p className="text-tertiary mb-2 text-[12px]">រូបមន្តក្នុងជំហាននេះ</p>
              <ul className="flex flex-col gap-2">
                {formulas.map((f, i) => (
                  <li
                    key={i}
                    className="border-line-soft bg-chat overflow-x-auto rounded-lg border px-2.5 py-2"
                  >
                    <Formula tex={f} />
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-tertiary text-[13px]">ជំហាននេះមិនមានរូបមន្តទេ។</p>
          )}
          {onAskMore ? (
            <button
              type="button"
              className="border-line-soft bg-field text-secondary hover:border-primary hover:text-primary mt-3 rounded-lg border px-2.5 py-1.5 text-[12.5px] font-semibold transition-colors disabled:opacity-50"
              disabled={disabled}
              onClick={() =>
                onAskMore(`សូមពន្យល់បន្ថែមអំពីជំហាន "${task.title}" ឲ្យសាមញ្ញជាងនេះ`)
              }
            >
              សួរបន្ថែមអំពីជំហាននេះ
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
