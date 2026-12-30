import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { $, browser, expect } from "@wdio/globals";
import * as app from "../helpers";

const openOptions = async () => {
  await $("button=Reading options…").click();
  await expect($("dialog")).toBeDisplayed();
};
const startAt = (line: number) => $("#first-line").setValue(String(line));
const reload = async () => {
  await $("dialog").$("button=Reload").click();
  await expect($("dialog")).not.toBeExisting();
};

describe("reading options", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "csv-viewer-options-"));
  const file = (name: string, content: string | Uint8Array) => {
    writeFileSync(path.join(dir, name), content);
    return path.join(dir, name);
  };
  after(() => rmSync(dir, { recursive: true }));
  beforeEach(app.resetApp);

  it("R01 reads the first line as data when there is no header", async () => {
    await app.openFile(app.fixture("items.csv"));
    const headers = await app.headers();
    await openOptions();
    await $("#has-header").click();
    await reload();
    await app.expectResultBar("csv_data (7 rows)");
    expect(await app.headers()).toEqual(headers.map((_, i) => `column${i + 1}`));
    await app.eventually(async () => (await app.column(0))[0], headers[0]);
    await expect(app.fileInfo("No header")).toBeDisplayed();
  });

  it("R02 starts at a line and splits at the chosen character", async () => {
    // Not app.openFile, which waits for rows: read by its first line, the
    // file has three columns and no row that fits.
    await app.pickInDialog(
      file("report.csv", "Sales; 2026; March\n\ncode|city\n001|Tokyo\n002|Osaka\n"),
    );
    await app.toolbar("Open").click();
    await app.expectText("could not be read and are not shown");
    await openOptions();
    await startAt(3);
    await app.choose("Delimiter", "|");
    await reload();
    await app.expectText("Lines 1 to 2 are left out, as set in the reading options.");
    expect(await app.headers()).toEqual(["code", "city"]);
    await app.expectColumn(0, ["001", "002"]);
    await expect(app.fileInfo("Pipe (|)")).toBeDisplayed();
    await $("button=Dismiss").click();
    await app.eventually(() => app.pageHas("are left out"), false);
    // The choices are still there the next time.
    await openOptions();
    await expect($("#first-line")).toHaveValue("3");
    await $("dialog").$("button=Cancel").click();
  });

  it("R03 changes only its own tab, and says that the view is cleared", async () => {
    const [a, b] = ["a.csv", "b.csv"].map((name) => file(name, "x,y\n1,2\n3,4\n"));
    await app.openFile(a);
    await app.openFile(b);
    await app.openWhere();
    await app.applyWhere("x = '1'");
    await app.expectResultBar("2 rows → filtered (1 rows)");
    await openOptions();
    await app.expectText("Reloading clears the filter, the sort and the query result.");
    await $("#has-header").click();
    await reload();
    await app.expectResultBar("csv_data (3 rows)");
    await app.tab("a.csv").click();
    await app.expectResultBar("csv_data (2 rows)");
    expect(await app.headers()).toEqual(["x", "y"]);
  });

  it("R04 keeps the tab as it was when a reload fails", async () => {
    await app.openFile(app.fixture("items.csv"));
    await app.openWhere();
    await app.applyWhere("city = 'Tokyo'");
    await app.expectResultBar("6 rows → filtered (3 rows)");
    await openOptions();
    await startAt(100);
    await reload();
    await app.expectText("Failed to reload file: Can't start at line 100: the file has 7 lines");
    await app.expectResultBar("6 rows → filtered (3 rows)");
    await app.expectColumn("#", ["1", "3", "5"]);
  });

  it("R05 reads files with an unclear encoding as the chosen default", async () => {
    const setDefault = (encoding: string | null) =>
      browser.tauri.execute(
        ({ core }, e) => core.invoke("set_default_encoding", { encoding: e }),
        encoding,
      );
    const before = await browser.tauri.execute(({ core }) =>
      core.invoke<string | null>("get_default_encoding"),
    );
    // ASCII for longer than the part that the detection looks at.
    const sjis = Buffer.from([0x93, 0x8c, 0x8b, 0x9e]); // 東京
    const content = Buffer.concat([
      Buffer.from("id,city\n" + "1,ascii only\n".repeat(2000) + "2,"),
      sjis,
      Buffer.from("\n"),
    ]);
    try {
      await app.openFile(app.fixture("items.csv"));
      await openOptions();
      await app.choose("Read it as", "shift_jis");
      await $("dialog").$("button=Cancel").click();
      await app.openFile(file("late.csv", content));
      await expect(app.fileInfo("Shift_JIS")).toBeDisplayed();
      await app.expectText("Encoding detection was uncertain — reading this file as Shift_JIS");
      await app.openWhere();
      await app.applyWhere("id = '2'");
      await app.expectColumn(1, ["東京"]);
    } finally {
      await setDefault(before);
    }
  });
});
