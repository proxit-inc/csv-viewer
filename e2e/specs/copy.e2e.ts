import { $, browser, expect } from "@wdio/globals";
import { Key } from "webdriverio";
import * as app from "../helpers";
import { hasSpreadsheet, readCells } from "../spreadsheet";

const cell = (row: number, column: number | "#") =>
  $(
    `//*[@row-index="${row}"]//div[contains(@class,"ag-cell") and @col-id="${
      column === "#" ? "__rowNum" : `col_${column}`
    }"]`,
  );
// Dispatched in the page: the embedded driver has no right-click, and no way
// to hold Shift while clicking.
const mouse = (type: string, selector: string, init: MouseEventInit = {}) =>
  browser.execute(
    (t, s, i) =>
      document
        .querySelector(s)!
        .dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, ...i })),
    type,
    selector,
    init,
  );
const cellSelector = (row: number, column: number) =>
  `[row-index="${row}"] .ag-cell[col-id="col_${column}"]`;
const copy = () => browser.keys([Key.Command, "c"]);
const menuItem = (label: string) => $(`//button[@role="menuitem"][.="${label}"]`);
const expectCopied = (...texts: string[]) => app.eventually(app.copied, texts);

describe("copy", () => {
  beforeEach(async () => {
    await app.resetApp();
    await app.captureClipboard();
  });

  it("C01 copies a cell, a dragged range and a Shift-clicked range", async () => {
    await app.openFile(app.fixture("items.csv"));
    await cell(1, 1).click();
    await copy();
    await expectCopied("bravo");
    await cell(0, 1).dragAndDrop(cell(2, 2));
    await copy();
    const range = "alpha\tTokyo\nbravo\tOsaka\ncharlie\tTokyo";
    await expectCopied("bravo", range);
    await cell(0, 1).click();
    await mouse("mousedown", cellSelector(2, 2), { shiftKey: true });
    await mouse("mouseup", cellSelector(2, 2), { shiftKey: true });
    await copy();
    await expectCopied("bravo", range, range);
  });

  it("C02 copies whole rows from the row numbers", async () => {
    await app.openFile(app.fixture("items.csv"));
    await cell(1, "#").dragAndDrop(cell(2, "#"));
    await copy();
    await expectCopied("2\tbravo\tOsaka\t100\n3\tcharlie\tTokyo\t25");
  });

  it("C03 copies with headers and as Markdown from the menu", async () => {
    await app.openFile(app.fixture("items.csv"));
    await cell(0, 1).dragAndDrop(cell(1, 2));
    await mouse("contextmenu", cellSelector(0, 1));
    await menuItem("Copy with headers").click();
    await expectCopied("name\tcity\nalpha\tTokyo\nbravo\tOsaka");
    await mouse("contextmenu", cellSelector(0, 1));
    await menuItem("Copy as Markdown table").click();
    await app.eventually(
      async () => (await app.copied()).at(-1),
      "| name | city |\n| --- | --- |\n| alpha | Tokyo |\n| bravo | Osaka |",
    );
    await expect($('[role="menu"]')).not.toBeExisting();
  });

  it("C04 copies a whole column, including rows never shown", async () => {
    await app.openFile(app.testData("utf8_100k.csv"));
    await mouse("contextmenu", '.ag-header-cell[col-id="col_0"]');
    await menuItem("Copy⌘C").click();
    await app.eventually(
      () =>
        browser.execute(() => {
          const rows = (window as unknown as { __copied: string[] }).__copied[0]?.split("\n") ?? [];
          return [rows.length, rows[0], rows.at(-1)];
        }),
      [100_000, "1", "100000"],
    );
  });

  it("C05 copies what a filtered and sorted view shows", async () => {
    await app.openFile(app.fixture("items.csv"));
    await app.openWhere();
    await app.applyWhere("city = 'Tokyo'");
    await app.expectColumn(3, ["9", "25", "250"]);
    await app.sortBy("amount");
    await app.eventually(() => app.headerCell("amount").getAttribute("aria-sort"), "ascending");
    await app.sortBy("amount");
    await app.expectColumn(3, ["250", "25", "9"]);
    await cell(0, 1).dragAndDrop(cell(2, 1));
    await copy();
    await expectCopied("echo\ncharlie\nalpha");
  });

  it("C06 says so when too many cells are selected", async () => {
    await app.openFile(app.testData("utf8_100k.csv"));
    const columns = (await app.headers()).length;
    await app.openSql();
    await app.applySql("SELECT a.* FROM csv_data a, range(10) LIMIT 1000000");
    await app.expectResultBar("100,000 rows → sql (1,000,000 rows)", 30_000);
    await mouse("contextmenu", '.ag-header-cell[col-id="__rowNum"]');
    await menuItem("Copy⌘C").click();
    await app.expectText(`Can't copy: ${columns * 1_000_000} cells are selected`);
    expect(await app.copied()).toEqual([]);
  });

  it("C07 pastes into a spreadsheet as the same cells", async function () {
    if (!hasSpreadsheet()) this.skip();
    await app.openFile(app.testData("copy_cells.csv"));
    await cell(0, "#").dragAndDrop(cell(6, "#"));
    await mouse("contextmenu", cellSelector(0, 0));
    await menuItem("Copy with headers").click();
    await app.eventually(async () => (await app.copied()).length, 1);
    const [copied] = await app.copied();
    expect(readCells({ copied })).toBe(readCells({ file: app.testData("copy_cells.xlsx") }));
  });
});
