import type { Citation } from "../../lib/api";

/** Source chips under an answer: book + page, with the snippet as tooltip. */
export function Citations({ citations }: { citations?: Citation[] }) {
  if (!citations || citations.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5" aria-label="ប្រភពពីសៀវភៅសិក្សា">
      {citations.slice(0, 4).map((c, i) => (
        <span
          key={c.chunk_id}
          title={c.snippet}
          data-testid="citation"
          className="border-line bg-field/40 text-secondary inline-flex max-w-[16rem] items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold"
        >
          <span className="text-primary">[{i + 1}]</span>
          <span className="truncate">
            {c.book_id} · ទំព័រ {c.page_start}
          </span>
        </span>
      ))}
    </div>
  );
}
