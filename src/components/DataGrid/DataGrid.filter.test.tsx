import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createRef } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DataGrid } from "./DataGrid";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const onFilter = vi.fn();
let rowsLoad: boolean;
let countValues: () => Promise<unknown>;
let widthStyle: HTMLStyleElement;

beforeEach(() => {
  rowsLoad = true;
  invokeMock.mockImplementation((command: string) => {
    if (command === "count_values") return countValues();
    if (!rowsLoad) return new Promise(() => {});
    return Promise.resolve({ rows: [["Tokyo", ""]], totalRows: 1, generation: 0, rowIds: null });
  });
  // See DataGrid.test.tsx: without a width AG-Grid leaves columns out in jsdom.
  widthStyle = document.createElement("style");
  widthStyle.textContent = ".ag-grid-viewport { width: 1280px; }";
  document.head.appendChild(widthStyle);
});

afterEach(() => {
  cleanup();
  widthStyle.remove();
  vi.clearAllMocks();
});

async function openMenu(selector: string) {
  render(
    <DataGrid
      columns={["city", "note"]}
      totalRows={1}
      tabId="tab-1"
      generation={0}
      searchHits={[]}
      currentHitIndex={-1}
      onScrollSave={vi.fn()}
      sort={[]}
      onSortChange={vi.fn()}
      onFilter={onFilter}
      onFetchStatus={vi.fn()}
      onError={vi.fn()}
      isDetailOpen={false}
      onDetailOpenChange={vi.fn()}
      selectionRef={createRef()}
    />,
  );
  if (rowsLoad) await screen.findByText("Tokyo");
  await waitFor(() => expect(document.querySelector(selector)).not.toBeNull());
  fireEvent.contextMenu(document.querySelector(selector)!);
}
const items = () => screen.getAllByRole("menuitem").map((i) => i.textContent);

it("filters by the right-clicked cell or excludes it", async () => {
  await openMenu('.ag-cell[col-id="col_0"]');
  fireEvent.click(screen.getByText('Filter by "Tokyo"'));
  expect(onFilter).toHaveBeenLastCalledWith(`"city" = 'Tokyo'`);
  fireEvent.contextMenu(document.querySelector('.ag-cell[col-id="col_1"]')!);
  fireEvent.click(screen.getByText("Exclude empty"));
  expect(onFilter).toHaveBeenLastCalledWith(`coalesce("note"::VARCHAR, '') <> ''`);
});

it("doesn't take a row that is still loading for an empty one", async () => {
  rowsLoad = false;
  await openMenu('.ag-row .ag-cell[col-id="col_0"]');
  expect(items()).not.toContain("Filter by empty");
});

it("offers no filter on the row numbers", async () => {
  await openMenu('.ag-cell[col-id="__rowNum"]');
  expect(items().filter((item) => /filter|exclude/i.test(item!))).toEqual([]);
});

it("lists a column's values from its header", async () => {
  countValues = async () => ({
    values: [
      { value: "Tokyo", count: 1200 },
      { value: "", count: 3 },
    ],
    distinctCount: 500,
  });
  await openMenu('.ag-header-cell[col-id="col_0"]');
  fireEvent.click(screen.getByText("Filter by value…"));
  await screen.findByText("Top 2 of 500 values");
  expect(invokeMock).toHaveBeenCalledWith("count_values", { tabId: "tab-1", column: "city" });
  expect(items()).toEqual(["Tokyo1,200", "(empty)3"]);
  fireEvent.click(screen.getByText("(empty)"));
  expect(onFilter).toHaveBeenCalledWith(`coalesce("city"::VARCHAR, '') = ''`);
  expect(screen.queryByRole("menu")).toBeNull();
});

it("shows why the values can't be counted", async () => {
  countValues = () => Promise.reject("Query timed out after 5000 ms");
  await openMenu('.ag-header-cell[col-id="col_0"]');
  fireEvent.click(screen.getByText("Filter by value…"));
  await screen.findByText("Query timed out after 5000 ms");
});
