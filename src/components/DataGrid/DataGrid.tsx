import { useMemo, useEffect, useRef, useState } from "react";
import { AgGridReact } from "ag-grid-react";
import {
  ModuleRegistry,
  CellStyleModule,
  ColumnApiModule,
  ColumnAutoSizeModule,
  InfiniteRowModelModule,
  LocaleModule,
  RenderApiModule,
  RowApiModule,
  ScrollApiModule,
} from "ag-grid-community";
import type {
  ColDef,
  GridApi,
  GridReadyEvent,
  CellClassParams,
  SortChangedEvent,
  ValueFormatterParams,
} from "ag-grid-community";
import "ag-grid-community/styles/ag-grid.css";
import "ag-grid-community/styles/ag-theme-alpine.css";
import type { ColumnLayout, CopyFormat, SearchHit, SortSpec } from "../../types";
import { hide, pin, PLAIN_LAYOUT, shownColumns, unpin } from "../../columnLayout";
import { ContextMenu } from "../ContextMenu";
import type { ContextMenuItem } from "../ContextMenu";
import { copyCells } from "./copyCells";
import { createDatasource } from "./datasource";
import { excludePredicate, filterPredicate, valueLabel } from "./filterPredicate";
import { markLineBreaks } from "./formatValue";
import { InvisiblesCell } from "./InvisiblesCell";
import { ColumnStats } from "./ColumnStats";
import { RowDetail } from "./RowDetail";
import type { DetailTarget } from "./RowDetail";
import type { CellRange, SelectedCells } from "./useCellSelection";
import { selectedCells, useCellSelection } from "./useCellSelection";
import { ValuesMenu } from "./ValuesMenu";
import { errorText, useText } from "../../i18n";

// AG-Grid v33+ made module registration mandatory: an unregistered feature is
// simply absent at runtime (the grid renders nothing, or an api call is a
// no-op) while `tsc`, `vite build` and any test that doesn't mount the grid all
// stay green. Registering only what this file uses is deliberate — it is what
// keeps the bundle ~30% smaller than the `AllCommunityModule` shortcut.
//   InfiniteRowModelModule — `rowModelType="infinite"` below
//   CellStyleModule        — the `cellStyle` entries in `columnDefs`
//   ColumnApiModule        — `api.getColumnState()` in `handleSortChanged`
//   ColumnAutoSizeModule   — auto-fit when a header edge is double-clicked
//   RenderApiModule        — `api.refreshCells()` on search-hit and selection changes
//   RowApiModule           — `api.getDisplayedRowAtIndex()` for the cell menu's filters
//   ScrollApiModule        — `api.ensureIndexVisible()` / `api.getVerticalPixelRange()`
// Adding an api call or grid option here may need another module; DataGrid.test.tsx
// asserts console.error stays empty, which is where AG-Grid reports the failure.
ModuleRegistry.registerModules([
  InfiniteRowModelModule,
  LocaleModule,
  CellStyleModule,
  ColumnApiModule,
  ColumnAutoSizeModule,
  RenderApiModule,
  RowApiModule,
  ScrollApiModule,
]);

// Stable reference: recreating this object on every render makes AG-Grid rebuild
// all columns and discard user-resized widths (issue #7). Defined once at module scope.
const DEFAULT_COL_DEF: ColDef = { resizable: true, sortable: true };

const NO_COLUMNS: number[] = [];
const HEADER_HEIGHT = 34;
const ROW_HEIGHT = 28;

// A layer over the cell's own background, so search hits stay visible.
const selectionStyle = (selected: boolean) => ({
  backgroundImage: selected
    ? "linear-gradient(var(--col-selection), var(--col-selection))"
    : "none",
});

interface GridMenu {
  x: number;
  y: number;
  /** What was right-clicked; no column for the row numbers. */
  column?: string;
  /** Only for a cell whose row has loaded. */
  value?: string;
  isCell: boolean;
}

