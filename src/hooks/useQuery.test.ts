import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useQuery } from "./useQuery";
import type { QueryOutcome, PreviewState } from "../types";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

describe("useQuery", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("applyQuery dispatches QUERY_RUN_START then QUERY_RUN_SUCCESS", async () => {
    const outcome: QueryOutcome = {
      generation: 1,
      columns: ["a"],
      numericColumns: [],
      totalRows: 5,
      truncated: false,
      hasSourceRowId: true,
      elapsedMs: 3,
      description: "filtered",
    };
    invokeMock.mockResolvedValue(outcome);
    const dispatch = vi.fn();
    const { result } = renderHook(() => useQuery(dispatch));

    await act(async () => {
      await result.current.applyQuery("tab-1", { mode: "where", predicate: "1=1", sort: [] });
    });

    expect(dispatch).toHaveBeenCalledWith({ type: "QUERY_RUN_START", payload: { tabId: "tab-1" } });
    expect(dispatch).toHaveBeenCalledWith({
      type: "QUERY_RUN_SUCCESS",
      payload: {
        tabId: "tab-1",
        request: { mode: "where", predicate: "1=1", sort: [] },
        outcome,
      },
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "HISTORY_PUSH",
      payload: { tabId: "tab-1", mode: "where", entry: "1=1" },
    });
  });

  describe("overlapping view changes", () => {
    const request = { mode: "where" as const, predicate: "1=1", sort: [] };
    /** Makes every invoke wait until its entry in the returned list is called. */
    const holdInvokes = () => {
      const settle: { resolve: (v: unknown) => void; reject: (e: unknown) => void }[] = [];
      invokeMock.mockImplementation(
        () => new Promise((resolve, reject) => settle.push({ resolve, reject })),
      );
      return settle;
    };
    const commands = () => invokeMock.mock.calls.map(([command]) => command);

    it("run one at a time per tab, also from different components", async () => {
      const settle = holdInvokes();
      const dispatch = vi.fn();
      const grid = renderHook(() => useQuery(dispatch)).result.current;
      const searchBar = renderHook(() => useQuery(dispatch)).result.current;

      const first = grid.applyQuery("tab-1", request);
      const second = searchBar.applyQuery("tab-1", request);
      const third = grid.clearQuery("tab-1");
      expect(commands()).toEqual(["apply_query"]);

      settle[0].resolve({ generation: 1 });
      await first;
      await vi.waitFor(() => expect(commands()).toEqual(["apply_query", "apply_query"]));
      settle[1].resolve({ generation: 2 });
      await second;
      await vi.waitFor(() => expect(commands()).toHaveLength(3));
      settle[2].resolve({ generation: 3 });
      await third;

      const generations = dispatch.mock.calls
        .map(([action]) => action.payload.outcome?.generation)
        .filter(Boolean);
      expect(generations).toEqual([1, 2, 3]);
    });

    it("continue after one fails", async () => {
      const settle = holdInvokes();
      const { result } = renderHook(() => useQuery(vi.fn()));
      const first = result.current.applyQuery("tab-1", request);
      const second = result.current.applyQuery("tab-1", request);
      settle[0].reject(new Error("bad query"));
      await first;
      await vi.waitFor(() => expect(settle).toHaveLength(2));
      settle[1].resolve({ generation: 1 });
      await second;
    });

    it("don't wait for another tab", async () => {
      const settle = holdInvokes();
      const { result } = renderHook(() => useQuery(vi.fn()));
      const changes = [
        result.current.applyQuery("tab-1", request),
        result.current.applyQuery("tab-2", request),
      ];
      expect(settle).toHaveLength(2);
      settle.forEach(({ resolve }) => resolve({ generation: 1 }));
      await Promise.all(changes);
    });
  });

  it("applyQuery skips HISTORY_PUSH for a request that only sorts", async () => {
    const outcome: QueryOutcome = {
      generation: 1,
      columns: ["a"],
      numericColumns: [],
      totalRows: 5,
      truncated: false,
      hasSourceRowId: true,
      elapsedMs: 3,
      description: "filtered",
    };
    invokeMock.mockResolvedValue(outcome);
    const dispatch = vi.fn();
    const { result } = renderHook(() => useQuery(dispatch));

    await act(async () => {
      await result.current.applyQuery(
        "tab-1",
        { mode: "where", predicate: "1=1", sort: [] },
        { onlySorts: true },
      );
    });

    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "HISTORY_PUSH" }));
  });

  it("applyQuery sends a sql-mode request shape unchanged to the backend", async () => {
    const outcome: QueryOutcome = {
      generation: 1,
      columns: ["city", "n"],
      numericColumns: [],
      totalRows: 3,
      truncated: false,
      hasSourceRowId: false,
      elapsedMs: 5,
      description: "sql",
    };
    invokeMock.mockResolvedValue(outcome);
    const dispatch = vi.fn();
    const { result } = renderHook(() => useQuery(dispatch));
    const request = {
      mode: "sql" as const,
      sql: "SELECT city, count(*) AS n FROM csv_data GROUP BY city",
    };

    await act(async () => {
      await result.current.applyQuery("tab-1", request);
    });

    expect(invokeMock).toHaveBeenCalledWith("apply_query", { tabId: "tab-1", request });
  });

  it("applyQuery dispatches QUERY_RUN_ERROR (not SET_ERROR) on failure", async () => {
    invokeMock.mockRejectedValue(new Error("syntax error"));
    const dispatch = vi.fn();
    const { result } = renderHook(() => useQuery(dispatch));

    await act(async () => {
      await result.current.applyQuery("tab-1", { mode: "where", predicate: "bad(", sort: [] });
    });

    expect(dispatch).toHaveBeenCalledWith({
      type: "QUERY_RUN_ERROR",
      payload: { tabId: "tab-1", message: "syntax error" },
    });
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "SET_ERROR" }));
  });

  it("says that sorting failed where it is seen with the search bar closed", async () => {
    invokeMock.mockRejectedValue(new Error("out of memory"));
    const dispatch = vi.fn();
    const { result } = renderHook(() => useQuery(dispatch));
    const sort = [{ column: "a", descending: false }];

    await act(async () => {
      await result.current.applyQuery(
        "tab-1",
        { mode: "where", predicate: "1=1", sort },
        { onlySorts: true },
      );
    });

    expect(dispatch.mock.calls.map(([action]) => action)).toEqual([
      { type: "QUERY_RUN_START", payload: { tabId: "tab-1" } },
      { type: "SORT_FAILED", payload: { tabId: "tab-1" } },
      { type: "SET_ERROR", payload: "Failed to sort: out of memory" },
    ]);
  });

  it("previewQuery drops a stale response that resolves after a newer request", async () => {
    const dispatch = vi.fn();
    const { result } = renderHook(() => useQuery(dispatch));

    let resolveFirst!: (value: PreviewState) => void;
    invokeMock.mockImplementationOnce(
      () => new Promise<PreviewState>((resolve) => (resolveFirst = resolve)),
    );
    const second: PreviewState = {
      requestId: 2,
      columns: ["b"],
      rows: [["2"]],
      elapsedMs: 1,
      busy: false,
      error: null,
    };
    invokeMock.mockImplementationOnce(() => Promise.resolve(second));

    const firstCall = result.current.previewQuery("tab-1", {
      mode: "where",
      predicate: "a",
      sort: [],
    });
    const secondCall = result.current.previewQuery("tab-1", {
      mode: "where",
      predicate: "ab",
      sort: [],
    });

    await act(async () => {
      await secondCall;
      resolveFirst({
        requestId: 1,
        columns: ["a"],
        rows: [["1"]],
        elapsedMs: 1,
        busy: false,
        error: null,
      });
      await firstCall;
    });

    const previewUpdates = dispatch.mock.calls.filter(
      ([action]) => action.type === "QUERY_PREVIEW_UPDATE",
    );
    expect(previewUpdates).toHaveLength(1);
    expect(previewUpdates[0][0].payload.preview.requestId).toBe(2);
  });

  it("previewQuery retries while the backend is busy", async () => {
    vi.useFakeTimers();
    try {
      const preview = { requestId: 1, columns: [], rows: [], elapsedMs: 0, busy: true };
      invokeMock
        .mockResolvedValueOnce(preview)
        .mockResolvedValueOnce({ ...preview, columns: ["a"], rows: [["1"]], busy: false });
      const dispatch = vi.fn();
      const { result } = renderHook(() => useQuery(dispatch));

      await act(async () => {
        await result.current.previewQuery("tab-1", { mode: "sql", sql: "SELECT 1" });
        await vi.advanceTimersByTimeAsync(5_000);
      });

      expect(invokeMock).toHaveBeenCalledTimes(2);
      expect(dispatch.mock.calls.map(([action]) => action.payload.preview.busy)).toEqual([
        true,
        false,
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clearQuery dispatches QUERY_CLEAR with the returned outcome", async () => {
    const outcome: QueryOutcome = {
      generation: 2,
      columns: ["a", "b"],
      numericColumns: [],
      totalRows: 100,
      truncated: false,
      hasSourceRowId: true,
      elapsedMs: 0,
      description: "csv_data",
    };
    invokeMock.mockResolvedValue(outcome);
    const dispatch = vi.fn();
    const { result } = renderHook(() => useQuery(dispatch));

    await act(async () => {
      await result.current.clearQuery("tab-1");
    });

    expect(dispatch).toHaveBeenCalledWith({
      type: "QUERY_CLEAR",
      payload: { tabId: "tab-1", outcome },
    });
  });
});
