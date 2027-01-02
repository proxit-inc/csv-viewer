import { useReducer, useEffect, useCallback, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { v4 as uuid } from "uuid";
import type { ColumnLayout, CsvTab, ExportOptions, ReadOptions, SortSpec } from "./types";
import { LARGE_FILE_ROW_THRESHOLD } from "./types";
import { appReducer, EVERY_ROW, initialState } from "./store/appReducer";
import { Toolbar } from "./components/Toolbar";
import { TabBar } from "./components/TabBar/TabBar";
import { FileInfoBar } from "./components/FileInfoBar";
import { SearchBar } from "./components/SearchBar";
import { ResultBar } from "./components/ResultBar";
import { DataGrid } from "./components/DataGrid/DataGrid";
import type { CellRange } from "./components/DataGrid/useCellSelection";
import { layoutOf, PLAIN_LAYOUT, show, shownColumns } from "./columnLayout";
import { HiddenColumns } from "./components/HiddenColumns";
import { GoToDialog } from "./components/GoToDialog";
import { ExportDialog } from "./components/ExportDialog";
import type { ExportTarget } from "./components/ExportDialog";
import { EmptyState } from "./components/EmptyState";
import { LoadingState } from "./components/LoadingState";
import { StatusBar } from "./components/StatusBar";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { NoticeBar } from "./components/NoticeBar";
import { LargeFileNotice } from "./components/LargeFileNotice";
import { EncodingNotice } from "./components/EncodingNotice";
import { ReadOptionsDialog } from "./components/ReadOptionsDialog";
import { DiagnosisNotice } from "./components/DiagnosisNotice";
import { useFileOpen } from "./hooks/useFileOpen";
import { useMenuEvent } from "./hooks/useMenuEvent";
import { useShowInvisibles } from "./hooks/useShowInvisibles";
import { useLastTabs } from "./hooks/useLastTabs";
import { useSelectionStats } from "./hooks/useSelectionStats";
import type { Selection } from "./hooks/useSelectionStats";
import { useOpenRequests } from "./hooks/useOpenRequests";
import { useQuery } from "./hooks/useQuery";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { errorText, useText } from "./i18n";

export default function App() {
  const t = useText();
  const [state, dispatch] = useReducer(appReducer, initialState);
  const { openFile } = useFileOpen(dispatch, state.tabs);
  const { applyQuery, clearQuery } = useQuery(dispatch);
  const [appVersion, setAppVersion] = useState("");
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const selectionRef = useRef<CellRange | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const selectionStats = useSelectionStats(selection);
  const [exportTarget, setExportTarget] = useState<ExportTarget | null>(null);
  const [exportOptions, setExportOptions] = useState<ExportOptions>({
    format: "csv",
    encoding: "utf8",
    quoteAll: false,
    crlf: false,
    split: false,
    rowsPerFile: "100000",
  });

  const activeTab = state.tabs.find((t) => t.id === state.activeTabId) ?? null;

  const handleSortChange = useCallback(
    (sort: SortSpec[]) => {
      if (!activeTab) return;
      dispatch({ type: "SORT_SET", payload: { tabId: activeTab.id, sort } });
      // apply_query runs against the tab's current view, so a no-op predicate
      // sorts whatever where/sql result is already showing (see
      // docs/SEARCH_ARCHITECTURE.md §3-5). Never send the where draft here: it
      // may not be applied yet, or may have been undone by Reset.
      applyQuery(
        activeTab.id,
        {
          mode: "where",
          predicate: EVERY_ROW,
          sort,
        },
        { recordHistory: false },
      );
    },
    [activeTab, dispatch, applyQuery],
  );

  const handleFilter = useCallback(
    (predicate: string) => {
      if (!activeTab) return;
      dispatch({ type: "FILTER_CHOSEN", payload: { tabId: activeTab.id, predicate } });
      applyQuery(activeTab.id, { mode: "where", predicate, sort: activeTab.sort });
    },
    [activeTab, dispatch, applyQuery],
  );

  const columns = activeTab?.resultView?.columns ?? activeTab?.metadata?.headers ?? [];
  const layout = activeTab ? layoutOf(activeTab, columns) : PLAIN_LAYOUT;
  const shown = shownColumns(columns.length, layout);
  const setLayout = (tab: CsvTab, ofColumns: string[], next: ColumnLayout) =>
    dispatch({
      type: "COLUMN_LAYOUT_SET",
      payload: { tabId: tab.id, columns: ofColumns, layout: next },
    });
  /** A column that is about to be gone to. */
  const unhide = (tab: CsvTab, ofColumns: string[], column: number) => {
    const current = layoutOf(tab, ofColumns);
    if (current.hidden.includes(column)) setLayout(tab, ofColumns, show(current, column));
  };

  const handleExport = () => {
    // While a query runs, the rows on screen are about to be replaced.
    if (!activeTab?.metadata || activeTab.isLoading) return;
    if (activeTab.queryStatus.state === "running") return;
    const { id, generation, filePath, metadata, resultView } = activeTab;
    const range = selectionRef.current;
    const totalRows = resultView?.totalRows ?? metadata.totalRows;
    setExportTarget({
      tabId: id,
      generation,
      filePath,
      columns,
      totalRows,
      // In the order of the file, also when some are pinned.
      selectedColumns: range
        ? shown.slice(range.startColumn, range.endColumn).sort((a, b) => a - b)
        : [],
      shownColumns: [...shown].sort((a, b) => a - b),
      missing: resultView?.truncated
        ? t.export.resultCutOff(totalRows)
        : metadata.skippedRows > 0
          ? t.export.rowsSkipped(metadata.skippedRows)
          : null,
    });
  };

  const [optionsTabId, setOptionsTabId] = useState<string | null>(null);
  const optionsTab = state.tabs.find((t) => t.id === optionsTabId && t.metadata);
  const reload = (tab: CsvTab, change: Partial<ReadOptions>) =>
    openFile(tab.id, tab.filePath, { ...tab.readOptions, ...change });

  const handleReloadFile = () => {
    // While a query runs, it isn't settled which view to show again.
    if (!activeTab?.metadata || activeTab.queryStatus.state === "running") return;
    openFile(activeTab.id, activeTab.filePath, activeTab.readOptions, { keepView: true });
  };
  useMenuEvent("reload-file", handleReloadFile);

  const handleShowInFinder = (path: string) => {
    invoke("show_in_finder", { path }).catch((err) =>
      dispatch({ type: "SET_ERROR", payload: t.errors.showInFinder(errorText(err)) }),
    );
  };
  useMenuEvent("show-in-finder", () => activeTab && handleShowInFinder(activeTab.filePath));

  // A cell to show, until the grid has done so. Without a generation it is one
  // of the unfiltered file, which may have to come back first.
  const [goTo, setGoTo] = useState<{
    tabId: string;
    generation?: number;
    row: number | null;
    column: number;
  } | null>(null);
  const isGoToReady =
    goTo !== null &&
    goTo.tabId === activeTab?.id &&
    (goTo.generation === undefined
      ? !activeTab.resultView
      : goTo.generation === activeTab.generation);
  const handleGoTo = (tab: CsvTab, row: number, column: number) => {
    if (tab.metadata) unhide(tab, tab.metadata.headers, column);
    setGoTo({ tabId: tab.id, row, column });
    if (tab.resultView) clearQuery(tab.id);
  };

  const [isGoToOpen, setIsGoToOpen] = useState(false);
  const handleOpenGoTo = () => {
    if (!activeTab?.metadata || activeTab.queryStatus.state === "running") return;
    if (columns.length) setIsGoToOpen(true);
  };
  useMenuEvent("go-to", handleOpenGoTo);
  const showInvisibles = useShowInvisibles();

  const handleCloseTab = useCallback(
    (tabId: string) => {
      dispatch({ type: "TAB_CLOSE", payload: { tabId } });
      invoke("close_tab", { tabId }).catch(console.error);
    },
    [dispatch],
  );

  const handleScrollSave = useCallback(
    (tabId: string, offset: number) =>
      dispatch({ type: "TAB_SCROLL_SAVE", payload: { tabId, offset } }),
    [dispatch],
  );

  const handleFetchStatus = useCallback(
    (tabId: string, error: string | null) => {
      dispatch(
        error
          ? { type: "TAB_ERROR_SET", payload: { tabId, message: error } }
          : { type: "TAB_ERROR_CLEAR", payload: { tabId } },
      );
    },
    [dispatch],
  );

  // Global drag-and-drop: register once so listener never accumulates.
  // openFileRef lets the closure always call the latest openFile without
  // re-registering the listener on every render.
  const openFileRef = useRef(openFile);
  useEffect(() => {
    openFileRef.current = openFile;
  }, [openFile]);

  const { reopenTabs } = useLastTabs(state, dispatch, openFile);
  useOpenRequests((path) => openFile(uuid(), path), reopenTabs);

  useEffect(() => {
    const CSV_EXTS = ["csv", "tsv", "txt"];
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type !== "drop") return;
        event.payload.paths.forEach((path) => {
          const ext = path.split(".").pop()?.toLowerCase() ?? "";
          if (CSV_EXTS.includes(ext)) openFileRef.current(uuid(), path);
        });
      })
      .then((fn) => {
        // If cleanup already ran before .then() resolved, unlisten immediately.
        if (cancelled) fn();
        else unlisten = fn;
      });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []); // single registration for the lifetime of the app

  useEffect(() => {
    const title = activeTab?.filename ? `${activeTab.filename} — CSV Viewer` : "CSV Viewer";
    getCurrentWindow().setTitle(title).catch(console.error);
  }, [activeTab?.filename]);

  useEffect(() => {
    getVersion().then(setAppVersion).catch(console.error);
  }, []); // app version never changes at runtime

  useKeyboardShortcuts({
    onOpen: () => openFile(uuid()),
    onReload: handleReloadFile,
    onGoTo: handleOpenGoTo,
    onSearch: () =>
      activeTab && dispatch({ type: "SEARCH_OPEN", payload: { tabId: activeTab.id } }),
    onSearchSql: () => {
      if (!activeTab) return;
      dispatch({ type: "SEARCH_OPEN", payload: { tabId: activeTab.id } });
      dispatch({ type: "SEARCH_MODE_SET", payload: { tabId: activeTab.id, mode: "sql" } });
    },
    onSearchClose: () =>
      activeTab && dispatch({ type: "SEARCH_CLOSE", payload: { tabId: activeTab.id } }),
    onToggleDetail: () => activeTab?.metadata && setIsDetailOpen((isOpen) => !isOpen),
    onExport: handleExport,
    onCloseTab: () => activeTab && handleCloseTab(activeTab.id),
    onSwitchTab: (index) => {
      const tab = state.tabs[index];
      if (tab) dispatch({ type: "TAB_SWITCH", payload: { tabId: tab.id } });
    },
  });

  const renderContent = () => {
    if (!activeTab) {
      return <EmptyState onOpen={(path) => openFile(uuid(), path)} />;
    }
    if (activeTab.isLoading || !activeTab.metadata) {
      return <LoadingState filename={activeTab.filename} />;
    }
    return (
      <DataGrid
        key={`${activeTab.id}:${activeTab.generation}`}
        columns={columns}
        numericColumns={(activeTab.resultView ?? activeTab.metadata).numericColumns}
        showInvisibles={showInvisibles}
        layout={layout}
        onLayoutChange={(next) => setLayout(activeTab, columns, next)}
        totalRows={activeTab.resultView?.totalRows ?? activeTab.metadata.totalRows}
        tabId={activeTab.id}
        generation={activeTab.generation}
        searchHits={activeTab.searchHits}
        currentHitIndex={activeTab.searchHitIndex}
        initialScrollOffset={activeTab.scrollOffset}
        onScrollSave={handleScrollSave}
        sort={activeTab.sort}
        onSortChange={handleSortChange}
        onFilter={handleFilter}
        onFetchStatus={handleFetchStatus}
        onError={(message) => dispatch({ type: "SET_ERROR", payload: message })}
        isDetailOpen={isDetailOpen}
        onDetailOpenChange={setIsDetailOpen}
        selectionRef={selectionRef}
        onSelectionChange={(cells) =>
          setSelection(cells && { tabId: activeTab.id, generation: activeTab.generation, cells })
        }
        goTo={isGoToReady ? goTo : null}
        onWentTo={() => setGoTo(null)}
      />
    );
  };

  return (
    <div className="app-shell">
      <Toolbar
        onOpen={() => openFile(uuid())}
        onSearch={() =>
          activeTab && dispatch({ type: "SEARCH_OPEN", payload: { tabId: activeTab.id } })
        }
        onFilter={() => {
          if (!activeTab) return;
          dispatch({ type: "SEARCH_OPEN", payload: { tabId: activeTab.id } });
          dispatch({ type: "SEARCH_MODE_SET", payload: { tabId: activeTab.id, mode: "where" } });
        }}
        onClearSort={() => handleSortChange([])}
        onToggleDetail={() => setIsDetailOpen((isOpen) => !isOpen)}
        isDetailOpen={isDetailOpen}
        onExport={handleExport}
        hasSort={!!activeTab?.sort.length}
        hasFile={!!activeTab?.metadata}
      />

      <TabBar
        tabs={state.tabs.map((t) => ({
          id: t.id,
          filename: t.filename,
          filePath: t.filePath,
          errorMessage: t.connectionError,
        }))}
        activeTabId={state.activeTabId}
        onSwitch={(id) => dispatch({ type: "TAB_SWITCH", payload: { tabId: id } })}
        onClose={handleCloseTab}
        onAdd={() => openFile(uuid())}
        onShowInFinder={handleShowInFinder}
      />

      {activeTab?.metadata && (
        <FileInfoBar
          metadata={activeTab.metadata}
          filePath={activeTab.filePath}
          readOptions={activeTab.readOptions}
          onReadOptions={() => setOptionsTabId(activeTab.id)}
          onShowInFinder={() => handleShowInFinder(activeTab.filePath)}
        />
      )}

      {activeTab?.metadata &&
        (!activeTab.metadata.encodingConfident || activeTab.readOptions.encoding) &&
        !activeTab.dismissedNotices.encoding && (
          <EncodingNotice
            currentEncoding={activeTab.metadata.encoding}
            wasOverridden={activeTab.readOptions.encoding !== null}
            onReload={(encoding) => reload(activeTab, { encoding })}
            onDismiss={() =>
              dispatch({
                type: "NOTICE_DISMISS",
                payload: { tabId: activeTab.id, notice: "encoding" },
              })
            }
          />
        )}

      {activeTab?.metadata &&
        activeTab.metadata.totalRows > LARGE_FILE_ROW_THRESHOLD &&
        !activeTab.dismissedNotices.largeRows && (
          <LargeFileNotice
            totalRows={activeTab.metadata.totalRows}
            onClose={() => handleCloseTab(activeTab.id)}
            onDismiss={() =>
              dispatch({
                type: "NOTICE_DISMISS",
                payload: { tabId: activeTab.id, notice: "largeRows" },
              })
            }
          />
        )}

      {activeTab?.metadata && !activeTab.dismissedNotices.diagnosis && (
        <DiagnosisNotice
          // Not the plain ID, which is the search bar's key.
          key={`diagnosis:${activeTab.id}`}
          metadata={activeTab.metadata}
          diagnosis={activeTab.diagnosis}
          hasView={activeTab.resultView !== null}
          onGoTo={(row, column) => handleGoTo(activeTab, row, column)}
          onDismiss={() =>
            dispatch({
              type: "NOTICE_DISMISS",
              payload: { tabId: activeTab.id, notice: "diagnosis" },
            })
          }
        />
      )}

      {activeTab?.metadata &&
        activeTab.readOptions.firstLine > 1 &&
        !activeTab.dismissedNotices.firstLine && (
          <NoticeBar
            tone="warning"
            message={t.notices.linesLeftOut(activeTab.readOptions.firstLine - 1)}
            onDismiss={() =>
              dispatch({
                type: "NOTICE_DISMISS",
                payload: { tabId: activeTab.id, notice: "firstLine" },
              })
            }
          />
        )}

      {/* Keyed by tab: history position, undo history and pending debounces
          must not carry over to another tab. */}
      {activeTab?.isSearchOpen && activeTab.metadata && (
        <SearchBar
          key={activeTab.id}
          tab={activeTab}
          hidden={layout.hidden}
          dispatch={dispatch}
          onClose={() => dispatch({ type: "SEARCH_CLOSE", payload: { tabId: activeTab.id } })}
        />
      )}

      {activeTab?.metadata && (
        <ResultBar
          metadata={activeTab.metadata}
          resultView={activeTab.resultView}
          onReset={() => clearQuery(activeTab.id)}
        >
          <HiddenColumns
            columns={columns}
            hidden={layout.hidden}
            onShow={(column) => setLayout(activeTab, columns, show(layout, column))}
            onShowAll={() => setLayout(activeTab, columns, { ...layout, hidden: [] })}
          />
        </ResultBar>
      )}

      {state.errorMessage && (
        <NoticeBar
          tone="error"
          message={state.errorMessage}
          onDismiss={() => dispatch({ type: "CLEAR_ERROR" })}
        />
      )}

      <ErrorBoundary>{renderContent()}</ErrorBoundary>

      {optionsTab?.metadata && (
        <ReadOptionsDialog
          metadata={optionsTab.metadata}
          current={optionsTab.readOptions}
          losesView={optionsTab.resultView !== null}
          onReload={(options) => {
            setOptionsTabId(null);
            reload(optionsTab, options);
          }}
          onClose={() => setOptionsTabId(null)}
        />
      )}

      {isGoToOpen && activeTab?.metadata && (
        <GoToDialog
          tabId={activeTab.id}
          columns={columns}
          currentColumn={shown[selectionRef.current?.startColumn ?? 0]}
          onGo={(row, column) => {
            setIsGoToOpen(false);
            unhide(activeTab, columns, column);
            setGoTo({ tabId: activeTab.id, generation: activeTab.generation, row, column });
          }}
          onClose={() => setIsGoToOpen(false)}
        />
      )}

      {exportTarget && (
        <ExportDialog
          target={exportTarget}
          options={exportOptions}
          onOptionsChange={setExportOptions}
          onClose={() => setExportTarget(null)}
        />
      )}

      <StatusBar
        activeTab={activeTab}
        selectionStats={selectionStats}
        tabCount={state.tabs.length}
        appVersion={appVersion}
      />
    </div>
  );
}
