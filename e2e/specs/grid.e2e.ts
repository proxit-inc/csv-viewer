import { $, browser, expect } from "@wdio/globals";
import { Key } from "webdriverio";
import * as app from "../helpers";

const width = (name: string) => app.headerCell(name).getSize("width");
const sortDirection = (name: string) => app.headerCell(name).getAttribute("aria-sort");

describe("grid", () => {
  beforeEach(app.resetApp);

  it("G01 loads only the visible rows, and the last row on scroll", async () => {
    await app.openFile(app.testData("utf8_100k.csv"));
    expect((await app.column(0)).length).toBeLessThan(200);
    await browser.execute(() => {
      const vp = document.querySelector(".ag-grid-viewport")!;
      vp.scrollTop = vp.scrollHeight;
    });
    await app.eventually(async () => (await app.column(0)).at(-1), "100000");
    expect((await app.column("#")).at(-1)).toBe("100000");
  });

  it("G02 sorts numeric columns as numbers: ascending, descending, none", async () => {
    await app.openFile(app.fixture("items.csv"));
    await expect(app.toolbar("Sort")).toBeDisabled();
    await app.sortBy("amount");
    await app.expectColumn(3, ["3", "9", "25", "100", "250", "1000"]);
    expect(await sortDirection("amount")).toBe("ascending");
    // "#" keeps the original row numbers
    await app.expectColumn("#", ["6", "1", "3", "2", "5", "4"]);
    await app.sortBy("amount");
    await app.expectColumn(3, ["1000", "250", "100", "25", "9", "3"]);
    expect(await sortDirection("amount")).toBe("descending");
    await app.sortBy("amount");
    await app.eventually(() => sortDirection("amount"), "none");
  });

  it("G12 sorts dates by day, and aligns number columns to the right", async () => {
    await app.openFile(app.fixture("dates.csv"));
    const isRight = async (name: string) => {
      const column = await app.headerCell(name).getAttribute("col-id");
      const align = (
        await $(`[row-index="0"] .ag-cell[col-id="${column}"]`).getCSSProperty("text-align")
      ).value;
      return align === "right" || align === "end";
    };
    expect(await isRight("amount")).toBe(true);
    expect(await isRight("id")).toBe(true);
    expect(await isRight("date")).toBe(false);
    expect(await isRight("note")).toBe(false);

    await app.sortBy("date");
    await app.expectColumn(1, ["2026/1/2", "2026/1/10", "2026/10/1"]);
    await app.expectColumn("#", ["2", "4", "1", "3"]); // the one without a date last
    await app.sortBy("date");
    await app.expectColumn("#", ["1", "4", "2", "3"]);

    // Without the "abc" the notes are numbers, too.
    await app.openWhere();
    await app.applyWhere("note <> 'abc'");
    await app.expectResultBar("4 rows → filtered (3 rows)");
    await app.eventually(() => isRight("note"), true);
  });

  it("G09 loads the font of the sort arrow under the app's CSP", async () => {
    await app.openFile(app.fixture("items.csv"));
    await app.sortBy("amount");
    await app.eventually(
      () => browser.execute(() => [...document.fonts].map((f) => `${f.family}: ${f.status}`)),
      ["agGridAlpine: loaded"],
    );
  });

  it("G03 sorts text columns alphabetically and clears from the toolbar", async () => {
    await app.openFile(app.fixture("items.csv"));
    await app.sortBy("name");
    await app.eventually(() => sortDirection("name"), "ascending");
    await app.sortBy("name");
    await app.expectColumn(1, ["foxtrot", "echo", "delta", "charlie", "bravo", "alpha"]);
    await app.toolbar("Sort").click();
    await app.eventually(() => sortDirection("name"), "none");
    await expect(app.toolbar("Sort")).toBeDisabled();
  });

  it("G04 returns to file order when the sort is cleared", async () => {
    await app.openFile(app.fixture("items.csv"));
    await app.sortBy("amount");
    await app.expectColumn(0, ["6", "1", "3", "2", "5", "4"]);
    await app.toolbar("Sort").click();
    await app.eventually(async () => (await app.column(0)).join(), "1,2,3,4,5,6");
  });

  it("G05 keeps the active filter when sorting", async () => {
    await app.openFile(app.fixture("items.csv"));
    await app.openWhere();
    await app.applyWhere("city = 'Tokyo'");
    await app.expectColumn(3, ["9", "25", "250"]);
    await app.sortBy("amount");
    await app.eventually(() => sortDirection("amount"), "ascending");
    await app.sortBy("amount");
    await app.expectColumn(3, ["250", "25", "9"]);
    // The numbers of the rows in the file, not in the filtered view.
    await app.expectColumn("#", ["5", "3", "1"]);
    await app.expectResultBar("6 rows → filtered (3 rows)");
  });

  it("G08 sorts without bringing back a filter that was reset or never applied", async () => {
    await app.openFile(app.fixture("items.csv"));
    await app.openWhere();
    await app.applyWhere("city = 'Tokyo'");
    await app.expectResultBar("6 rows → filtered (3 rows)");
    await $("button=Reset").click();
    await app.expectResultBar("csv_data (6 rows)");
    await app.sortBy("amount");
    await app.expectColumn(3, ["3", "9", "25", "100", "250", "1000"]);
    await app.whereInput().setValue("city = 'Osaka'");
    await app.sortBy("amount");
    await app.expectColumn(3, ["1000", "250", "100", "25", "9", "3"]);
  });

  it("G06 resizes a column by dragging its header edge", async () => {
    await app.openFile(app.fixture("items.csv"));
    const before = await width("name");
    const edge = await app.headerCell("name").$(".ag-header-cell-resize");
    await edge.dragAndDrop({ x: 80, y: 0 });
    await app.eventually(async () => Math.round((await width("name")) - before), 80);
  });

  it("G07 auto-fits a column on header edge double-click", async () => {
    await app.openFile(app.fixture("items.csv"));
    const before = await width("id");
    // The embedded driver sends two clicks but no dblclick event.
    await browser.execute(() =>
      document
        .querySelector('.ag-header-cell[col-id="col_0"] .ag-header-cell-resize')!
        .dispatchEvent(new MouseEvent("dblclick", { bubbles: true, detail: 2 })),
    );
    await app.eventually(async () => (await width("id")) < before, true);
  });

  const selected = async () => {
    await app.captureClipboard();
    await browser.keys([Key.Command, "c"]);
    await app.eventually(async () => (await app.copied()).length, 1);
    return (await app.copied())[0];
  };

  it("G10 goes to the first and last row and column with ⌘ and the arrows", async () => {
    await app.openFile(app.testData("utf8_100k.csv"));
    const started = Date.now();
    await browser.keys([Key.Command, Key.ArrowDown]);
    await app.eventually(async () => (await app.column("#")).at(-1), "100000");
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(await selected()).toBe("100000");
    await browser.keys([Key.Command, Key.ArrowRight]);
    const last = (await selected())!;
    expect(last).not.toBe("100000");
    expect((await app.column("#")).at(-1)).toBe("100000");
    await browser.keys([Key.Command, Key.ArrowLeft]);
    expect(await selected()).toBe("100000");
    await browser.keys([Key.Command, Key.ArrowUp]);
    await app.eventually(async () => (await app.column("#"))[0], "1");
    expect(await selected()).toBe("1");
  });

  it("G11 goes to a row by its number in the file, and to a column by its name", async () => {
    await app.openFile(app.fixture("items.csv"));
    await app.openWhere();
    await app.applyWhere("city <> 'Osaka'");
    await app.sortBy("amount");
    await app.expectColumn("#", ["1", "3", "5", "4"]);

    await browser.keys([Key.Command, "l"]);
    await expect($("h2=Go to a row or column")).toBeDisplayed();
    await $("#go-to-row").setValue("2");
    await browser.keys(Key.Enter);
    await app.expectText("Row 2 isn't among the rows shown.");
    await $("#go-to-row").setValue("5");
    await $("#go-to-column").setValue("nam");
    await browser.keys(Key.Enter);
    await expect($("h2=Go to a row or column")).not.toBeExisting();
    expect(await selected()).toBe("echo");

    // From the menu bar; without a row number, the column in the same row.
    await browser.tauri.emitEvent("go-to", null);
    await $("#go-to-column").setValue("CITY");
    await $("button=Go").click();
    await expect($("h2=Go to a row or column")).not.toBeExisting();
    expect(await selected()).toBe("Tokyo");
    await app.expectResultBar("6 rows → filtered (4 rows)");
  });
});
