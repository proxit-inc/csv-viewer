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
      payload: { tabId: "tab-1", options: { ...DEFAULT_READ_OPTIONS, encoding: "shift_jis" } },
    });
    expect(dispatch).toHaveBeenNthCalledWith(2, {
      type: "TAB_METADATA_LOADED",
      payload: { tabId: "tab-1", metadata },
    });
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