interface DataGridProps {
  columns: string[];
  /** Positions of the columns to align right. */
  numericColumns?: number[];
  /** Marks spaces at the ends of values, zero-width characters and the like. */
  showInvisibles?: boolean;
  layout?: ColumnLayout;
  onLayoutChange?: (layout: ColumnLayout) => void;
  totalRows: number;
  tabId: string;
  generation: number;
  searchHits: SearchHit[];
  currentHitIndex: number;
  initialScrollOffset?: number;
  onScrollSave: (tabId: string, offset: number) => void;
  sort: SortSpec[];
  onSortChange: (sort: SortSpec[]) => void;
  onFilter: (predicate: string) => void;
  onFetchStatus: (tabId: string, error: string | null) => void;
  onError: (message: string) => void;
  isDetailOpen: boolean;
  onDetailOpenChange: (isOpen: boolean) => void;
  /** Holds the selected cells; empty again whenever the view or the layout changes. */
  selectionRef: React.RefObject<CellRange | null>;
  /** Called once the selection has settled, and with null when it is gone. */
  onSelectionChange?: (cells: SelectedCells | null) => void;
  /** A cell to scroll to and select; without a row, in one that is visible. */
  goTo?: { row: number | null; column: number } | null;
  onWentTo?: () => void;
}

