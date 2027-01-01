import { invoke } from "@tauri-apps/api/core";
import type { CopyFormat } from "../../types";
import type { SelectedCells } from "./useCellSelection";

/** Copies `cells` of the tab's current view. Rejects with a readable message. */
export async function copyCells(
  tabId: string,
  generation: number,
  cells: SelectedCells,
  format: CopyFormat,
): Promise<void> {
  const text = invoke<string>("copy_cells", {
    tabId,
    request: { generation, ...cells, format },
  });
  // WebKit only allows clipboard writes that start inside the key press or
  // click, so hand it the pending text instead of waiting for the backend.
  const blob = text.then((t) => new Blob([t], { type: "text/plain" }));
  const write = navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
  // If the backend failed, its message says more than the clipboard's.
  await Promise.all([text, write]);
}
