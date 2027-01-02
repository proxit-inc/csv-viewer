import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useSearch } from "./useSearch";
import type { SearchResponse } from "../types";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const PLAIN = { regex: false, loose: false };

describe("useSearch", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("clears hits without calling search_csv when the query is blank", async () => {
    const dispatch = vi.fn();
    const { result } = renderHook(() => useSearch(dispatch));

    await act(async () => {
      await result.current.search("tab-1", "   ", PLAIN);
    });

    expect(invokeMock).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith({
      type: "SEARCH_UPDATE",
      payload: { tabId: "tab-1", query: "", hits: [], truncated: false },
    });
  });

  it("dispatches SEARCH_UPDATE with the returned hits on success", async () => {
    const response: SearchResponse = {
      hits: [{ row: 0, column: 1 }],
      totalCount: 1,
      truncated: false,
      generation: 2,
    };
    invokeMock.mockResolvedValue(response);
    const dispatch = vi.fn();
    const { result } = renderHook(() => useSearch(dispatch));

    await act(async () => {
      await result.current.search("tab-1", "needle", PLAIN, [2]);
    });

    expect(invokeMock).toHaveBeenCalledWith("search_csv", {
      tabId: "tab-1",
      query: "needle",
      options: PLAIN,
      hidden: [2],
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "SEARCH_UPDATE",
      payload: {
        tabId: "tab-1",
        query: "needle",
        hits: response.hits,
        truncated: false,
        generation: 2,
      },
    });
  });

  it("propagates truncated: true from the backend response", async () => {
    const response: SearchResponse = {
      hits: [{ row: 0, column: 1 }],
      totalCount: 10_000,
      truncated: true,
      generation: 2,
    };
    invokeMock.mockResolvedValue(response);
    const dispatch = vi.fn();
    const { result } = renderHook(() => useSearch(dispatch));

    await act(async () => {
      await result.current.search("tab-1", "needle", PLAIN);
    });

    expect(dispatch).toHaveBeenCalledWith({
      type: "SEARCH_UPDATE",
      payload: {
        tabId: "tab-1",
        query: "needle",
        hits: response.hits,
        truncated: true,
        generation: 2,
      },
    });
  });

  it("dispatches SET_ERROR when search_csv rejects", async () => {
    invokeMock.mockRejectedValue(new Error("boom"));
    const dispatch = vi.fn();
    const { result } = renderHook(() => useSearch(dispatch));

    await act(async () => {
      await result.current.search("tab-1", "needle", PLAIN);
    });

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_ERROR",
      payload: "Search failed: boom",
    });
  });

  it("keeps an invalid regular expression out of the error bar", async () => {
    invokeMock.mockRejectedValue({
      code: "invalidRegex",
      detail: "unclosed group",
      message: "Invalid regular expression: unclosed group",
    });
    const dispatch = vi.fn();
    const { result } = renderHook(() => useSearch(dispatch));

    await act(async () => {
      await result.current.search("tab-1", "(a", { regex: true, loose: false });
    });

    expect(dispatch.mock.calls).toEqual([
      [
        {
          type: "SEARCH_UPDATE",
          payload: {
            tabId: "tab-1",
            query: "(a",
            hits: [],
            truncated: false,
            error: "Invalid regular expression: unclosed group",
          },
        },
      ],
    ]);
  });

  it("ignores the result of a search that a newer one or typing replaced", async () => {
    const resolve: ((response: SearchResponse) => void)[] = [];
    invokeMock.mockImplementation(() => new Promise((r) => resolve.push(r)));
    const response = { hits: [], totalCount: 0, truncated: false, generation: 0 };
    const dispatch = vi.fn();
    const { result } = renderHook(() => useSearch(dispatch));

    await act(async () => {
      const first = result.current.search("tab-1", "a", PLAIN);
      const second = result.current.search("tab-1", "ab", PLAIN);
      resolve[1](response);
      resolve[0](response);
      await Promise.all([first, second]);
    });
    expect(dispatch.mock.calls.map(([action]) => action.payload.query)).toEqual(["ab"]);

    await act(async () => {
      const third = result.current.search("tab-1", "abc", PLAIN);
      result.current.cancel();
      resolve[2](response);
      await third;
    });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
});
