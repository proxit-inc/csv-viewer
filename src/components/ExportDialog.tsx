import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import type { ExportOptions, ExportOutcome } from "../types";

/** What the grid showed when the dialog was opened. */
export interface ExportTarget {
  tabId: string;
  generation: number;
  /** The file the rows come from. */
  filePath: string;
  columns: string[];
  totalRows: number;
  /** Half-open range of the columns with selected cells. */
  selectedColumns: { start: number; end: number } | null;
  /** Rows of the file, or of the query's result, that the grid doesn't have. */
  missing: string | null;
}

interface ExportDialogProps {
  target: ExportTarget;
  /** Kept by the parent, so the next export starts with the same choices. */
  options: ExportOptions;
  onOptionsChange: (options: ExportOptions) => void;
  onClose: () => void;
}

type Phase =
  | { name: "options"; error?: string }
  | { name: "running"; rows: number }
  | { name: "unmappable"; path: string; found: Extract<ExportOutcome, { status: "unmappable" }> }
  | { name: "done"; rows: number; files: string[] };

const EXCEL = { format: "csv", encoding: "utf8Bom", crlf: true } as const;

const plural = (count: number, noun: string) =>
  `${count.toLocaleString("en-US")} ${noun}${count === 1 ? "" : "s"}`;

/** Next to the original, under a name that doesn't replace it. */
export const defaultPath = (filePath: string, format: string) =>
  `${filePath.replace(/\.[^./]*$/, "")}-export.${format}`;

