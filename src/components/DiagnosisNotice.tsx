import { useState } from "react";
import type { Diagnosis, FileMetadata, Finding } from "../types";
import { NoticeBar } from "./NoticeBar";
import { useText } from "../i18n";
import type { Text } from "../i18n/en";

interface DiagnosisNoticeProps {
  metadata: Pick<FileMetadata, "headers" | "skippedRows" | "skippedLines">;
  /// Null until the check, which runs after the file is shown, has finished.
  diagnosis: Diagnosis | null;
  /// A filter, sort or query result is showing, which going to a row clears.
  hasView: boolean;
  onGoTo: (row: number, column: number) => void;
  onDismiss: () => void;
}

/// What Excel asks about on opening the file. The rest it changes either way.
const EXCEL_ASKS: Finding["kind"][] = ["leadingZeros", "longNumber", "exponent", "monthName"];

function summary(
  t: Text["diagnosis"],
  { headers, skippedRows, skippedLines }: DiagnosisNoticeProps["metadata"],
  findings: Finding[],
) {
  const parts: string[] = [];
  if (skippedRows > 0) parts.push(t.skippedRows(skippedRows, skippedLines));
  const total = (kind: Finding["kind"]) =>
    findings.filter((f) => f.kind === kind).reduce((sum, f) => sum + f.count, 0);
  const quotes = total("brokenQuotes");
  if (quotes > 0) parts.push(t.brokenQuotes(quotes));
  const unreadable = total("unreadable");
  if (unreadable > 0) parts.push(t.unreadable(unreadable));
  const names = [
    ...new Set(
      findings
        .filter((f) => f.kind !== "brokenQuotes" && f.kind !== "unreadable")
        .map((f) => headers[f.column!]),
    ),
  ];
  if (names.length === 1) parts.push(t.excelColumn(names[0]));
  if (names.length > 1) parts.push(t.excelColumns(names.length));
  return parts.join(" · ");
}

function describe(t: Text["diagnosis"], { kind, count, lines, example }: Finding) {
  if (kind === "brokenQuotes") return t.quoteFinding(count, lines);
  // Long text would push the button out of sight.
  const shown = example.length > 40 ? `${example.slice(0, 40)}…` : example;
  return t.finding(kind, count, shown);
}

/** What to know about the file's data, in one bar, with the list under it. */
export function DiagnosisNotice({
  metadata,
  diagnosis,
  hasView,
  onGoTo,
  onDismiss,
}: DiagnosisNoticeProps) {
  const t = useText().diagnosis;
  const [isOpen, setIsOpen] = useState(false);
  const findings = diagnosis?.findings ?? [];
  const message = summary(t, metadata, findings);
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
            {isOpen ? t.hide : t.show}
          </button>
        )}
      </NoticeBar>
      {isOpen && (
        <section
          aria-label={t.list}
          className="max-h-48 shrink-0 overflow-y-auto border-b px-3 py-2 text-xs"
          style={{ borderColor: "var(--col-border)" }}
        >
          <ul className="flex flex-col gap-1">
            {findings.map((f) => (
              <li key={`${f.kind}:${f.column}`} className="flex gap-2">
                <span className="min-w-0 break-words">
                  {f.kind !== "brokenQuotes" && <b>{metadata.headers[f.column!]}: </b>}
                  {describe(t, f)}
                </span>
                {f.row !== null && (
                  <button
                    onClick={() => onGoTo(f.row!, f.column!)}
                    className="shrink-0 self-start underline"
                  >
                    {t.goToRow(f.row + 1)}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {findings.some((f) => EXCEL_ASKS.includes(f.kind)) && (
            <p className="mt-1" style={{ color: "var(--col-text3)" }}>
              {t.excelAsks}
            </p>
          )}
          {(hasView || !diagnosis!.complete) && (
            <p className="mt-1" style={{ color: "var(--col-text3)" }}>
              {!diagnosis!.complete && `${t.incomplete} `}
              {hasView && t.clearsView}
            </p>
          )}
        </section>
      )}
    </>
  );
}
