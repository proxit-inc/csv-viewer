import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { X } from "lucide-react";
import type { DataRange } from "../../types";
import { CopyButton } from "../CopyButton";
import { formatJson, normalizeLineBreaks } from "./formatValue";

export interface DetailTarget {
  /** Row of the current view. */
  row: number;
  /** The clicked column; null for the row number. */
  column: number | null;
}

interface RowDetailProps {
  tabId: string;
  generation: number;
  columns: string[];
  target: DetailTarget | null;
  onClose: () => void;
}

/** The selected row with one value under the other, in full. */
export function RowDetail({ tabId, generation, columns, target, onClose }: RowDetailProps) {
  // The previous row stays up until the next one arrives, so it doesn't flash.
  const [loaded, setLoaded] = useState<{ number: number; cells: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const row = target?.row ?? null;

  // Asks the backend, because the grid may not have loaded the row yet.
  useEffect(() => {
    if (row === null) return;
    let isStale = false;
    invoke<DataRange>("get_csv_data_range", { tabId, startRow: row, endRow: row + 1, generation })
      .then((range) => {
        if (isStale || range.generation !== generation || !range.rows[0]) return;
        setLoaded({ number: (range.rowIds?.[0] ?? row) + 1, cells: range.rows[0] });
        setError(null);
      })
      .catch((err) => {
        // The tab was closed meanwhile; see datasource.ts.
        if (isStale || err?.code === "tabNotFound") return;
        console.error("Failed to load the row:", err);
        setError(err?.message ?? String(err));
      });
    return () => {
      isStale = true;
    };
  }, [tabId, generation, row]);

  const column = target?.column ?? null;
  const selectedRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    selectedRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [loaded, column]);

  return (
    <aside
      aria-label="Row details"
      className="flex shrink-0 flex-col border-l text-xs"
      style={{ width: "clamp(240px, 36%, 480px)", borderColor: "var(--col-border)" }}
    >
      <div
        className="flex shrink-0 items-center justify-between border-b px-3 font-semibold"
        style={{
          height: "var(--h-header-row)",
          background: "var(--col-header-bg)",
          borderColor: "var(--col-border)",
        }}
      >
        {loaded && !error ? `Row ${loaded.number.toLocaleString("en-US")}` : "Row details"}
        <button
          onClick={onClose}
          className="rounded-sm p-1 hover:bg-black/10"
          title="Close row details (⌘I)"
        >
          <X size={12} />
        </button>
      </div>
      {error ? (
        <p className="px-3 py-2 text-red-700">Can't show this row: {error}</p>
      ) : loaded ? (
        <div className="flex-1 overflow-y-auto">
          {columns.map((name, index) => (
            <div
              key={index}
              ref={index === column ? selectedRef : undefined}
              className="border-b px-3 py-1.5"
              style={{
                borderColor: "var(--col-cell-border)",
                background: index === column ? "var(--col-selection)" : undefined,
              }}
            >
              <Field name={name} value={loaded.cells[index] ?? ""} />
            </div>
          ))}
        </div>
      ) : (
        <p className="px-3 py-2" style={{ color: "var(--col-text3)" }}>
          Click a row to see its values here.
        </p>
      )}
    </aside>
  );
}

function Field({ name, value }: { name: string; value: string }) {
  const json = useMemo(() => formatJson(value), [value]);
  return (
    <>
      <div className="flex items-center gap-2" style={{ color: "var(--col-text2)" }}>
        <span className="min-w-0 flex-1 truncate font-semibold" title={name}>
          {name}
        </span>
        {json !== null && (
          <span
            style={{ color: "var(--col-text3)" }}
            title="Indented for reading. Copy gives the original."
          >
            JSON
          </span>
        )}
        {value !== "" && <CopyButton text={value} />}
      </div>
      {value === "" ? (
        <div style={{ color: "var(--col-text3)" }}>(empty)</div>
      ) : (
        <div
          data-column={name}
          className="select-text whitespace-pre-wrap wrap-anywhere"
          style={{ fontFamily: "var(--font-mono)" }}
        >
          {json ?? normalizeLineBreaks(value)}
        </div>
      )}
    </>
  );
}