export function DataGrid({
  columns,
  numericColumns = NO_COLUMNS,
  showInvisibles = false,
  layout = PLAIN_LAYOUT,
  onLayoutChange,
  totalRows,
  tabId,
  generation,
  searchHits,
  currentHitIndex,
  initialScrollOffset = 0,
  onScrollSave,
  sort,
  onSortChange,
  onFilter,
  onFetchStatus,
  onError,
  isDetailOpen,
  onDetailOpenChange,
  selectionRef: rangeRef,
  onSelectionChange,
  goTo,
  onWentTo,
}: DataGridProps) {
  const t = useText();
  const gridRef = useRef<AgGridReact>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => shownColumns(columns.length, layout), [columns, layout]);

  // Always-fresh refs so unmount cleanup never holds stale values.
  const onScrollSaveRef = useRef(onScrollSave);
  const tabIdRef = useRef(tabId);
  useEffect(() => {
    onScrollSaveRef.current = onScrollSave;
    tabIdRef.current = tabId;
  });

  // Ref-wrapped so a changing parent callback never rebuilds the memoized
  // datasource below (whose deps are deliberately just [tabId, generation]).
  const onFetchStatusRef = useRef(onFetchStatus);
  useEffect(() => {
    onFetchStatusRef.current = onFetchStatus;
  });

  const datasource = useMemo(
    () => createDatasource(tabId, generation, (error) => onFetchStatusRef.current(tabId, error)),
    [tabId, generation],
  );

  // Stores the current scroll position in PIXELS (not row index) so save/restore
  // is pixel-perfect and unaffected by partial-row rounding in getFirstDisplayedRowIndex().
  const currentScrollPxRef = useRef(initialScrollOffset);

  // Suppress scroll events fired by programmatic restoration for 500 ms.
  const ignoreScrollUntilRef = useRef(0);

  // Save exactly once on unmount (fallback for mid-scroll tab switch).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      onScrollSaveRef.current(tabIdRef.current, currentScrollPxRef.current);
    },
    [],
  );

  // Search hit highlighting — refs avoid recreating columnDefs on every update.
  const searchHitsRef = useRef<SearchHit[]>(searchHits);
  const currentHitIndexRef = useRef<number>(currentHitIndex);
  // Set of "row:col" keys, precomputed once per search result so cellStyle can
  // do an O(1) lookup instead of an O(hits) scan per cell per grid refresh
  // (up to 10k hits × every visible cell would otherwise threaten 60fps).
  const hitKeySetRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    searchHitsRef.current = searchHits;
    currentHitIndexRef.current = currentHitIndex;
    hitKeySetRef.current = new Set(searchHits.map((h) => `${h.row}:${h.column}`));

    const api = gridRef.current?.api;
    if (!api) return;
    api.refreshCells({ force: true });
    if (searchHits.length > 0 && currentHitIndex >= 0) {
      api.ensureIndexVisible(searchHits[currentHitIndex].row, "middle");
    }
  }, [searchHits, currentHitIndex]);

  const onSelectionChangeRef = useRef(onSelectionChange);
  useEffect(() => {
    onSelectionChangeRef.current = onSelectionChange;
  });
  const selectionTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(selectionTimerRef.current);
      onSelectionChangeRef.current?.(null);
    },
    [],
  );

  const [detailTarget, setDetailTarget] = useState<DetailTarget | null>(null);
  const { isSelected, clear, onMouseDown, select, selectForMenu } = useCellSelection({
    containerRef,
    getApi: () => gridRef.current?.api,
    shown,
    rowCount: totalRows,
    headerHeight: HEADER_HEIGHT,
    rangeRef,
    onSelect: (range) => {
      // Not for every cell that a drag passes.
      clearTimeout(selectionTimerRef.current);
      selectionTimerRef.current = setTimeout(
        () => onSelectionChangeRef.current?.(range && selectedCells(range, shown)),
        150,
      );
    },
    onCellClick: (row, column) =>
      setDetailTarget((prev) =>
        prev?.row === row && prev.column === column ? prev : { row, column },
      ),
  });
  // The same numbers would now mean other columns.
  const selectedLayoutRef = useRef(layout);
  useEffect(() => {
    if (selectedLayoutRef.current === layout) return;
    selectedLayoutRef.current = layout;
    clear();
  }, [layout, clear]);

  const isReadyRef = useRef(false);
  const visibleRow = (api: GridApi) => {
    const { top, bottom } = api.getVerticalPixelRange();
    const selected = rangeRef.current?.startRow;
    return selected !== undefined &&
      selected * ROW_HEIGHT >= top &&
      (selected + 1) * ROW_HEIGHT <= bottom
      ? selected
      : Math.ceil(top / ROW_HEIGHT);
  };
  const showCell = (api: GridApi, target: { row: number | null; column: number }) => {
    if (totalRows === 0) return api.ensureColumnVisible(`col_${target.column}`);
    const { column } = target;
    const row = target.row ?? visibleRow(api);
    if (target.row !== null) api.ensureIndexVisible(row, "middle");
    api.ensureColumnVisible(`col_${column}`);
    const startColumn = shown.indexOf(column);
    const cell = { startRow: row, endRow: row + 1, startColumn, endColumn: startColumn + 1 };
    select(cell, cell);
    setDetailTarget({ row, column });
  };
  const goToCell = (api: GridApi) => {
    if (!goTo) return;
    showCell(api, goTo);
    onWentTo?.();
  };
  useEffect(() => {
    // Before that, onGridReady does it.
    if (goTo && isReadyRef.current && gridRef.current) goToCell(gridRef.current.api);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goTo]);
  const [menu, setMenu] = useState<GridMenu | null>(null);
  const [valuesMenu, setValuesMenu] = useState<{ x: number; y: number; column: string } | null>(
    null,
  );

  const [statsColumn, setStatsColumn] = useState<string | null>(null);

  const menuTarget = (target: EventTarget): Pick<GridMenu, "column" | "value"> => {
    const element = (target as Element).closest(".ag-cell, .ag-header-cell");
    const field = element?.getAttribute("col-id") ?? "";
    if (!field.startsWith("col_")) return {};
    const column = columns[Number(field.replace("col_", ""))];
    const row = element!.closest(".ag-row")?.getAttribute("row-index");
    if (!row) return { column };
    // Not the cell's text: a row that is still loading looks empty.
    const data = gridRef.current?.api.getDisplayedRowAtIndex(Number(row))?.data;
    return { column, value: data?.[field] };
  };

  const filterItems = ({ x, y, column, value }: GridMenu): ContextMenuItem[] => {
    if (column === undefined) return [];
    if (value === undefined) {
      return [
        {
          label: t.menu.filterByValue,
          separated: true,
          onSelect: () => setValuesMenu({ x, y, column }),
        },
      ];
    }
    return [
      {
        label: t.menu.filterBy(valueLabel(value)),
        separated: true,
        onSelect: () => onFilter(filterPredicate(column, value)),
      },
      {
        label: t.menu.exclude(valueLabel(value)),
        onSelect: () => onFilter(excludePredicate(column, value)),
      },
    ];
  };

  const layoutItems = ({ column, isCell }: GridMenu): ContextMenuItem[] => {
    if (column === undefined || isCell) return [];
    const index = columns.indexOf(column);
    const isPinned = layout.pinned.includes(index);
    return [
      {
        label: isPinned ? t.menu.unpin : t.menu.pin,
        separated: true,
        onSelect: () => onLayoutChange?.((isPinned ? unpin : pin)(layout, index)),
      },
      // Without any column there would be no header to bring them back from.
      ...(shown.length > 1
        ? [{ label: t.menu.hide, onSelect: () => onLayoutChange?.(hide(layout, index)) }]
        : []),
    ];
  };

  const copySelection = (format: CopyFormat) => {
    if (!rangeRef.current) return;
    copyCells(tabId, generation, selectedCells(rangeRef.current, shown), format).catch((err) => {
      console.error("Failed to copy:", err);
      onError(err instanceof Error ? t.errors.copy(err.message) : errorText(err));
    });
  };
  const copySelectionRef = useRef(copySelection);
  useEffect(() => {
    copySelectionRef.current = copySelection;
  });
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!e.metaKey || e.shiftKey || e.altKey || e.key.toLowerCase() !== "c") return;
      // Text selected elsewhere, or an input: leave ⌘C to the system.
      const target = e.target as HTMLElement | null;
      if (target?.closest?.("input, textarea, select, [contenteditable='true']")) return;
      if (window.getSelection()?.toString() || !rangeRef.current) return;
      e.preventDefault();
      copySelectionRef.current("tsv");
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [rangeRef]);

  const jumpRef = useRef<(key: string) => boolean>(() => false);
  useEffect(() => {
    jumpRef.current = (key) => {
      const api = gridRef.current?.api;
      if (!api || shown.length === 0) return false;
      const column = shown[rangeRef.current?.startColumn ?? 0];
      const target = {
        ArrowUp: { row: 0, column },
        ArrowDown: { row: totalRows - 1, column },
        ArrowLeft: { row: null, column: shown[0] },
        ArrowRight: { row: null, column: shown[shown.length - 1] },
      }[key];
      if (target) showCell(api, target);
      return target !== undefined;
    };
  });
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!e.metaKey || e.shiftKey || e.altKey || e.ctrlKey) return;
      // There the keys move the cursor or the choice.
      const target = e.target as HTMLElement | null;
      if (target?.closest?.("input, textarea, select, [contenteditable='true'], [role='menu']"))
        return;
      if (document.querySelector("dialog[open]")) return;
      if (jumpRef.current(e.key)) e.preventDefault();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const columnDefs = useMemo<ColDef[]>(
    () => [
      {
        headerName: "#",
        field: "__rowNum",
        width: 52,
        pinned: "left" as const,
        resizable: false,
        sortable: false,
        cellStyle: (params: CellClassParams) => ({
          fontFamily: "var(--font-mono)",
          fontSize: "11px",
          color: "var(--col-text3)",
          backgroundColor: "var(--col-row-num)",
          display: "flex",
          alignItems: "center",
          justifyContent: "flex-end",
          paddingRight: "10px",
          ...selectionStyle(shown.every((_, position) => isSelected(params.rowIndex, position))),
        }),
      },
      // In their order on screen, which is the one the selection counts in.
      ...[...shown, ...layout.hidden].map((idx, position) => {
        const column = columns[idx];
        // Seeds AG-Grid's sort indicator from the tracked sort state. This
        // only matters at mount time: apply/clear bumps `generation`, which
        // remounts DataGrid entirely (see App.tsx's key), so there's no
        // "runtime" case where the indicator would otherwise reset without
        // this — but without it, the very next mount after a sort-triggered
        // apply would render with no arrow at all.
        const activeSort = sort.find((s) => s.column === column);
        const sortDirection: "asc" | "desc" | null = activeSort
          ? activeSort.descending
            ? "desc"
            : "asc"
          : null;
        return {
          headerName: column,
          field: `col_${idx}`,
          type: numericColumns.includes(idx) ? "rightAligned" : undefined,
          valueFormatter: ({ value }: ValueFormatterParams) => markLineBreaks(value),
          cellRenderer: showInvisibles ? InvisiblesCell : undefined,
          // Not `width`, which would undo resizing whenever the layout changes.
          initialWidth: 150,
          // Null and false rather than undefined, which would change nothing.
          pinned: layout.pinned.includes(idx) ? ("left" as const) : null,
          hide: layout.hidden.includes(idx),
          resizable: true,
          sortable: true,
          filter: false,
          sort: sortDirection,
          sortIndex: activeSort ? sort.indexOf(activeSort) : null,
          cellStyle: (params: CellClassParams) => {
            const rowIdx = params.rowIndex;
            const base = {
              fontFamily: "var(--font-mono)",
              fontSize: "12px",
              ...selectionStyle(isSelected(rowIdx, position)),
            };
            const hits = searchHitsRef.current;
            const curIdx = currentHitIndexRef.current;
            const currentHit = hits[curIdx];

            if (currentHit?.row === rowIdx && currentHit?.column === idx) {
              return {
                ...base,
                backgroundColor: "var(--col-hit-current)",
                color: "var(--col-hit-current-text)",
              };
            }
            if (hitKeySetRef.current.has(`${rowIdx}:${idx}`)) {
              return { ...base, backgroundColor: "var(--col-hit)" };
            }
            return base;
          },
        };
      }),
    ],
    [columns, numericColumns, showInvisibles, shown, layout, sort, isSelected],
  );

  const handleSortChanged = (e: SortChangedEvent) => {
    // Otherwise it is this component that put back the arrows.
    if (e.source !== "uiColumnSorted") return;
    const next: SortSpec[] = e.api
      .getColumnState()
      .filter((s) => s.sort != null)
      .sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0))
      .map((s) => ({
        column: columns[Number(s.colId.replace("col_", ""))],
        descending: s.sort === "desc",
      }));
    onSortChange(next);
  };

  const onGridReady = (params: GridReadyEvent) => {
    params.api.setGridOption("datasource", datasource);
    isReadyRef.current = true;
    if (goTo) {
      goToCell(params.api);
    } else if (initialScrollOffset > 0) {
      ignoreScrollUntilRef.current = Date.now() + 500;
      currentScrollPxRef.current = initialScrollOffset;
      // Restore by setting scrollTop directly — pixel-perfect, no row-index rounding.
      // requestAnimationFrame ensures the AG Grid viewport element is in the DOM.
      requestAnimationFrame(() => {
        // `.ag-grid-viewport` is AG-Grid's scrollable element (`eGridViewport`,
        // the one it reads/writes `scrollTop` on). It was `.ag-body-viewport`
        // before v36 — see SCROLL_VIEWPORT_SELECTOR in DataGrid.test.tsx.
        // Do not confuse it with the sibling-named `.ag-grid-scrolling-container`,
        // which is only the inner row container and ignores `scrollTop`.
        const vp = containerRef.current?.querySelector(".ag-grid-viewport") as HTMLElement | null;
        if (vp) vp.scrollTop = initialScrollOffset;
      });
    }
  };

  useEffect(() => {
    gridRef.current?.api?.setGridOption("datasource", datasource);
  }, [datasource]);

  return (
    <div className="flex min-h-0 flex-1">
      <div
        ref={containerRef}
        className="ag-theme-alpine min-w-0 flex-1"
        onMouseDown={onMouseDown}
        onContextMenu={(e) => {
          if (!selectForMenu(e.target)) return;
          e.preventDefault();
          const isCell = (e.target as Element).closest(".ag-cell") !== null;
          setMenu({ x: e.clientX, y: e.clientY, isCell, ...menuTarget(e.target) });
        }}
        style={
          {
            "--ag-header-background-color": "var(--col-header-bg)",
            "--ag-background-color": "var(--col-row-even)",
            "--ag-odd-row-background-color": "var(--col-row-odd)",
            "--ag-row-hover-color": "var(--col-row-hover)",
            "--ag-foreground-color": "var(--col-text)",
            "--ag-header-foreground-color": "var(--col-text)",
            "--ag-border-color": "var(--col-cell-border)",
            "--ag-secondary-border-color": "var(--col-cell-border)",
            "--ag-header-column-resize-handle-color": "var(--col-border2)",
            "--ag-header-column-separator-color": "var(--col-border)",
            "--ag-font-size": "12px",
            "--ag-row-height": "var(--h-data-row)",
            "--ag-header-height": "var(--h-header-row)",
            "--ag-cell-horizontal-padding": "8px",
            height: "100%",
          } as React.CSSProperties
        }
      >
        <AgGridReact
          localeText={{ noRowsToShow: t.preview.noRows }}
          ref={gridRef}
          // v33+ defaults to the Theming API, which would double-apply on top of
          // the legacy `ag-grid.css` / `ag-theme-alpine.css` imported above.
          // "legacy" keeps the CSS-file theming this component styles itself with.
          theme="legacy"
          rowModelType="infinite"
          datasource={datasource}
          columnDefs={columnDefs}
          defaultColDef={DEFAULT_COL_DEF}
          cacheBlockSize={200}
          cacheOverflowSize={2}
          maxConcurrentDatasourceRequests={1}
          infiniteInitialRowCount={totalRows}
          maxBlocksInCache={20}
          rowHeight={ROW_HEIGHT}
          headerHeight={HEADER_HEIGHT}
          suppressCellFocus={true}
          onGridReady={onGridReady}
          onSortChanged={handleSortChanged}
          onBodyScroll={(e) => {
            // Keep ref current for the unmount-save fallback (mid-scroll tab switch).
            if (Date.now() <= ignoreScrollUntilRef.current) return;
            currentScrollPxRef.current = e.api.getVerticalPixelRange().top;
          }}
          onBodyScrollEnd={(e) => {
            // Save to state when scrolling settles so the next restoration is exact.
            if (Date.now() <= ignoreScrollUntilRef.current) return;
            const px = e.api.getVerticalPixelRange().top;
            currentScrollPxRef.current = px;
            onScrollSaveRef.current(tabIdRef.current, px);
          }}
        />
        {menu && (
          <ContextMenu
            x={menu.x}
            y={menu.y}
            onClose={() => setMenu(null)}
            items={[
              { label: t.copy, shortcut: "⌘C", onSelect: () => copySelection("tsv") },
              { label: t.menu.copyWithHeaders, onSelect: () => copySelection("tsvWithHeaders") },
              { label: t.menu.copyAsMarkdown, onSelect: () => copySelection("markdown") },
              ...filterItems(menu),
              ...(menu.column !== undefined && !menu.isCell
                ? [
                    {
                      label: t.menu.statistics,
                      onSelect: () => setStatsColumn(menu.column!),
                    },
                  ]
                : []),
              ...layoutItems(menu),
              ...(menu.isCell && !isDetailOpen
                ? [
                    {
                      label: t.menu.rowDetails,
                      shortcut: "⌘I",
                      separated: true,
                      onSelect: () => onDetailOpenChange(true),
                    },
                  ]
                : []),
            ]}
          />
        )}
        {statsColumn !== null && (
          <ColumnStats tabId={tabId} column={statsColumn} onClose={() => setStatsColumn(null)} />
        )}
        {valuesMenu && (
          <ValuesMenu
            {...valuesMenu}
            tabId={tabId}
            onClose={() => setValuesMenu(null)}
            onSelect={(value) => onFilter(filterPredicate(valuesMenu.column, value))}
          />
        )}
      </div>
      {isDetailOpen && (
        <RowDetail
          tabId={tabId}
          generation={generation}
          columns={columns}
          target={detailTarget}
          onClose={() => onDetailOpenChange(false)}
        />
      )}
    </div>
  );
}
