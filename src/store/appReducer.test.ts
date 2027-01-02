import { describe, it, expect } from "vitest";
import { appReducer, EVERY_ROW, initialState, NO_NOTICES_DISMISSED } from "./appReducer";
import { DEFAULT_READ_OPTIONS } from "../types";
import type {
  AppState,
  CsvTab,
  FileMetadata,
  QueryOutcome,
  QueryRequest,
  SortSpec,
} from "../types";

function makeTab(id: string, overrides: Partial<CsvTab> = {}): CsvTab {
  return {
    id,
    filePath: `/tmp/${id}.csv`,
    filename: `${id}.csv`,
    metadata: null,
    diagnosis: null,
    isLoading: true,
    scrollOffset: 0,
    searchQuery: "",
    searchHits: [],
    searchHitIndex: 0,
    searchTruncated: false,
    searchError: null,
    searchOptions: { regex: false, loose: false },
    isSearchOpen: false,
    generation: 0,
    searchMode: "text",
    queryDrafts: { where: "", sql: "" },
    queryStatus: { state: "idle" },
    resultView: null,
    preview: null,
    sort: [],
    appliedQueries: [],
    columnLayouts: {},
    queryHistory: { where: [], sql: [] },
    connectionError: null,
    readOptions: DEFAULT_READ_OPTIONS,
    dismissedNotices: NO_NOTICES_DISMISSED,
    ...overrides,
  };
}

function makeOutcome(overrides: Partial<QueryOutcome> = {}): QueryOutcome {
  return {
    generation: 1,
    columns: ["a", "b"],
    numericColumns: [],
    totalRows: 5,
    truncated: false,
    hasSourceRowId: true,
    elapsedMs: 3,
    description: "filtered",
    ...overrides,
  };
}

const where = (predicate: string, sortBy?: string): QueryRequest => ({
  mode: "where",
  predicate,
  sort: sortBy ? [{ column: sortBy, descending: false }] : [],
});

function stateWithTabs(tabs: CsvTab[], activeTabId: string | null): AppState {
  return { ...initialState, tabs, activeTabId };
}

