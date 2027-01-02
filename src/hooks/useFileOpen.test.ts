import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useFileOpen } from "./useFileOpen";
import { DEFAULT_READ_OPTIONS } from "../types";
import type { CsvTab, FileMetadata } from "../types";

const { invokeMock, openMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  openMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: openMock }));

describe("useFileOpen", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    openMock.mockReset();
  });

  it("opens the native dialog when no forcePath is given, and does nothing if it's cancelled", async () => {
    openMock.mockResolvedValue(null);
    const dispatch = vi.fn();
    const { result } = renderHook(() => useFileOpen(dispatch));

    await act(async () => {
      await result.current.openFile("tab-1");
    });

    expect(openMock).toHaveBeenCalled();
    expect(invokeMock).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("dispatches TAB_ADD then TAB_METADATA_LOADED on success, skipping the dialog when forcePath is given", async () => {
    const metadata: FileMetadata = {
      filename: "data.csv",
      filePath: "/tmp/data.csv",
      fileSize: 1234,
      totalRows: 5,
      totalColumns: 2,
      encoding: "UTF-8",
      encodingConfident: true,
      delimiter: ",",
      headers: ["id", "name"],
      numericColumns: [],
      skippedRows: 0,
      skippedLines: [],
    };
    invokeMock.mockResolvedValue(metadata);
    const dispatch = vi.fn();
    const { result } = renderHook(() => useFileOpen(dispatch));

    await act(async () => {
      await result.current.openFile("tab-1", "/tmp/data.csv");
    });

    expect(openMock).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        type: "TAB_ADD",
        payload: expect.objectContaining({ id: "tab-1" }),
      }),
    );
    expect(dispatch).toHaveBeenNthCalledWith(2, {
      type: "TAB_METADATA_LOADED",
      payload: { tabId: "tab-1", metadata },
    });
  });

  it("dispatches TAB_CLOSE then SET_ERROR when open_csv_file rejects", async () => {
    invokeMock.mockRejectedValue(new Error("bad file"));
    const dispatch = vi.fn();
    const { result } = renderHook(() => useFileOpen(dispatch));

    await act(async () => {
      await result.current.openFile("tab-1", "/tmp/bad.csv");
    });

    expect(dispatch).toHaveBeenNthCalledWith(2, { type: "TAB_CLOSE", payload: { tabId: "tab-1" } });
    expect(dispatch).toHaveBeenNthCalledWith(3, {
      type: "SET_ERROR",
      payload: "Failed to open file: bad file",
    });
    expect(invokeMock).not.toHaveBeenCalledWith("close_tab", expect.anything());
  });

  it("passes the chosen encoding through to open_csv_file", async () => {
    const metadata: FileMetadata = {
      filename: "data.csv",
      filePath: "/tmp/data.csv",
      fileSize: 1234,
      totalRows: 5,
      totalColumns: 2,
      encoding: "windows-1252",
      encodingConfident: true,
      delimiter: ",",
      headers: ["id", "name"],
      numericColumns: [],
      skippedRows: 0,
      skippedLines: [],
    };
    invokeMock.mockResolvedValue(metadata);
    const dispatch = vi.fn();
    const { result } = renderHook(() => useFileOpen(dispatch));

    await act(async () => {
      await result.current.openFile("tab-1", "/tmp/data.csv", {
        ...DEFAULT_READ_OPTIONS,
        encoding: "windows-1252",
      });
    });

    expect(invokeMock).toHaveBeenCalledWith("open_csv_file", {
      path: "/tmp/data.csv",
      tabId: "tab-1",
      options: { ...DEFAULT_READ_OPTIONS, encoding: "windows-1252" },
    });
  });

  it("dispatches TAB_RELOAD_START instead of TAB_ADD when reloading", async () => {
    const metadata: FileMetadata = {
      filename: "data.csv",
      filePath: "/tmp/data.csv",
      fileSize: 1234,
      totalRows: 5,
      totalColumns: 2,
      encoding: "Shift_JIS",
      encodingConfident: true,
      delimiter: ",",
      headers: ["id", "name"],
      numericColumns: [],
      skippedRows: 0,
      skippedLines: [],
    };
    invokeMock.mockResolvedValue(metadata);
    const dispatch = vi.fn();
    const { result } = renderHook(() => useFileOpen(dispatch));

    await act(async () => {
      await result.current.openFile("tab-1", "/tmp/data.csv", {
        ...DEFAULT_READ_OPTIONS,
        encoding: "shift_jis",
      });
    });

    expect(dispatch).toHaveBeenNthCalledWith(1, {
      type: "TAB_RELOAD_START",
      payload: {
        tabId: "tab-1",
        options: { ...DEFAULT_READ_OPTIONS, encoding: "shift_jis" },
        keepView: false,
      },
    });
    expect(dispatch).toHaveBeenNthCalledWith(2, {
      type: "TAB_METADATA_LOADED",
      payload: { tabId: "tab-1", metadata },
    });
  });

  it("says nothing when the tab was closed while the file was loading", async () => {
    invokeMock.mockRejectedValue({ code: "tabNotFound", message: "Tab not found: tab-1" });
    const dispatch = vi.fn();
    const { result } = renderHook(() => useFileOpen(dispatch));

    await act(async () => {
      await result.current.openFile("tab-1", "/tmp/data.csv");
    });

    expect(dispatch.mock.calls.map(([action]) => action.type)).toEqual(["TAB_ADD"]);
  });

  it("puts the tab back as it was when a reload fails", async () => {
    invokeMock.mockRejectedValue("Can't start at line 9: the file has 2 lines");
    const dispatch = vi.fn();
    const tab = { id: "tab-1", filePath: "/tmp/data.csv", generation: 3 } as CsvTab;
    const { result } = renderHook(() => useFileOpen(dispatch, [tab]));

    await act(async () => {
      await result.current.openFile("tab-1", "/tmp/data.csv", {
        ...DEFAULT_READ_OPTIONS,
        firstLine: 9,
      });
    });

    expect(dispatch).toHaveBeenNthCalledWith(2, { type: "TAB_RELOAD_FAILED", payload: tab });
    expect(dispatch).toHaveBeenNthCalledWith(3, {
      type: "SET_ERROR",
      payload: "Failed to reload file: Can't start at line 9: the file has 2 lines",
    });
    expect(invokeMock).not.toHaveBeenCalledWith("close_tab", expect.anything());
  });

  describe("reloading with the view kept", () => {
    const metadata = { totalRows: 9 } as FileMetadata;
    const queries = ["a = 1", "b = 2"].map((predicate) => ({ mode: "where", predicate, sort: [] }));
    const tab = { id: "tab-1", filePath: "/tmp/data.csv", appliedQueries: queries } as unknown;

    const reload = async (tabsAfter: CsvTab[], apply: (predicate: string) => unknown) => {
      let finishLoading = () => {};
      const loaded = new Promise<void>((resolve) => (finishLoading = resolve));
      const dispatch = vi.fn();
      const { result, rerender } = renderHook(({ tabs }) => useFileOpen(dispatch, tabs), {
        initialProps: { tabs: [tab as CsvTab] },
      });
      invokeMock.mockImplementation(async (command: string, args) => {
        if (command === "open_csv_file") return loaded.then(() => metadata);
        if (command === "clear_query") return { generation: 2 };
        if (command === "apply_query") return apply(args.request.predicate);
        return new Promise(() => {});
      });
      const done = result.current.openFile("tab-1", "/tmp/data.csv", DEFAULT_READ_OPTIONS, {
        keepView: true,
      });
      rerender({ tabs: tabsAfter });
      finishLoading();
      await done;
      return dispatch.mock.calls.map(([action]) => action).slice(1);
    };

    it("applies the queries again, in order, before it shows the file", async () => {
      const applied: string[] = [];
      const actions = await reload([tab as CsvTab], (predicate) => {
        applied.push(predicate);
        return { generation: applied.length };
      });
      expect(applied).toEqual(["a = 1", "b = 2"]);
      expect(actions).toEqual([
        {
          type: "TAB_METADATA_LOADED",
          payload: { tabId: "tab-1", metadata, view: { generation: 2 } },
        },
      ]);
    });

    const failSecond = (predicate: string) => {
      if (predicate === "b = 2") throw new Error("no column b");
      return { generation: 1 };
    };

    it("shows the whole file and the reason when one can't be applied", async () => {
      const actions = await reload([tab as CsvTab], failSecond);
      expect(actions).toEqual([
        { type: "TAB_METADATA_LOADED", payload: { tabId: "tab-1", metadata } },
        { type: "QUERY_CLEAR", payload: { tabId: "tab-1", outcome: { generation: 2 } } },
        { type: "SET_ERROR", payload: expect.stringContaining("no column b") },
      ]);
    });

    it("says nothing when the tab was closed meanwhile", async () => {
      expect(await reload([], failSecond)).toEqual([]);
    });
  });

  it("switches to the tab that already has the file instead of opening it twice", async () => {
    const dispatch = vi.fn();
    // The same name, composed and decomposed: Finder and the picker differ.
    const tabs = [{ id: "tab-1", filePath: "/tmp/データ.csv".normalize("NFC") }] as CsvTab[];
    const { result } = renderHook(() => useFileOpen(dispatch, tabs));

    await act(async () => {
      await result.current.openFile("tab-2", "/tmp/データ.csv".normalize("NFD"));
    });

    expect(dispatch.mock.calls).toEqual([[{ type: "TAB_SWITCH", payload: { tabId: "tab-1" } }]]);
    expect(invokeMock).not.toHaveBeenCalled();
  });
});
