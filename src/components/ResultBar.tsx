import type { FileMetadata, QueryOutcome } from "../types";
import { useText } from "../i18n";

interface ResultBarProps {
  metadata: FileMetadata;
  resultView: QueryOutcome | null;
  onReset: () => void;
}

// Always rendered once a file is loaded (not just after a query is applied)
// so `csv_data` — the table name a user must know to write a sql-mode query
// — is visible on screen from the moment the file opens, per
// docs/SEARCH_ARCHITECTURE.md §3-3's "csv_data (100,000 rows) → filtered
// (1,234 rows)" baseline-to-narrowed design.
export function ResultBar({ metadata, resultView, onReset }: ResultBarProps) {
  const t = useText();
  return (
    <div
      className="flex items-center justify-between px-3 py-1 text-xs border-b shrink-0"
      style={{
        background: "var(--col-surface2)",
        borderColor: "var(--col-border)",
        color: "var(--col-text2)",
      }}
    >
      {resultView ? (
        <span>
          {t.rows(metadata.totalRows)} → {t.result.kinds[resultView.description]} (
          {t.rows(resultView.totalRows)}) · {resultView.elapsedMs}ms
          {resultView.truncated && (
            <span style={{ color: "#B45309" }}> · {t.result.truncated(resultView.totalRows)}</span>
          )}
        </span>
      ) : (
        <span>csv_data ({t.rows(metadata.totalRows)})</span>
      )}
      {resultView && (
        <button onClick={onReset} className="underline shrink-0">
          {t.result.reset}
        </button>
      )}
    </div>
  );
}
