import { useState } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import type { ExportOptions, ExportOutcome } from "../types";
import { Button, Buttons, Choice, Dialog } from "./Dialog";
import { errorText, useText } from "../i18n";

/** What the grid showed when the dialog was opened. */
export interface ExportTarget {
  tabId: string;
  generation: number;
  /** The file the rows come from. */
  filePath: string;
  columns: string[];
  totalRows: number;
  /** Indexes of the columns with selected cells. */
  selectedColumns: number[];
  /** Indexes of the columns that aren't hidden. */
  shownColumns: number[];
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

/** Next to the original, under a name that doesn't replace it. */
export const defaultPath = (filePath: string, format: string) =>
  `${filePath.replace(/\.[^./]*$/, "")}-export.${format}`;

export function ExportDialog({ target, options, onOptionsChange, onClose }: ExportDialogProps) {
  const text = useText();
  const t = text.export;
  const [phase, setPhase] = useState<Phase>({ name: "options" });
  const { columns, selectedColumns, shownColumns, totalRows } = target;
  const hasHidden = shownColumns.length < columns.length;
  const [which, setWhich] = useState<"all" | "shown" | "selected">(hasHidden ? "shown" : "all");
  const exported = { all: null, shown: shownColumns, selected: selectedColumns }[which];
  const isRunning = phase.name === "running";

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
          columns: exported,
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
      setPhase({ name: "options", error: errorText(err) });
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

  const names = selectedColumns.map((i) => columns[i]);
  const exportedColumns = exported?.map((i) => columns[i]) ?? columns;

  return (
    <Dialog label={t.label} onDismiss={dismiss} onClosed={onClose}>
      {phase.name === "options" && (
        <>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">{t.title(totalRows)}</h2>
            <button className="underline" onClick={() => set(EXCEL)}>
              {t.excelSettings}
            </button>
          </div>
          {target.missing && (
            <p className="mb-3" style={{ color: "var(--col-warning)" }}>
              {target.missing}
            </p>
          )}
          <div className="grid grid-cols-[110px_1fr] items-center gap-y-2">
            <Choice
              label={t.format}
              value={options.format}
              onChange={(format) => set({ format })}
              choices={t.formats}
            />
            <Choice
              label={t.encoding}
              value={options.encoding}
              onChange={(encoding) => set({ encoding })}
              choices={t.encodings}
            />
            <Choice
              label={t.quotes}
              value={options.quoteAll ? "all" : "needed"}
              onChange={(quotes) => set({ quoteAll: quotes === "all" })}
              choices={t.quoteChoices}
            />
            <Choice
              label={t.lineEndings}
              value={options.crlf ? "crlf" : "lf"}
              onChange={(ending) => set({ crlf: ending === "crlf" })}
              choices={{ lf: "LF (macOS, Linux)", crlf: "CRLF (Windows)" }}
            />
            <Choice
              label={t.columns}
              value={which}
              onChange={setWhich}
              choices={{
                ...(hasHidden && {
                  shown: t.shownColumns(shownColumns.length, columns.length - shownColumns.length),
                }),
                all: t.allColumns(columns.length),
                ...(names.length > 0 &&
                  names.length < columns.length && {
                    selected: t.selectedColumns(names),
                  }),
              }}
            />
            <label htmlFor="export-split">{t.split}</label>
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
                aria-label={t.rowsPerFile}
                disabled={!options.split}
                value={options.rowsPerFile}
                onChange={(e) => set({ rowsPerFile: e.target.value })}
                className="w-24 rounded-sm border px-1.5 py-0.5 disabled:opacity-40"
              />
              {t.rowsPerFileUnit}
            </div>
          </div>
          {phase.error && (
            <p className="mt-3 select-text wrap-anywhere text-(--col-error)">{phase.error}</p>
          )}
          <Buttons>
            <Button onClick={onClose}>{text.cancel}</Button>
            <Button primary disabled={!isValid} onClick={chooseFile}>
              {t.run}
            </Button>
          </Buttons>
        </>
      )}

      {phase.name === "running" && (
        <>
          <p className="mb-2">{t.progress(phase.rows, totalRows)}</p>
          <progress className="w-full" value={phase.rows} max={Math.max(totalRows, 1)} />
          <Buttons>
            <Button onClick={dismiss}>{text.cancel}</Button>
          </Buttons>
        </>
      )}

      {phase.name === "unmappable" && (
        <>
          <h2 className="mb-2 text-sm font-semibold">{t.unmappable(phase.found.count)}</h2>
          <p className="mb-2">
            {t.firstUnmappable(
              phase.found.character,
              exportedColumns[phase.found.column],
              phase.found.row,
            )}
          </p>
          <p>{t.unmappableHint}</p>
          <Buttons>
            <Button onClick={() => setPhase({ name: "options" })}>{t.back}</Button>
            <Button onClick={() => run(phase.path, true)}>{t.replace}</Button>
          </Buttons>
        </>
      )}

      {phase.name === "done" && (
        <>
          <p className="wrap-anywhere">{t.done(phase.rows, phase.files)}</p>
          <Buttons>
            <Button primary onClick={onClose}>
              {t.close}
            </Button>
          </Buttons>
        </>
      )}
    </Dialog>
  );
}
