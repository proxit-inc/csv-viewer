import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { $, browser, expect } from "@wdio/globals";
import { Key } from "webdriverio";
import * as app from "../helpers";

const fire = (type: string, selector: string) =>
  browser.execute(
    (t, s) =>
      document
        .querySelector(s)!
        .dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true })),
    type,
    selector,
  );
const menuItem = (label: string) => $(`//button[@role="menuitem"][.="${label}"]`);
async function onHeader(column: number, label: string) {
  await fire("contextmenu", `.ag-header-cell[col-id="col_${column}"]`);
  await menuItem(label).click();
}
const expectHeaders = (...names: string[]) => app.eventually(app.headers, names);
const left = (name: string) => app.headerCell(name).getLocation("x");

describe("columns", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "csv-viewer-columns-"));
  after(() => rmSync(dir, { recursive: true }));
  beforeEach(app.resetApp);

  it("H01 keeps a pinned column in view while the others scroll", async () => {
    const wide = path.join(dir, "wide.csv");
    const line = (cell: (i: number) => string) =>
      Array.from({ length: 30 }, (_, i) => cell(i)).join(",");
    writeFileSync(wide, `${line((i) => `c${i}`)}\n${line((i) => `v${i}`)}\n`);
    await app.openFile(wide);
    await onHeader(3, "Pin to the left");
    await app.eventually(async () => (await app.headers()).slice(0, 3), ["c3", "c0", "c1"]);
    const pinnedAt = await left("c3");
    // To the last column, and so away from the first.
    await browser.keys([Key.Command, Key.ArrowRight]);
    await expect(app.headerCell("c29")).toBeDisplayedInViewport();
    await app.expectColumn(3, ["v3"]);
    expect(await left("c3")).toBe(pinnedAt);
    await onHeader(3, "Unpin");
    await app.eventually(async () => (await app.headers()).includes("c3"), false);
    await browser.keys([Key.Command, Key.ArrowLeft]);
    await app.eventually(async () => (await app.headers()).slice(0, 4), ["c0", "c1", "c2", "c3"]);
  });

  it("H02 hides columns and brings them back, each tab on its own", async () => {
    await app.openFile(app.fixture("items.csv"));
    await app.headerCell("id").$(".ag-header-cell-resize").dragAndDrop({ x: 60, y: 0 });
    const width = await app.headerCell("id").getSize("width");
    expect(width).toBeGreaterThan(180);
    await onHeader(1, "Hide column");
    await onHeader(2, "Hide column");
    await expectHeaders("id", "amount");
    // Resizing isn't undone.
    expect(await app.headerCell("id").getSize("width")).toBe(width);

    // Still so after filtering and in another tab, but not in other columns.
    await app.openWhere();
    await app.applyWhere("city = 'Tokyo'");
    await app.expectResultBar("6 rows → filtered (3 rows)");
    await expectHeaders("id", "amount");
    await app.openFile(app.fixture("details.csv"));
    await expect($("button*=hidden column")).not.toBeExisting();
    await app.tab("items.csv").click();
    await expectHeaders("id", "amount");
    await app.openSql();
    await app.applySql("SELECT city, name FROM csv_data");
    await expectHeaders("city", "name");
    await $("button=Reset").click();
    await app.expectResultBar("csv_data (6 rows)");

    await $("button=2 hidden columns").click();
    await menuItem("city").click();
    await expectHeaders("id", "city", "amount");
    await $("button=1 hidden column").click();
    await menuItem("Show all").click();
    await expectHeaders("id", "name", "city", "amount");
    await expect($("button*=hidden column")).not.toBeExisting();
  });

  it("H03 copies and exports what is on screen, and goes to a hidden column", async () => {
    await app.openFile(app.fixture("items.csv"));
    await app.captureClipboard();
    await onHeader(3, "Pin to the left");
    await onHeader(1, "Hide column");
    await expectHeaders("amount", "id", "city");
    await $('[row-index="0"] .ag-cell[col-id="__rowNum"]').click();
    await browser.keys([Key.Command, "c"]);
    await app.eventually(app.copied, ["9\t1\tTokyo"]);
    await app.eventually(
      async () => (await app.statusBar()).replace(/\s+/g, " ").includes("3 cells selected"),
      true,
    );

    // A file has its columns in their own order.
    const exported = path.join(dir, "out.csv");
    await app.toolbar("Export").click();
    const dialog = await browser.tauri.mock("plugin:dialog|save");
    await dialog.mockResolvedValue(exported);
    await $("button=Export…").click();
    await app.expectText("Exported 6 rows to out.csv.");
    expect(readFileSync(exported, "utf8")).toMatch(/^id,city,amount\n1,Tokyo,9\n/);
    await $("button=Done").click();

    await browser.keys([Key.Command, "l"]);
    await $("#go-to-row").setValue("4");
    await $("#go-to-column").setValue("name");
    await browser.keys(Key.Enter);
    await expectHeaders("amount", "id", "name", "city");
    await app.captureClipboard();
    await browser.keys([Key.Command, "c"]);
    await app.eventually(app.copied, ["delta"]);
  });

  it("H04 scrolls sideways to a hit, and searches only the columns shown", async () => {
    const wide = path.join(dir, "hits.csv");
    const line = (cell: (i: number) => string) =>
      Array.from({ length: 30 }, (_, i) => cell(i)).join(",");
    const hit = (i: number) => (i === 1 || i === 20 || i === 28 ? "needle" : `v${i}`);
    writeFileSync(wide, `${line((i) => `c${i}`)}\n${line(hit)}\n`);
    await app.openFile(wide);
    await app.toolbar("Search").click();
    await app.textInput().setValue("needle");
    await app.expectText("1 / 3");
    for (const [shown, column] of [
      ["2 / 3", "c20"],
      ["3 / 3", "c28"],
      ["1 / 3", "c1"],
      ["2 / 3", "c20"],
    ]) {
      await $('button[title="Next (Enter)"]').click();
      await app.expectText(shown);
      await expect(app.headerCell(column)).toBeDisplayedInViewport();
    }

    // Stays at the hit in c20 when that in c1 goes.
    await browser.keys([Key.Command, Key.ArrowLeft]);
    await browser.execute(() => (document.activeElement as HTMLElement).blur());
    await browser.keys([Key.Command, Key.ArrowLeft]);
    await expect(app.headerCell("c1")).toBeDisplayedInViewport();
    await onHeader(1, "Hide column");
    await app.expectText("1 / 2");
    await expect(app.headerCell("c20")).toBeDisplayedInViewport();
    await onHeader(20, "Hide column");
    await app.expectText("1 / 1");
    await expect(app.headerCell("c28")).toBeDisplayedInViewport();
    await onHeader(28, "Hide column");
    await app.expectText("0 results in the columns shown");
    await $("button=3 hidden columns").click();
    await menuItem("Show all").click();
    await app.expectText("1 / 3");
  });
});
