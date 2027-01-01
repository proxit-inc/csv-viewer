import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRef } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DataGrid } from "./DataGrid";
import type { ColumnLayout } from "../../types";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

// jsdom has no clipboard.
class FakeClipboardItem {
  constructor(readonly data: Record<string, Promise<Blob>>) {}
}
const write = vi.fn(async ([item]: FakeClipboardItem[]) => void (await item.data["text/plain"]));
const onError = vi.fn();
let copyResult: () => Promise<string>;
let widthStyle: HTMLStyleElement;

beforeEach(() => {
  copyResult = async () => "text";
  invokeMock.mockImplementation((command: string) =>
    command === "copy_cells"
      ? copyResult()
      : Promise.resolve({
          rows: [0, 1, 2].map((r) => ["a", "b", "c"].map((c) => `${c}${r}`)),
          totalRows: 3,
          generation: 4,
          rowIds: null,
        }),
  );
  vi.stubGlobal("ClipboardItem", FakeClipboardItem);
  Object.defineProperty(navigator, "clipboard", { value: { write }, configurable: true });
  // See DataGrid.test.tsx: without a width AG-Grid leaves columns out in jsdom.
  widthStyle = document.createElement("style");
  widthStyle.textContent = ".ag-grid-viewport { width: 1280px; }";
  document.head.appendChild(widthStyle);
});

afterEach(() => {
  cleanup();
  widthStyle.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function renderGrid(layout?: ColumnLayout, onLayoutChange = vi.fn()) {
  render(
    <DataGrid
      columns={["a", "b", "c"]}
      layout={layout}
      onLayoutChange={onLayoutChange}
      totalRows={3}
      tabId="tab-1"
      generation={4}
      searchHits={[]}
      currentHitIndex={-1}
      onScrollSave={vi.fn()}
      sort={[]}
      onSortChange={vi.fn()}
      onFilter={vi.fn()}
      onFetchStatus={vi.fn()}
      onError={onError}
      isDetailOpen={false}
      onDetailOpenChange={vi.fn()}
      selectionRef={createRef()}
    />,
  );
  await screen.findByText("c2");
}

const cell = (text: string) => screen.getByText(text).closest(".ag-cell") as HTMLElement;
const selected = () =>
  [...document.querySelectorAll<HTMLElement>(".ag-cell[col-id^='col_']")]
    .filter((c) => c.style.backgroundImage.includes("linear-gradient"))
    .map((c) => c.textContent)
    .sort();
const click = (el: Element, init = {}) => {
  fireEvent.mouseDown(el, init);
  fireEvent.mouseUp(el, init);
};
const pressCopy = (target: Element | Window = window) =>
  fireEvent.keyDown(target, { key: "c", metaKey: true });
const copyRequests = () =>
  invokeMock.mock.calls.filter(([c]) => c === "copy_cells").map(([, args]) => args);

describe("DataGrid cell selection and copy", () => {
  it("copies the dragged range, whichever corner the drag starts from", async () => {
    await renderGrid();
    fireEvent.mouseDown(cell("c2"));
    fireEvent.mouseMove(cell("b1"));
    fireEvent.mouseUp(cell("b1"));
    fireEvent.mouseMove(cell("a0"));
    expect(selected()).toEqual(["b1", "b2", "c1", "c2"]);

    pressCopy();
    expect(copyRequests()).toEqual([
      {
        tabId: "tab-1",
        request: {
          generation: 4,
          startRow: 1,
          endRow: 3,
          columns: [1, 2],
          format: "tsv",
        },
      },
    ]);
    // Started inside the key press: WebKit rejects a write that comes later.
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("extends with Shift-click from where the selection started", async () => {
    await renderGrid();
    click(cell("b1"));
    click(cell("c2"), { shiftKey: true });
    expect(selected()).toEqual(["b1", "b2", "c1", "c2"]);
    click(cell("a0"), { shiftKey: true });
    expect(selected()).toEqual(["a0", "a1", "b0", "b1"]);
    click(cell("a0"));
    expect(selected()).toEqual(["a0"]);
  });

  it("selects whole rows from the row numbers", async () => {
    await renderGrid();
    click(cell("2"));
    expect(selected()).toEqual(["a1", "b1", "c1"]);
  });

  it("selects a column by right-clicking its header, and offers the formats", async () => {
    await renderGrid();
    fireEvent.contextMenu(screen.getByText("b"));
    expect(selected()).toEqual(["b0", "b1", "b2"]);
    fireEvent.click(screen.getByText("Copy as Markdown table"));
    expect(copyRequests()[0].request).toMatchObject({
      startRow: 0,
      endRow: 3,
      columns: [1],
      format: "markdown",
    });
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("copies what is on screen when columns are pinned and hidden", async () => {
    await renderGrid({ pinned: [2], hidden: [1] });
    expect(screen.queryByText("b0")).toBeNull();
    click(cell("c0"));
    click(cell("a1"), { shiftKey: true });
    expect(selected()).toEqual(["a0", "a1", "c0", "c1"]);
    pressCopy();
    expect(copyRequests()[0].request).toMatchObject({ startRow: 0, endRow: 2, columns: [2, 0] });
  });

  it("offers to pin and hide a column, but not to hide the last one", async () => {
    const onLayoutChange = vi.fn();
    await renderGrid({ pinned: [2], hidden: [1] }, onLayoutChange);
    fireEvent.contextMenu(screen.getByText("c"));
    fireEvent.click(screen.getByText("Unpin"));
    expect(onLayoutChange).toHaveBeenLastCalledWith({ pinned: [], hidden: [1] });
    fireEvent.contextMenu(screen.getByText("a"));
    fireEvent.click(screen.getByText("Hide column"));
    expect(onLayoutChange).toHaveBeenLastCalledWith({ pinned: [2], hidden: [0, 1] });
    cleanup();
    await renderGrid({ pinned: [], hidden: [0, 1] });
    fireEvent.contextMenu(screen.getByText("c"));
    expect(screen.queryByText("Hide column")).toBeNull();
  });

  it("keeps the selection when right-clicking inside it, and replaces it outside", async () => {
    await renderGrid();
    click(cell("a0"));
    click(cell("b1"), { shiftKey: true });
    fireEvent.contextMenu(cell("b0"));
    expect(selected()).toEqual(["a0", "a1", "b0", "b1"]);
    fireEvent.contextMenu(cell("c2"));
    expect(selected()).toEqual(["c2"]);
  });

  it("closes the menu with Esc without passing the key on", async () => {
    await renderGrid();
    const onKey = vi.fn();
    window.addEventListener("keydown", onKey);
    fireEvent.contextMenu(cell("a0"));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    window.removeEventListener("keydown", onKey);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onKey).not.toHaveBeenCalled();
  });

  it("leaves ⌘C alone in an input and when nothing is selected", async () => {
    await renderGrid();
    pressCopy();
    click(cell("a0"));
    const input = document.body.appendChild(document.createElement("input"));
    pressCopy(input);
    input.remove();
    expect(copyRequests()).toEqual([]);
  });

  it("reports why a copy failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    copyResult = () => Promise.reject("Can't copy: too many");
    await renderGrid();
    click(cell("a0"));
    pressCopy();
    await waitFor(() => expect(onError).toHaveBeenCalledWith("Can't copy: too many"));
  });
});
