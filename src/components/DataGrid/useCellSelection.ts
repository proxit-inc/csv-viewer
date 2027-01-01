import { useCallback, useEffect, useRef } from "react";
import type { GridApi } from "ag-grid-community";

/**
 * Half-open ranges of rows of the view, and of columns counted from the left on
 * screen. Pinned and hidden columns make those other numbers than the view has.
 */
export interface CellRange {
  startRow: number;
  endRow: number;
  startColumn: number;
  endColumn: number;
}

const union = (a: CellRange, b: CellRange): CellRange => ({
  startRow: Math.min(a.startRow, b.startRow),
  endRow: Math.max(a.endRow, b.endRow),
  startColumn: Math.min(a.startColumn, b.startColumn),
  endColumn: Math.max(a.endColumn, b.endColumn),
});

const contains = (outer: CellRange, inner: CellRange) =>
  JSON.stringify(union(outer, inner)) === JSON.stringify(outer);

/** The selected cells in the view's own numbers, for the backend. */
export interface SelectedCells {
  startRow: number;
  endRow: number;
  columns: number[];
}

export const selectedCells = (
  { startRow, endRow, startColumn, endColumn }: CellRange,
  shown: number[],
): SelectedCells => ({ startRow, endRow, columns: shown.slice(startColumn, endColumn) });

/** What a click on `target` selects: a cell, or from "#" a whole row. */
export function cellRangeAt(target: EventTarget | null, shown: number[]): CellRange | null {
  const cell = (target as Element | null)?.closest?.(".ag-cell");
  const row = Number(cell?.closest("[row-index]")?.getAttribute("row-index") ?? NaN);
  if (!cell || Number.isNaN(row)) return null;
  return { startRow: row, endRow: row + 1, ...columnsOf(cell, shown) };
}

/** What a right-click on a header selects: a column, or from "#" everything. */
export function headerRangeAt(
  target: EventTarget | null,
  shown: number[],
  rowCount: number,
): CellRange | null {
  const header = (target as Element | null)?.closest?.(".ag-header-cell");
  if (!header || rowCount === 0) return null;
  return { startRow: 0, endRow: rowCount, ...columnsOf(header, shown) };
}

function columnsOf(element: Element, shown: number[]) {
  const id = element.getAttribute("col-id") ?? "";
  if (!id.startsWith("col_")) return { startColumn: 0, endColumn: shown.length };
  const column = shown.indexOf(Number(id.replace("col_", "")));
  return { startColumn: column, endColumn: column + 1 };
}

const AUTO_SCROLL_INTERVAL_MS = 50;
const AUTO_SCROLL_ROWS = 3;

interface Options {
  containerRef: React.RefObject<HTMLDivElement | null>;
  getApi: () => GridApi | undefined;
  /** Indexes of the columns on screen, from left to right. */
  shown: number[];
  rowCount: number;
  headerHeight: number;
  /** A cell was clicked or right-clicked; its column is null for the row number. */
  onCellClick: (row: number, column: number | null) => void;
  onSelect: (range: CellRange | null) => void;
  /** The selected cells, for the parent to read. */
  rangeRef: React.RefObject<CellRange | null>;
}

/**
 * Cell range selection by mouse; AG-Grid only has it in its paid edition.
 * Kept in a ref and painted through `cellStyle`, like the search hits, so
 * dragging doesn't re-render React or rebuild the columns.
 */
export function useCellSelection(options: Options) {
  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });

  const { rangeRef } = options;
  // Where the selection started: dragging and Shift-click extend from here.
  const anchorRef = useRef<CellRange | null>(null);
  const stopDragRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      stopDragRef.current?.();
      rangeRef.current = null;
    },
    [rangeRef],
  );

  const select = useCallback(
    (range: CellRange, anchor?: CellRange) => {
      if (anchor) anchorRef.current = anchor;
      if (JSON.stringify(range) === JSON.stringify(rangeRef.current)) return;
      rangeRef.current = range;
      optionsRef.current.getApi()?.refreshCells({ force: true });
      optionsRef.current.onSelect(range);
    },
    [rangeRef],
  );

  const clear = useCallback(() => {
    stopDragRef.current?.();
    anchorRef.current = null;
    if (!rangeRef.current) return;
    rangeRef.current = null;
    optionsRef.current.getApi()?.refreshCells({ force: true });
    optionsRef.current.onSelect(null);
  }, [rangeRef]);

  const isSelected = useCallback(
    (row: number, column: number) => {
      const r = rangeRef.current;
      return (
        r !== null &&
        row >= r.startRow &&
        row < r.endRow &&
        column >= r.startColumn &&
        column < r.endColumn
      );
    },
    [rangeRef],
  );

  const startDrag = (anchor: CellRange) => {
    let pointerY = 0;
    let last = anchor;
    const extendTo = (range: CellRange) => {
      last = range;
      select(union(anchor, range));
    };
    const onMove = (e: MouseEvent) => {
      pointerY = e.clientY;
      const range = cellRangeAt(e.target, optionsRef.current.shown);
      if (range) extendTo(range);
    };
    // Past the top or bottom edge no more mouse events name a new row, so keep
    // scrolling for as long as the button is held.
    const timer = setInterval(() => {
      const { containerRef, getApi, headerHeight, rowCount } = optionsRef.current;
      const box = containerRef.current?.getBoundingClientRect();
      if (!box || pointerY === 0) return;
      const step =
        pointerY > box.bottom
          ? AUTO_SCROLL_ROWS
          : pointerY < box.top + headerHeight
            ? -AUTO_SCROLL_ROWS
            : 0;
      if (step === 0) return;
      const row = Math.max(0, Math.min(rowCount - 1, last.startRow + step));
      getApi()?.ensureIndexVisible(row);
      extendTo({ ...last, startRow: row, endRow: row + 1 });
    }, AUTO_SCROLL_INTERVAL_MS);
    const stop = () => {
      clearInterval(timer);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", stop);
      stopDragRef.current = null;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", stop);
    stopDragRef.current = stop;
  };

  const reportClick = (target: EventTarget | null) => {
    const id = (target as Element | null)?.closest?.(".ag-cell")?.getAttribute("col-id");
    const range = cellRangeAt(target, options.shown);
    if (range)
      options.onCellClick(
        range.startRow,
        id?.startsWith("col_") ? options.shown[range.startColumn] : null,
      );
  };

  const onMouseDown = (e: React.MouseEvent) => {
    // Ctrl-click is a right-click on macOS.
    if (e.button !== 0 || e.ctrlKey) return;
    const range = cellRangeAt(e.target, options.shown);
    if (!range) return;
    stopDragRef.current?.();
    const anchor = e.shiftKey && anchorRef.current ? anchorRef.current : range;
    select(union(anchor, range), anchor);
    reportClick(e.target);
    startDrag(anchor);
  };

  /** Selects what was right-clicked, unless it is already selected. */
  const selectForMenu = (target: EventTarget | null): boolean => {
    const range =
      cellRangeAt(target, options.shown) ?? headerRangeAt(target, options.shown, options.rowCount);
    if (!range) return false;
    reportClick(target);
    if (!rangeRef.current || !contains(rangeRef.current, range)) select(range, range);
    return true;
  };

  return { isSelected, clear, onMouseDown, select, selectForMenu };
}