export function ExportDialog({ target, options, onOptionsChange, onClose }: ExportDialogProps) {
  const [phase, setPhase] = useState<Phase>({ name: "options" });
  const [onlySelected, setOnlySelected] = useState(false);
  const { columns, selectedColumns, totalRows } = target;
  const isRunning = phase.name === "running";

  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const set = (change: Partial<ExportOptions>) => onOptionsChange({ ...options, ...change });
  const rowsPerFile = Number(options.rowsPerFile);
  const isValid = !options.split || (Number.isInteger(rowsPerFile) && rowsPerFile > 0);

  const run = async (path: string, replaceUnmappable: boolean) => {
    setPhase({ name: "running", rows: 0 });
    const onProgress = new Channel<number>();
    onProgress.onmessage = (rows) =>
      setPhase((prev) => (prev.name === "running" ? { name: "running", rows } : prev));
    try {
      const outcome = await invoke<ExportOutcome>("export_csv", {
        tabId: target.tabId,
        request: {
          generation: target.generation,
          path,
          columns: onlySelected ? selectedColumns : null,
          format: options.format,
          encoding: options.encoding,
          quoteAll: options.quoteAll,
          crlf: options.crlf,
          rowsPerFile: options.split ? rowsPerFile : null,
          replaceUnmappable,
        },
        onProgress,
      });
      if (outcome.status === "done") setPhase({ name: "done", ...outcome });
      else if (outcome.status === "unmappable") {
        setPhase({ name: "unmappable", path, found: outcome });
      } else setPhase({ name: "options" });
    } catch (err) {
      console.error("Failed to export:", err);
      setPhase({ name: "options", error: err instanceof Error ? err.message : String(err) });
    }
  };

  const chooseFile = async () => {
    const path = await save({
      defaultPath: defaultPath(target.filePath, options.format),
      filters: [{ name: options.format.toUpperCase(), extensions: [options.format] }],
    });
    if (path) await run(path, false);
  };

  const dismiss = () => {
    if (isRunning) invoke("cancel_export").catch(console.error);
    else onClose();
  };

  const names = selectedColumns ? columns.slice(selectedColumns.start, selectedColumns.end) : [];
  const exportedColumns = onlySelected ? names : columns;

  return (
    <dialog
      ref={dialogRef}
      aria-label="Export"
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      // A browser may close it on a second Esc without asking.
      onClose={() => !dialogRef.current?.open && onClose()}
      className="m-auto w-[420px] rounded-md border p-4 text-xs shadow-lg backdrop:bg-black/20"
      style={{
        background: "var(--col-bg)",
        borderColor: "var(--col-border2)",
        color: "var(--col-text)",
      }}
    >
      {phase.name === "options" && (
        <>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Export {plural(totalRows, "row")}</h2>
            <button className="underline" onClick={() => set(EXCEL)}>
              Use Excel settings
            </button>
          </div>
          {target.missing && (
            <p className="mb-3" style={{ color: "#92400E" }}>
              {target.missing}
            </p>
          )}
          <div className="grid grid-cols-[110px_1fr] items-center gap-y-2">
            <Choice
              label="Format"
              value={options.format}
              onChange={(format) => set({ format })}
              choices={{ csv: "CSV (comma)", tsv: "TSV (tab)" }}
            />
            <Choice
              label="Encoding"
              value={options.encoding}
              onChange={(encoding) => set({ encoding })}
              choices={{ utf8: "UTF-8", utf8Bom: "UTF-8 with BOM", shiftJis: "Shift_JIS (CP932)" }}
            />
            <Choice
              label="Quotes"
              value={options.quoteAll ? "all" : "needed"}
              onChange={(quotes) => set({ quoteAll: quotes === "all" })}
              choices={{ needed: "Only where needed", all: "Around every value" }}
            />
            <Choice
              label="Line endings"
              value={options.crlf ? "crlf" : "lf"}
              onChange={(ending) => set({ crlf: ending === "crlf" })}
              choices={{ lf: "LF (macOS, Linux)", crlf: "CRLF (Windows)" }}
            />
            <Choice
              label="Columns"
              value={onlySelected ? "selected" : "all"}
              onChange={(which) => setOnlySelected(which === "selected")}
              choices={{
                all: `All (${columns.length})`,
                ...(names.length > 0 &&
                  names.length < columns.length && {
                    selected: `Selected (${names.length}): ${names.join(", ")}`,
                  }),
              }}
            />
            <label htmlFor="export-split">Several files</label>
            <div className="flex items-center gap-2">
              <input
                id="export-split"
                type="checkbox"
                checked={options.split}
                onChange={(e) => set({ split: e.target.checked })}
              />
              <input
                type="number"
                min={1}
                aria-label="Rows per file"
                disabled={!options.split}
                value={options.rowsPerFile}
                onChange={(e) => set({ rowsPerFile: e.target.value })}
                className="w-24 rounded-sm border px-1.5 py-0.5 disabled:opacity-40"
              />
              rows per file
            </div>
          </div>
          {phase.error && (
            <p className="mt-3 select-text wrap-anywhere text-red-700">{phase.error}</p>
          )}
          <Buttons>
            <Button onClick={onClose}>Cancel</Button>
            <Button primary disabled={!isValid} onClick={chooseFile}>
              Export…
            </Button>
          </Buttons>
        </>
      )}

      {phase.name === "running" && (
        <>
          <p className="mb-2">
            {phase.rows.toLocaleString("en-US")} of {plural(totalRows, "row")}
          </p>
          <progress className="w-full" value={phase.rows} max={Math.max(totalRows, 1)} />
          <Buttons>
            <Button onClick={dismiss}>Cancel</Button>
          </Buttons>
        </>
      )}

      {phase.name === "unmappable" && (
        <>
          <h2 className="mb-2 text-sm font-semibold">
            Shift_JIS doesn't have {plural(phase.found.count, "character")} of this data
          </h2>
          <p className="mb-2">
            The first is “{phase.found.character}” in{" "}
            {phase.found.row === null
              ? `the column name “${exportedColumns[phase.found.column]}”`
              : `row ${phase.found.row.toLocaleString("en-US")}, column “${exportedColumns[phase.found.column]}”`}
            . Nothing has been exported yet.
          </p>
          <p>
            Go back to choose UTF-8, which has every character, or export with “?” in their place
            (“\” for “¥”, “~” for “‾”, “－” for “−”).
          </p>
          <Buttons>
            <Button onClick={() => setPhase({ name: "options" })}>Back</Button>
            <Button onClick={() => run(phase.path, true)}>Replace and export</Button>
          </Buttons>
        </>
      )}

      {phase.name === "done" && (
        <>
          <p className="wrap-anywhere">
            Exported {plural(phase.rows, "row")} to{" "}
            {phase.files.length === 1
              ? phase.files[0]
              : `${phase.files.length} files, ${phase.files[0]} to ${phase.files[phase.files.length - 1]}`}
            .
          </p>
          <Buttons>
            <Button primary onClick={onClose}>
              Done
            </Button>
          </Buttons>
        </>
      )}
    </dialog>
  );
}

function Choice<T extends string>({
  label,
  value,
  choices,
  onChange,
}: {
  label: string;
  value: T;
  choices: Partial<Record<T, string>>;
  onChange: (value: T) => void;
}) {
  return (
    <>
      <span>{label}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="min-w-0 rounded-sm border px-1.5 py-0.5"
      >
        {Object.entries<string | undefined>(choices).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </>
  );
}

const Buttons = ({ children }: { children: ReactNode }) => (
  <div className="mt-4 flex justify-end gap-2">{children}</div>
);

function Button({
  primary,
  ...props
}: { primary?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`rounded-sm border px-3 py-1 disabled:opacity-40 ${
        primary
          ? "border-transparent bg-blue-600 text-white enabled:hover:bg-blue-700"
          : "enabled:hover:bg-black/5"
      }`}
    />
  );
}