describe("appReducer", () => {
  it("TAB_ADD appends the tab and makes it active", () => {
    const tabA = makeTab("a");
    const tabB = makeTab("b");
    const state = appReducer(stateWithTabs([tabA], "a"), { type: "TAB_ADD", payload: tabB });

    expect(state.tabs.map((t) => t.id)).toEqual(["a", "b"]);
    expect(state.activeTabId).toBe("b");
  });

  describe("TAB_CLOSE", () => {
    it("selects the next tab to the right when closing the active tab", () => {
      const tabs = [makeTab("a"), makeTab("b"), makeTab("c")];
      const state = appReducer(stateWithTabs(tabs, "a"), {
        type: "TAB_CLOSE",
        payload: { tabId: "a" },
      });

      expect(state.tabs.map((t) => t.id)).toEqual(["b", "c"]);
      expect(state.activeTabId).toBe("b");
    });

    it("selects the previous tab when closing the active last tab", () => {
      const tabs = [makeTab("a"), makeTab("b"), makeTab("c")];
      const state = appReducer(stateWithTabs(tabs, "c"), {
        type: "TAB_CLOSE",
        payload: { tabId: "c" },
      });

      expect(state.tabs.map((t) => t.id)).toEqual(["a", "b"]);
      expect(state.activeTabId).toBe("b");
    });

    it("sets activeTabId to null when closing the only tab", () => {
      const tabs = [makeTab("a")];
      const state = appReducer(stateWithTabs(tabs, "a"), {
        type: "TAB_CLOSE",
        payload: { tabId: "a" },
      });

      expect(state.tabs).toEqual([]);
      expect(state.activeTabId).toBeNull();
    });

    it("leaves the active tab unchanged when closing a non-active tab", () => {
      const tabs = [makeTab("a"), makeTab("b")];
      const state = appReducer(stateWithTabs(tabs, "a"), {
        type: "TAB_CLOSE",
        payload: { tabId: "b" },
      });

      expect(state.tabs.map((t) => t.id)).toEqual(["a"]);
      expect(state.activeTabId).toBe("a");
    });
  });

  it("TAB_SWITCH changes the active tab", () => {
    const tabs = [makeTab("a"), makeTab("b")];
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "TAB_SWITCH",
      payload: { tabId: "b" },
    });

    expect(state.activeTabId).toBe("b");
  });

  it("TAB_METADATA_LOADED attaches metadata and clears isLoading for the matching tab only", () => {
    const tabs = [makeTab("a"), makeTab("b")];
    const metadata: FileMetadata = {
      filename: "a.csv",
      filePath: "/tmp/a.csv",
      fileSize: 100,
      totalRows: 10,
      totalColumns: 2,
      encoding: "UTF-8",
      encodingConfident: true,
      delimiter: ",",
      headers: ["id", "name"],
      numericColumns: [],
      skippedRows: 0,
      skippedLines: [],
    };
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "TAB_METADATA_LOADED",
      payload: { tabId: "a", metadata },
    });

    const tabA = state.tabs.find((t) => t.id === "a")!;
    const tabB = state.tabs.find((t) => t.id === "b")!;
    expect(tabA.metadata).toEqual(metadata);
    expect(tabA.isLoading).toBe(false);
    expect(tabB.metadata).toBeNull();
    expect(tabB.isLoading).toBe(true);
  });

  it("TAB_SCROLL_SAVE stores the scroll offset for the matching tab only", () => {
    const tabs = [makeTab("a"), makeTab("b")];
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "TAB_SCROLL_SAVE",
      payload: { tabId: "a", offset: 42 },
    });

    expect(state.tabs.find((t) => t.id === "a")!.scrollOffset).toBe(42);
    expect(state.tabs.find((t) => t.id === "b")!.scrollOffset).toBe(0);
  });

  it("SEARCH_OPEN and SEARCH_CLOSE toggle isSearchOpen for the target tab only", () => {
    const tabs = [makeTab("a"), makeTab("b")];
    const opened = appReducer(stateWithTabs(tabs, "a"), {
      type: "SEARCH_OPEN",
      payload: { tabId: "a" },
    });
    expect(opened.tabs.find((t) => t.id === "a")!.isSearchOpen).toBe(true);
    expect(opened.tabs.find((t) => t.id === "b")!.isSearchOpen).toBe(false);

    const closed = appReducer(opened, { type: "SEARCH_CLOSE", payload: { tabId: "a" } });
    expect(closed.tabs.find((t) => t.id === "a")!.isSearchOpen).toBe(false);
  });

  it("SEARCH_UPDATE ignores hits of a view that is gone", () => {
    const tabs = [makeTab("a", { generation: 2 })];
    const update = (generation: number) =>
      appReducer(
        { tabs, activeTabId: "a", errorMessage: null },
        {
          type: "SEARCH_UPDATE",
          payload: { tabId: "a", query: "foo", hits: [], truncated: false, generation },
        },
      ).tabs[0].searchQuery;
    expect(update(1)).toBe("");
    expect(update(2)).toBe("foo");
  });

  it("SEARCH_UPDATE sets query/hits/truncated and resets searchHitIndex to 0", () => {
    const tabs = [makeTab("a", { searchHitIndex: 3 })];
    const hits = [
      { row: 1, column: 0 },
      { row: 2, column: 1 },
    ];
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "SEARCH_UPDATE",
      payload: { tabId: "a", query: "foo", hits, truncated: true },
    });

    const tabA = state.tabs[0];
    expect(tabA.searchQuery).toBe("foo");
    expect(tabA.searchHits).toEqual(hits);
    expect(tabA.searchHitIndex).toBe(0);
    expect(tabA.searchTruncated).toBe(true);
  });

  it("SEARCH_NAVIGATE updates searchHitIndex for the matching tab only", () => {
    const tabs = [makeTab("a"), makeTab("b")];
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "SEARCH_NAVIGATE",
      payload: { tabId: "a", index: 5 },
    });

    expect(state.tabs.find((t) => t.id === "a")!.searchHitIndex).toBe(5);
    expect(state.tabs.find((t) => t.id === "b")!.searchHitIndex).toBe(0);
  });

  it("QUERY_RUN_SUCCESS sets generation/resultView and clears stale search hits", () => {
    const tabs = [
      makeTab("a", { searchQuery: "foo", searchHits: [{ row: 0, column: 0 }], searchHitIndex: 1 }),
    ];
    const outcome = makeOutcome({ generation: 3 });
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "QUERY_RUN_SUCCESS",
      payload: { tabId: "a", request: where("x"), outcome },
    });

    const tabA = state.tabs[0];
    expect(tabA.generation).toBe(3);
    expect(tabA.appliedQueries).toEqual([where("x")]);
    expect(tabA.resultView).toEqual(outcome);
    expect(tabA.queryStatus).toEqual({ state: "idle" });
    expect(tabA.searchHits).toEqual([]);
    expect(tabA.searchQuery).toBe("");
    expect(tabA.searchHitIndex).toBe(0);
  });

  it.each<[QueryOutcome["description"], SortSpec[]]>([
    ["filtered", [{ column: "a", descending: true }]],
    ["sql", []],
  ])("QUERY_RUN_SUCCESS from a %s query leaves sort as %j", (description, expected) => {
    const tabs = [makeTab("a", { sort: [{ column: "a", descending: true }] })];
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "QUERY_RUN_SUCCESS",
      payload: { tabId: "a", request: where("x"), outcome: makeOutcome({ description }) },
    });
    expect(state.tabs[0].sort).toEqual(expected);
  });

  it("QUERY_RUN_ERROR sets queryStatus without touching the global errorMessage", () => {
    const tabs = [makeTab("a")];
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "QUERY_RUN_ERROR",
      payload: { tabId: "a", message: "syntax error" },
    });

    expect(state.tabs[0].queryStatus).toEqual({
      state: "error",
      message: "syntax error",
    });
    expect(state.errorMessage).toBeNull();
  });

  it("QUERY_PREVIEW_ERROR overlays an error while keeping the previous preview rows", () => {
    const tabs = [
      makeTab("a", {
        preview: {
          requestId: 1,
          columns: ["a"],
          rows: [["1"]],
          elapsedMs: 2,
          busy: false,
          error: null,
        },
      }),
    ];
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "QUERY_PREVIEW_ERROR",
      payload: { tabId: "a", message: "bad predicate" },
    });

    expect(state.tabs[0].preview).toEqual({
      requestId: 1,
      columns: ["a"],
      rows: [["1"]],
      elapsedMs: 2,
      busy: false,
      error: "bad predicate",
    });
  });

  it("QUERY_PREVIEW_ERROR shows the error even before any preview has succeeded", () => {
    const state = appReducer(stateWithTabs([makeTab("a")], "a"), {
      type: "QUERY_PREVIEW_ERROR",
      payload: { tabId: "a", message: "bad predicate" },
    });

    expect(state.tabs[0].preview).toMatchObject({ columns: [], rows: [], error: "bad predicate" });
  });

  it("QUERY_CLEAR reverts generation/resultView, drops the preview, and clears sort", () => {
    const tabs = [
      makeTab("a", {
        generation: 2,
        resultView: makeOutcome({ generation: 2 }),
        preview: { requestId: 1, columns: [], rows: [], elapsedMs: 0, busy: false, error: null },
        sort: [{ column: "value", descending: true }],
      }),
    ];
    const outcome = makeOutcome({ generation: 3, description: "csv_data" });
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "QUERY_CLEAR",
      payload: { tabId: "a", outcome },
    });

    const tabA = state.tabs[0];
    expect(tabA.generation).toBe(3);
    expect(tabA.resultView).toBeNull();
    expect(tabA.preview).toBeNull();
    expect(tabA.sort).toEqual([]);
  });

  it("SEARCH_UPDATE for the same word stays at the hit it is at, if there still is one", () => {
    const [a, b, c] = [0, 1, 2].map((column) => ({ row: 0, column }));
    const tab = makeTab("a", { searchQuery: "x", searchHits: [a, b, c], searchHitIndex: 2 });
    const indexAfter = (query: string, hits: (typeof a)[]) =>
      appReducer(stateWithTabs([tab], "a"), {
        type: "SEARCH_UPDATE",
        payload: { tabId: "a", query, hits, truncated: false },
      }).tabs[0].searchHitIndex;
    expect(indexAfter("x", [a, c])).toBe(1);
    expect(indexAfter("x", [a, b])).toBe(0);
    expect(indexAfter("y", [a, b, c])).toBe(0);
  });

  it("hiding a column drops the hits of a search bar that is closed", () => {
    const columns = ["a", "b"];
    const after = (isSearchOpen: boolean, hidden: number[]) =>
      appReducer(
        stateWithTabs(
          [
            makeTab("a", {
              isSearchOpen,
              searchQuery: "x",
              searchHits: [{ row: 0, column: 0 }],
            }),
          ],
          "a",
        ),
        {
          type: "COLUMN_LAYOUT_SET",
          payload: { tabId: "a", columns, layout: { pinned: [1], hidden } },
        },
      ).tabs[0].searchQuery;
    expect(after(false, [0])).toBe("");
    expect(after(false, [])).toBe("x");
    expect(after(true, [0])).toBe("x");
  });

  it("SORT_SET stores the sort spec for the matching tab only", () => {
    const tabs = [makeTab("a"), makeTab("b")];
    const sort = [{ column: "value", descending: false }];
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "SORT_SET",
      payload: { tabId: "a", sort },
    });

    expect(state.tabs.find((t) => t.id === "a")!.sort).toEqual(sort);
    expect(state.tabs.find((t) => t.id === "b")!.sort).toEqual([]);
  });

  describe("HISTORY_PUSH", () => {
    it("prepends the entry to the given mode's history only", () => {
      const tabs = [makeTab("a")];
      const state = appReducer(stateWithTabs(tabs, "a"), {
        type: "HISTORY_PUSH",
        payload: { tabId: "a", mode: "where", entry: "city = 'Tokyo'" },
      });

      expect(state.tabs[0].queryHistory.where).toEqual(["city = 'Tokyo'"]);
      expect(state.tabs[0].queryHistory.sql).toEqual([]);
    });

    it("moves a re-run entry to the front instead of duplicating it", () => {
      const tabs = [makeTab("a", { queryHistory: { where: ["b", "a"], sql: [] } })];
      const state = appReducer(stateWithTabs(tabs, "a"), {
        type: "HISTORY_PUSH",
        payload: { tabId: "a", mode: "where", entry: "a" },
      });

      expect(state.tabs[0].queryHistory.where).toEqual(["a", "b"]);
    });

    it("caps history at MAX_QUERY_HISTORY entries", () => {
      const existing = Array.from({ length: 50 }, (_, i) => `q${i}`);
      const tabs = [makeTab("a", { queryHistory: { where: existing, sql: [] } })];
      const state = appReducer(stateWithTabs(tabs, "a"), {
        type: "HISTORY_PUSH",
        payload: { tabId: "a", mode: "where", entry: "newest" },
      });

      expect(state.tabs[0].queryHistory.where).toHaveLength(50);
      expect(state.tabs[0].queryHistory.where[0]).toBe("newest");
      expect(state.tabs[0].queryHistory.where).not.toContain("q49");
    });

    it("ignores a blank entry", () => {
      const tabs = [makeTab("a")];
      const state = appReducer(stateWithTabs(tabs, "a"), {
        type: "HISTORY_PUSH",
        payload: { tabId: "a", mode: "sql", entry: "   " },
      });

      expect(state.tabs[0].queryHistory.sql).toEqual([]);
    });
  });

  it("TAB_CLOSE leaves the other tabs' search state alone", () => {
    const tabs = [makeTab("a", { isSearchOpen: true }), makeTab("b")];
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "TAB_CLOSE",
      payload: { tabId: "a" },
    });

    // The remaining tab's own isSearchOpen is untouched by closing a
    // different tab — there is no global flag left to reset.
    expect(state.tabs.find((t) => t.id === "b")!.isSearchOpen).toBe(false);
  });

  it("QUERY_DRAFT_SET clears a leftover error status for the matching tab only", () => {
    const tabs = [
      makeTab("a", { queryStatus: { state: "error", message: "boom" } }),
      makeTab("b", { queryStatus: { state: "error", message: "boom" } }),
    ];
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "QUERY_DRAFT_SET",
      payload: { tabId: "a", mode: "where", draft: "city = 'Tokyo'" },
    });

    expect(state.tabs.find((t) => t.id === "a")!.queryStatus).toEqual({ state: "idle" });
    expect(state.tabs.find((t) => t.id === "b")!.queryStatus).toEqual({
      state: "error",
      message: "boom",
    });
  });

  it("QUERY_DRAFT_SET also clears a leftover preview error, leaving its rows intact", () => {
    const tabs = [
      makeTab("a", {
        preview: {
          requestId: 1,
          columns: ["city"],
          rows: [["Tokyo"]],
          elapsedMs: 2,
          busy: false,
          error: "Parser Error: unterminated quoted string",
        },
      }),
    ];
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "QUERY_DRAFT_SET",
      payload: { tabId: "a", mode: "where", draft: "city = 'Tokyo'" },
    });

    expect(state.tabs[0].preview).toEqual({
      requestId: 1,
      columns: ["city"],
      rows: [["Tokyo"]],
      elapsedMs: 2,
      busy: false,
      error: null,
    });
  });

  it("QUERY_DRAFT_SET is a no-op on preview when the tab has none yet", () => {
    const tabs = [makeTab("a", { preview: null })];
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "QUERY_DRAFT_SET",
      payload: { tabId: "a", mode: "where", draft: "city = 'Tokyo'" },
    });

    expect(state.tabs[0].preview).toBeNull();
  });

  it("QUERY_STATUS_CLEAR resets queryStatus to idle for the matching tab only", () => {
    const tabs = [
      makeTab("a", { queryStatus: { state: "error", message: "boom" } }),
      makeTab("b", { queryStatus: { state: "error", message: "boom" } }),
    ];
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "QUERY_STATUS_CLEAR",
      payload: { tabId: "a" },
    });

    expect(state.tabs.find((t) => t.id === "a")!.queryStatus).toEqual({ state: "idle" });
    expect(state.tabs.find((t) => t.id === "b")!.queryStatus).toEqual({
      state: "error",
      message: "boom",
    });
  });

  it("QUERY_STATUS_CLEAR also clears the error of the preview, but not its rows", () => {
    const preview = {
      requestId: 1,
      columns: ["a"],
      rows: [["1"]],
      elapsedMs: 0,
      busy: false,
      error: "boom",
    };
    const state = appReducer(stateWithTabs([makeTab("a", { preview })], "a"), {
      type: "QUERY_STATUS_CLEAR",
      payload: { tabId: "a" },
    });
    expect(state.tabs[0].preview).toEqual({ ...preview, error: null });
  });

  it("SET_ERROR and CLEAR_ERROR manage errorMessage", () => {
    const withError = appReducer(initialState, { type: "SET_ERROR", payload: "boom" });
    expect(withError.errorMessage).toBe("boom");

    const cleared = appReducer(withError, { type: "CLEAR_ERROR" });
    expect(cleared.errorMessage).toBeNull();
  });

  describe("TAB_ERROR_SET / TAB_ERROR_CLEAR", () => {
    it("sets connectionError for the matching tab only", () => {
      const tabs = [makeTab("a"), makeTab("b")];
      const state = appReducer(stateWithTabs(tabs, "a"), {
        type: "TAB_ERROR_SET",
        payload: { tabId: "a", message: "DuckDB error: boom" },
      });

      expect(state.tabs.find((t) => t.id === "a")!.connectionError).toBe("DuckDB error: boom");
      expect(state.tabs.find((t) => t.id === "b")!.connectionError).toBeNull();
    });

    it("clears connectionError for the matching tab", () => {
      const tabs = [makeTab("a", { connectionError: "boom" })];
      const state = appReducer(stateWithTabs(tabs, "a"), {
        type: "TAB_ERROR_CLEAR",
        payload: { tabId: "a" },
      });

      expect(state.tabs[0].connectionError).toBeNull();
    });

    it("returns the same state reference when clearing an already-clear error", () => {
      const tabs = [makeTab("a", { connectionError: null })];
      const before = stateWithTabs(tabs, "a");
      const after = appReducer(before, { type: "TAB_ERROR_CLEAR", payload: { tabId: "a" } });

      expect(after).toBe(before);
    });
  });

  it("TAB_DIAGNOSED ignores a check of what the tab showed before a reload", () => {
    const [before, now] = [{ totalRows: 1 }, { totalRows: 2 }] as FileMetadata[];
    const diagnosis = { findings: [], complete: true };
    const state = stateWithTabs([makeTab("a", { metadata: now })], "a");
    const diagnosed = (metadata: FileMetadata) =>
      appReducer(state, { type: "TAB_DIAGNOSED", payload: { tabId: "a", metadata, diagnosis } })
        .tabs[0].diagnosis;
    expect(diagnosed(before)).toBeNull();
    expect(diagnosed(now)).toBe(diagnosis);
  });

  it("NOTICE_DISMISS sets only the named notice for the named tab", () => {
    const tabs = [makeTab("a"), makeTab("b")];
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "NOTICE_DISMISS",
      payload: { tabId: "a", notice: "largeRows" },
    });

    const tabA = state.tabs.find((t) => t.id === "a")!;
    const tabB = state.tabs.find((t) => t.id === "b")!;
    expect(tabA.dismissedNotices).toEqual({ ...NO_NOTICES_DISMISSED, largeRows: true });
    expect(tabB.dismissedNotices).toEqual(NO_NOTICES_DISMISSED);
  });

  it("TAB_RELOAD_START resets generation, resultView, searchHits and sort so the grid does not discard the new session's responses", () => {
    const tabs = [
      makeTab("a", {
        isLoading: false,
        metadata: {
          filename: "a.csv",
          filePath: "/tmp/a.csv",
          fileSize: 10,
          totalRows: 5,
          totalColumns: 1,
          encoding: "Shift_JIS",
          encodingConfident: false,
          delimiter: ",",
          headers: ["a"],
          numericColumns: [],
          skippedRows: 0,
          skippedLines: [],
        },
        generation: 3,
        resultView: makeOutcome({ generation: 3 }),
        preview: { requestId: 1, columns: [], rows: [], elapsedMs: 0, busy: false, error: null },
        queryStatus: { state: "error", message: "boom" },
        searchHits: [{ row: 0, column: 0 }],
        searchQuery: "foo",
        searchHitIndex: 1,
        searchTruncated: true,
        sort: [{ column: "a", descending: true }],
        scrollOffset: 42,
        connectionError: "boom",
        dismissedNotices: { encoding: true, largeRows: true, diagnosis: true, firstLine: true },
      }),
    ];
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "TAB_RELOAD_START",
      payload: { tabId: "a", options: { ...DEFAULT_READ_OPTIONS, encoding: "windows-1252" } },
    });

    const tabA = state.tabs[0];
    expect(tabA.isLoading).toBe(true);
    expect(tabA.metadata).toBeNull();
    expect(tabA.generation).toBe(0);
    expect(tabA.resultView).toBeNull();
    expect(tabA.preview).toBeNull();
    expect(tabA.queryStatus).toEqual({ state: "idle" });
    expect(tabA.searchHits).toEqual([]);
    expect(tabA.searchQuery).toBe("");
    expect(tabA.searchHitIndex).toBe(0);
    expect(tabA.searchTruncated).toBe(false);
    expect(tabA.sort).toEqual([]);
    expect(tabA.scrollOffset).toBe(0);
    expect(tabA.connectionError).toBeNull();
    expect(tabA.readOptions.encoding).toBe("windows-1252");
    expect(tabA.dismissedNotices).toEqual(NO_NOTICES_DISMISSED);

    const restored = appReducer(state, { type: "TAB_RELOAD_FAILED", payload: tabs[0] });
    expect(restored.tabs).toEqual(tabs);
  });

  it("remembers the applied queries, but only the last of several sorts, until a clear", () => {
    const requests = [
      where(EVERY_ROW, "a"),
      where(EVERY_ROW, "b"),
      where("x", "b"),
      where(EVERY_ROW, "c"),
      where(EVERY_ROW),
    ];
    const state = requests.reduce(
      (s, request) =>
        appReducer(s, {
          type: "QUERY_RUN_SUCCESS",
          payload: { tabId: "a", request, outcome: makeOutcome() },
        }),
      stateWithTabs([makeTab("a")], "a"),
    );
    expect(state.tabs[0].appliedQueries).toEqual([
      where(EVERY_ROW, "b"),
      where("x", "b"),
      where(EVERY_ROW),
    ]);

    const cleared = appReducer(state, {
      type: "QUERY_CLEAR",
      payload: { tabId: "a", outcome: makeOutcome() },
    });
    expect(cleared.tabs[0].appliedQueries).toEqual([]);
  });

  it("TAB_RELOAD_START with keepView keeps what is needed to show the same view", () => {
    const kept = {
      sort: [{ column: "a", descending: true }],
      appliedQueries: [where("x", "a")],
      scrollOffset: 42,
    };
    const tab = makeTab("a", {
      ...kept,
      generation: 3,
      resultView: makeOutcome({ generation: 3 }),
      dismissedNotices: { encoding: true, largeRows: true, diagnosis: true, firstLine: true },
    });
    const reload = (keepView: boolean) =>
      appReducer(stateWithTabs([tab], "a"), {
        type: "TAB_RELOAD_START",
        payload: { tabId: "a", options: DEFAULT_READ_OPTIONS, keepView },
      }).tabs[0];

    expect(reload(true)).toMatchObject({
      ...kept,
      generation: 0,
      resultView: null,
      dismissedNotices: { encoding: true, largeRows: true, diagnosis: false, firstLine: true },
    });
    expect(reload(false)).toMatchObject({ sort: [], appliedQueries: [], scrollOffset: 0 });
  });

  it("FILTER_CHOSEN shows the condition in the where bar without the old preview", () => {
    const preview = {
      requestId: 1,
      columns: ["a"],
      rows: [],
      elapsedMs: 0,
      busy: false,
      error: null,
    };
    const tabs = [makeTab("a", { queryDrafts: { where: "x", sql: "keep" }, preview })];
    const state = appReducer(stateWithTabs(tabs, "a"), {
      type: "FILTER_CHOSEN",
      payload: { tabId: "a", predicate: "\"a\" = '1'" },
    });

    expect(state.tabs[0]).toMatchObject({
      isSearchOpen: true,
      searchMode: "where",
      queryDrafts: { where: "\"a\" = '1'", sql: "keep" },
      preview: null,
    });
  });
});
