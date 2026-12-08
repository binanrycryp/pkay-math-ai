/** Parse assistant text into task cards: `[Task N: title] ... [END_TASK]`. */

export interface TaskBlock {
  index: number;
  title: string;
  body: string;
}

const TASK_START = /\[Task\s+(\d+)\s*:\s*([^\]]*)\]/g;

/**
 * Splits the model output into task blocks. Text outside any block (preamble, trailing
 * notes) is returned as `preamble`/`trailing` so nothing is silently dropped.
 */
export function parseTasks(raw: string): {
  tasks: TaskBlock[];
  preamble: string;
  trailing: string;
} {
  const text = raw ?? "";
  const tasks: TaskBlock[] = [];
  const matches = [...text.matchAll(TASK_START)];

  if (matches.length === 0) {
    return { tasks: [], preamble: text.trim(), trailing: "" };
  }

  const preamble = text.slice(0, matches[0].index).trim();
  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i];
    const start = (m.index ?? 0) + m[0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
    let body = text.slice(start, end);
    const endMarker = body.lastIndexOf("[END_TASK]");
    if (endMarker !== -1) body = body.slice(0, endMarker);
    tasks.push({
      index: Number(m[1]) || i + 1,
      title: (m[2] || "").trim() || `ជំហានទី ${i + 1}`,
      body: body.trim(),
    });
  }

  const lastMatchEnd = (matches[matches.length - 1].index ?? 0) + matches[matches.length - 1][0].length;
  const lastBody = text.slice(lastMatchEnd);
  const lastEnd = lastBody.lastIndexOf("[END_TASK]");
  const trailing = lastEnd !== -1 ? lastBody.slice(lastEnd + "[END_TASK]".length).trim() : "";

  return { tasks, preamble, trailing };
}

/** Every LaTeX expression in a block, for the "explain more" panel. */
export function extractFormulas(text: string): string[] {
  const out: string[] = [];
  const block = /\$\$([\s\S]+?)\$\$/g;
  const inline = /(?<!\$)\$([^$\n]+?)\$(?!\$)/g;
  for (const m of text.matchAll(block)) out.push(m[1].trim());
  const withoutBlocks = text.replace(block, " ");
  for (const m of withoutBlocks.matchAll(inline)) out.push(m[1].trim());
  return [...new Set(out.filter((f) => f.length > 0))].slice(0, 8);
}

/** Khmer digits keep line width stable while streaming. */
export function khmerNumber(n: number): string {
  const map = "០១២៣៤៥៦៧៨៩";
  return String(n)
    .split("")
    .map((c) => (/\d/.test(c) ? map[Number(c)] : c))
    .join("");
}
