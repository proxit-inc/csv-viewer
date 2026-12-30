import { useState } from "react";
import type { Diagnosis, FileMetadata, Finding } from "../types";
import { NoticeBar } from "./NoticeBar";

interface DiagnosisNoticeProps {
  metadata: Pick<FileMetadata, "headers" | "skippedRows" | "skippedLines">;
  /// Null until the check, which runs after the file is shown, has finished.
  diagnosis: Diagnosis | null;
  /// A filter, sort or query result is showing, which going to a row clears.
  hasView: boolean;
  onGoTo: (row: number, column: number) => void;
  onDismiss: () => void;
}

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString()} ${count === 1 ? one : many}`;

function atLines(count: number, lines: number[]) {
  if (!lines.length) return "";
  const more = count - lines.length;
  return (
    ` (line${count === 1 ? "" : "s"} ${lines.join(", ")}` +
    (more > 0 ? ` and ${more.toLocaleString()} more)` : ")")
  );
}

const EXCEL_CHANGES: Partial<Record<Finding["kind"], string>> = {
  leadingZeros: "could lose the leading zeros in Excel",
  longNumber: "with more than 15 digits, which Excel rounds",
  plusSign: "would lose the plus sign in Excel",
  exponent: "could become a number in Excel",
  date: "would become a date in Excel",
  monthName: "could become a date in Excel",
  formula: "would be run as a formula in Excel",
};

/// What Excel asks about on opening the file. The rest it changes either way.
const EXCEL_ASKS: Finding["kind"][] = ["leadingZeros", "longNumber", "exponent", "monthName"];

function summary(
  { headers, skippedRows, skippedLines }: DiagnosisNoticeProps["metadata"],
  findings: Finding[],
) {
  const parts: string[] = [];
  if (skippedRows > 0) {
    parts.push(
      `${plural(skippedRows, "row")} could not be read and ${skippedRows === 1 ? "is" : "are"} not shown` +
        atLines(skippedRows, skippedLines),
    );
  }
  const total = (kind: Finding["kind"]) =>
    findings.filter((f) => f.kind === kind).reduce((sum, f) => sum + f.count, 0);
  const quotes = total("brokenQuotes");
  if (quotes > 0)
    parts.push(`${plural(quotes, "quote")} ${quotes === 1 ? "is" : "are"} not closed`);
  const unreadable = total("unreadable");
  if (unreadable > 0) parts.push(`${plural(unreadable, "value")} with unreadable characters`);
  const names = [
    ...new Set(findings.filter((f) => EXCEL_CHANGES[f.kind]).map((f) => headers[f.column!])),
  ];
  if (names.length === 1) parts.push(`Excel could change values in “${names[0]}”`);
  if (names.length > 1) parts.push(`Excel could change values in ${names.length} columns`);
  return parts.join(" · ");
}

function describe({ kind, count, lines, example }: Finding) {
  if (kind === "brokenQuotes") {
    return `${plural(count, "value")} with a quote that is not closed${atLines(count, lines)}. Rows from there on may be split wrongly or missing.`;
  }
  const what = EXCEL_CHANGES[kind] ?? "with characters that could not be read";
  // Long text would push the button out of sight.
  const shown = example.length > 40 ? `${example.slice(0, 40)}…` : example;
  return `${plural(count, "value")} ${what}, such as ${shown}`;
}

/** What to know about the file's data, in one bar, with the list under it. */
export function DiagnosisNotice({
  metadata,
  diagnosis,
  hasView,
  onGoTo,
  onDismiss,
}: DiagnosisNoticeProps) {
  const [isOpen, setIsOpen] = useState(false);
  const findings = diagnosis?.findings ?? [];
  const message = summary(metadata, findings);
  if (!message) return null;
  return (
    <>
      <NoticeBar tone="warning" message={`⚠ ${message}`} onDismiss={onDismiss}>
        {findings.length > 0 && (
          <button
            onClick={() => setIsOpen(!isOpen)}
            aria-expanded={isOpen}
            className="shrink-0 underline"
          >
            {isOpen ? "Hide details" : "Show details"}
          </button>
        )}
      </NoticeBar>
      {isOpen && (
        <section
          aria-label="Problems in the data"
          className="max-h-48 shrink-0 overflow-y-auto border-b px-3 py-2 text-xs"
          style={{ borderColor: "var(--col-border)" }}
        >
          <ul className="flex flex-col gap-1">
            {findings.map((f) => (
              <li key={`${f.kind}:${f.column}`} className="flex gap-2">
                <span className="min-w-0 break-words">
                  {f.kind !== "brokenQuotes" && <b>{metadata.headers[f.column!]}: </b>}
                  {describe(f)}
                </span>
                {f.row !== null && (
                  <button
                    onClick={() => onGoTo(f.row!, f.column!)}
                    className="shrink-0 self-start underline"
                  >
                    Go to row {(f.row + 1).toLocaleString()}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {findings.some((f) => EXCEL_ASKS.includes(f.kind)) && (
            <p className="mt-1" style={{ color: "var(--col-text3)" }}>
              Excel may ask whether to convert data. “Don’t Convert” keeps the values listed here
              with “could” or “rounds”, but not those with “would”.
            </p>
          )}
          {(hasView || !diagnosis!.complete) && (
            <p className="mt-1" style={{ color: "var(--col-text3)" }}>
              {!diagnosis!.complete && "The file is too large to check every column. "}
              {hasView && "Going to a row clears the filter, the sort and the query result."}
            </p>
          )}
        </section>
      )}
    </>
  );
}
