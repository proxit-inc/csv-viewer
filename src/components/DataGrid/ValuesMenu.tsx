import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ColumnValues } from "../../types";
import { ContextMenu } from "../ContextMenu";

interface ValuesMenuProps {
  x: number;
  y: number;
  tabId: string;
  column: string;
  onSelect: (value: string) => void;
  onClose: () => void;
}

/** The values of a column in the current view, with how many rows have each. */
export function ValuesMenu({ x, y, tabId, column, onSelect, onClose }: ValuesMenuProps) {
  const [result, setResult] = useState<ColumnValues | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    invoke<ColumnValues>("count_values", { tabId, column })
      .then((values) => !cancelled && setResult(values))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
    };
  }, [tabId, column]);

  const values = result?.values ?? [];
  const note = () => {
    if (error) return error;
    if (!result) return "Counting…";
    if (result.distinctCount > values.length) {
      return `Top ${values.length} of ${result.distinctCount.toLocaleString()} values`;
    }
  };

  return (
    <ContextMenu
      x={x}
      y={y}
      title={column}
      note={note()}
      onClose={onClose}
      items={values.map(({ value, count }) => ({
        label: value === "" ? "(empty)" : value,
        shortcut: count.toLocaleString(),
        onSelect: () => onSelect(value),
      }))}
    />
  );
}
