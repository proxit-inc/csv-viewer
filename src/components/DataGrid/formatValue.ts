const LINE_BREAK = /\r\n|\r|\n/g;

/** For a grid cell, which is one line high: marks where the lines break. */
export const markLineBreaks = (value: string | undefined) => value?.replace(LINE_BREAK, "↵") ?? "";

// Not the joiner inside an emoji such as 👨‍👩‍👧, which comes after another one.
const INVISIBLE =
  /((?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\uFE0F)\u200D)|^ +| +$|(?![\r\n ])[\p{Cc}\p{Cf}\p{Z}\u115F\u1160\u3164\uFFA0]/gmu;
const MARKS: Record<string, string> = { " ": "·", "\u3000": "□", "\t": "→" };

/**
 * Takes out what can't be seen: spaces at the start or the end of a line, and
 * tabs, full-width spaces and zero-width or control characters anywhere.
 */
export function splitInvisibles(value = ""): (string | { mark: string; name: string })[] {
  const parts: ReturnType<typeof splitInvisibles> = [];
  let end = 0;
  for (const match of value.matchAll(INVISIBLE)) {
    if (match[1]) continue;
    if (match.index > end) parts.push(value.slice(end, match.index));
    const [char] = match[0];
    const name = `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;
    parts.push({ mark: MARKS[char]?.repeat(match[0].length) ?? name, name });
    end = match.index + match[0].length;
  }
  if (end < value.length) parts.push(value.slice(end));
  return parts;
}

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
