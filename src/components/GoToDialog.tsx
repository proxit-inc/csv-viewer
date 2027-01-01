import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Button, Buttons, Dialog } from "./Dialog";
import { errorText, useText } from "../i18n";

interface GoToDialogProps {
  tabId: string;
  columns: string[];
  currentColumn: number;
  /** `row` is a position in the view, or null to stay where it is. */
  onGo: (row: number | null, column: number) => void;
  onClose: () => void;
}

export function GoToDialog({ tabId, columns, currentColumn, onGo, onClose }: GoToDialogProps) {
  const text = useText();
  const t = text.goTo;
  const [rowNumber, setRowNumber] = useState("");
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState(currentColumn);
  const [error, setError] = useState<string | null>(null);

  // By index, as two columns can have the same name.
  const matches = columns
    .map((name, index) => ({ name, index }))
    .filter(({ name }) => name.toLowerCase().includes(search.trim().toLowerCase()));
  const column = matches.some(({ index }) => index === chosen) ? chosen : matches[0]?.index;
  const isRowValid = rowNumber === "" || /^0*[1-9]\d{0,14}$/.test(rowNumber);
  const canGo = isRowValid && column !== undefined;

  const go = async () => {
    if (!canGo) return;
    if (rowNumber === "") return onGo(null, column);
    try {
      const row = await invoke<number | null>("find_row", {
        tabId,
        rowNumber: Number(rowNumber),
      });
      if (row === null) setError(t.noSuchRow(Number(rowNumber)));
      else onGo(row, column);
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Dialog label={t.title} onDismiss={onClose} onClosed={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        <h2 className="mb-3 text-sm font-semibold">{t.title}</h2>
        <div className="grid grid-cols-[110px_1fr] items-center gap-y-2">
          <label htmlFor="go-to-row">{t.row}</label>
          <input
            id="go-to-row"
            inputMode="numeric"
            autoComplete="off"
            value={rowNumber}
            onChange={(e) => {
              setRowNumber(e.target.value.trim());
              setError(null);
            }}
            className="w-28 rounded-sm border px-1.5 py-0.5"
          />
          <label htmlFor="go-to-column">{t.column}</label>
          <input
            id="go-to-column"
            autoComplete="off"
            placeholder={t.columnHint}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="min-w-0 rounded-sm border px-1.5 py-0.5"
          />
          <span />
          <select
            aria-label={t.columns}
            size={6}
            value={column ?? ""}
            onChange={(e) => setChosen(Number(e.target.value))}
            onDoubleClick={() => void go()}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              void go();
            }}
            className="min-w-0 rounded-sm border"
          >
            {matches.map(({ name, index }) => (
              <option key={index} value={index}>
                {name}
              </option>
            ))}
          </select>
        </div>
        {error && (
          <p role="alert" className="mt-3" style={{ color: "var(--col-error)" }}>
            {error}
          </p>
        )}
        <Buttons>
          <Button type="button" onClick={onClose}>
            {text.cancel}
          </Button>
          <Button primary type="submit" disabled={!canGo}>
            {t.go}
          </Button>
        </Buttons>
      </form>
    </Dialog>
  );
}
