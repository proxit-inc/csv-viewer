import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { SelectionStats } from "../types";
import type { SelectedCells } from "../components/DataGrid/useCellSelection";

export interface Selection {
  tabId: string;
  generation: number;
  cells: SelectedCells;
}

/** Count and sum of the selected cells; null for a single one, and until they are there. */
export function useSelectionStats(selection: Selection | null): SelectionStats | null {
  const [result, setResult] = useState<{ of: Selection; stats: SelectionStats } | null>(null);

  useEffect(() => {
    if (!selection) return;
    const { tabId, generation, cells } = selection;
    if ((cells.endRow - cells.startRow) * cells.columns.length < 2) return;
    let cancelled = false;
    invoke<SelectionStats>("selection_stats", { tabId, request: { generation, ...cells } })
      .then((stats) => !cancelled && setResult({ of: selection, stats }))
      // Nothing was asked for, so nothing is said when it takes too long.
      .catch((err) => !cancelled && console.warn("No statistics of the selection:", err));
    return () => {
      cancelled = true;
    };
  }, [selection]);

  return selection && result?.of === selection ? result.stats : null;
}
