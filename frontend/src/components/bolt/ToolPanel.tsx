import { Check, TriangleAlert } from "lucide-react";
import type { ToolCallView } from "../../lib/api";
import { Formula } from "../Markdown";
import { PlotView, type PlotSpec } from "../PlotView";

interface Step {
  description: string;
  latex: string;
}

function ToolDisplay({ display }: { display: ToolCallView["display"] }) {
  if (!display) return null;
  const kind = String(display.kind ?? "");

  if (kind === "latex" || kind === "value") {
    return (
      <div className="border-line-soft bg-chat mt-2 overflow-x-auto rounded-lg border px-3 py-2.5">
        <Formula tex={String(display.latex ?? "")} />
      </div>
    );
  }

  if (kind === "roots") {
    const roots = (display.roots as number[] | undefined) ?? [];
    return (
      <div className="border-line-soft bg-chat mt-2 rounded-lg border px-3 py-2.5">
        <p className="text-tertiary mb-1.5 text-[12px]">
          ឫស ({roots.length}) · {String(display.method ?? "analytic")}
        </p>
        <ol className="flex list-decimal flex-col gap-1 pl-5">
          {roots.map((r, i) => (
            <li key={i}>
              <Formula tex={`x_{${i + 1}} = ${Number(r).toFixed(6)}`} display={false} />
            </li>
          ))}
        </ol>
      </div>
    );
  }

  if (kind === "steps") {
    const steps = (display.steps as Step[] | undefined) ?? [];
    return (
      <div className="border-line-soft bg-chat mt-2 rounded-lg border px-3 py-2.5">
        <ol className="flex list-decimal flex-col gap-2.5 pl-5">
          {steps.map((s, i) => (
            <li key={i}>
              <p className="text-tertiary mb-1 text-[12px]">{s.description}</p>
              <Formula tex={s.latex} />
            </li>
          ))}
        </ol>
      </div>
    );
  }

  if (kind === "plot") {
    const spec = display.spec as PlotSpec | undefined;
    if (!spec) return null;
    return (
      <div className="border-line-soft bg-chat mt-2 rounded-lg border p-3">
        <PlotView spec={spec} />
      </div>
    );
  }

  if (kind === "svg") {
    const svg = String(display.svg ?? "");
    if (!svg.startsWith("<svg")) return null;
    return (
      <div className="border-line-soft bg-chat mt-2 rounded-lg border p-2">
        <div dangerouslySetInnerHTML={{ __html: svg }} />
        {display.formula ? (
          <p className="text-tertiary mt-1 px-1 text-[12px]">
            រូបមន្ត: <span className="text-primary font-semibold">{String(display.formula)}</span>
          </p>
        ) : null}
      </div>
    );
  }

  return null;
}

export function ToolPanel({ tools }: { tools?: ToolCallView[] }) {
  if (!tools || tools.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      {tools.map((tool) => {
        const failed = tool.status === "error";
        return (
          <div key={tool.id}>
            <div
              data-testid="tool-row"
              className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[12.5px] font-medium ${
                failed
                  ? "border-primary/60 text-primary border-dashed"
                  : "border-line-soft bg-field/50 text-secondary"
              }`}
            >
              {tool.status === "running" ? (
                <span className="border-line-soft border-t-primary size-3.5 animate-spin rounded-full border-2" />
              ) : failed ? (
                <TriangleAlert className="text-primary size-3.5" />
              ) : (
                <Check className="text-primary size-3.5" />
              )}
              <code className="font-mono text-[11.5px] opacity-90">{tool.name}</code>
              <span className="truncate">
                {tool.status === "running"
                  ? tool.label
                  : failed
                    ? (tool.message ?? "បរាជ័យ")
                    : "រួចរាល់"}
              </span>
            </div>
            {!failed ? <ToolDisplay display={tool.display ?? null} /> : null}
          </div>
        );
      })}
    </div>
  );
}
