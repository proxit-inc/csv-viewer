const LINE_BREAK = /\r\n|\r|\n/g;

/** For a grid cell, which is one line high: marks where the lines break. */
export const markLineBreaks = (value: string | undefined) => value?.replace(LINE_BREAK, "↵") ?? "";

/** For the detail pane, where a lone CR would not start a new line. */
export const normalizeLineBreaks = (value: string) => value.replace(LINE_BREAK, "\n");

const TOKEN = /"[^"\\]*(?:\\.[^"\\]*)*"|[[\]{}:,]|[^\s"[\]{}:,]+/g;
const MAX_DEPTH = 100;

/**
 * Indents a JSON object or array; null for anything else. Only the whitespace
 * changes: printing the parsed value would alter large numbers, `1.0` and
 * repeated keys.
 */
export function formatJson(value: string): string | null {
  if (!/^\s*[[{]/.test(value)) return null;
  try {
    JSON.parse(value);
  } catch {
    return null;
  }
  const tokens = value.match(TOKEN)!;
  let depth = 0;
  let text = "";
  const newLine = () => "\n" + "  ".repeat(depth);
  for (const [i, token] of tokens.entries()) {
    if (token === "{" || token === "[") {
      if (++depth > MAX_DEPTH) return null;
      const isEmpty = /^[\]}]$/.test(tokens[i + 1]);
      text += isEmpty ? token : token + newLine();
    } else if (token === "}" || token === "]") {
      depth--;
      const isEmpty = /^[[{]$/.test(tokens[i - 1]);
      text += isEmpty ? token : newLine() + token;
    } else if (token === ",") text += token + newLine();
    else if (token === ":") text += ": ";
    else text += token;
  }
  return text;
}

/**
 * To 15 digits, as Excel does: what a double holds past them is noise, like the
 * 4 at the end of 0.1 + 0.2 = 0.30000000000000004.
 */
export function formatNumber(value: number): string {
  const rounded = Number(value.toPrecision(15));
  const size = Math.abs(rounded);
  if (size !== 0 && (size < 1e-6 || size >= 1e15)) return String(rounded);
  return rounded.toLocaleString("en-US", { maximumFractionDigits: 10 });
}
