import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useLastTabs } from "./useLastTabs";
import { initialState } from "../store/appReducer";
import type { AppState, CsvTab } from "../types";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const tab = (id: string, isLoaded: boolean) =>
  ({ id, filePath: `/${id}.csv`, metadata: isLoaded ? {} : null }) as CsvTab;

const render = (state: AppState, last: object = {}) => {
  invokeMock.mockImplementation(async (command: string) =>
    command === "take_last_tabs" ? { files: [], active: null, missing: [], ...last } : undefined,
  );
  const dispatch = vi.fn();
  const openFile = vi.fn();
  const { result } = renderHook(() => useLastTabs(state, dispatch, openFile));
  return { dispatch, openFile, reopenTabs: result.current.reopenTabs };
};

describe("useLastTabs", () => {
  beforeEach(() => invokeMock.mockReset());

  it("saves only the files that have loaded", () => {
    render({ ...initialState, tabs: [tab("a", true), tab("b", false)], activeTabId: "b" });
    expect(invokeMock).toHaveBeenCalledWith("set_open_tabs", {
      tabs: { files: ["/a.csv"], active: null },
    });
  });

  it("opens the last files in their order, with the same one in front", async () => {
    const { reopenTabs, openFile, dispatch } = render(initialState, {
      files: ["/a.csv", "/b.csv"],
      active: "/a.csv",
    });
    await reopenTabs();
    expect(openFile.mock.calls.map(([, path]) => path)).toEqual(["/a.csv", "/b.csv"]);
    expect(dispatch.mock.calls).toEqual([
      [{ type: "TAB_SWITCH", payload: { tabId: openFile.mock.calls[0][0] } }],
    ]);
  });

  it("names the files that are gone", async () => {
    const { reopenTabs, openFile, dispatch } = render(initialState, {
      missing: ["/x/gone.csv", "/y/売上.csv"],
    });
    await reopenTabs();
    expect(openFile).not.toHaveBeenCalled();
    expect(dispatch.mock.calls).toEqual([
      [
        {
          type: "SET_ERROR",
          payload: "Not opened again, because the file is gone: gone.csv, 売上.csv",
        },
      ],
    ]);
  });
});
