import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { $, browser, expect } from "@wdio/globals";
import { Key } from "webdriverio";
import * as app from "../helpers";

/** Opens the dialog; `choices` are the values of its selects. */
async function openExport(choices: Record<string, string> = {}) {
  await app.toolbar("Export").click();
  await expect($("dialog")).toBeDisplayed();
  for (const [label, value] of Object.entries(choices)) await choose(label, value);
}
/** By script: the embedded driver's option click has no effect. */
const choose = (label: string, value: string) =>
  browser.execute(
    (l, v) => {
      const el = document.querySelector<HTMLSelectElement>(`dialog select[aria-label="${l}"]`)!;
      el.value = v;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    },
    label,
    value,
  );
async function exportTo(file: string) {
  const dialog = await browser.tauri.mock("plugin:dialog|save");
  await dialog.mockResolvedValue(file);
  await $("button=Export…").click();
}
const finish = () => $("button=Done").click();

describe("export", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "csv-viewer-export-"));
  const file = (name: string) => path.join(dir, name);
  after(() => rmSync(dir, { recursive: true }));
  afterEach(async () => {
    const cancel = $("//dialog//button[.='Cancel']");
    if (await cancel.isExisting()) await cancel.click();
    await expect($("dialog")).not.toBeExisting();
  });
  beforeEach(app.resetApp);

  it("X01 writes the filtered and sorted rows, which read back the same", async () => {
    await expect(app.toolbar("Export")).toBeDisabled();
    writeFileSync(file("codes.csv"), 'code,note\n003,"a,b"\n001,"line 1\nline 2"\n002,skip\n');
    await app.openFile(file("codes.csv"));
    await app.openWhere();
    await app.applyWhere("note <> 'skip'");
    await app.expectResultBar("3 rows → filtered (2 rows)");
    await app.sortBy("code");
    await app.expectColumn(0, ["001", "003"]);
    await browser.keys([Key.Command, "e"]);
    await app.expectText("Export 2 rows");
    await exportTo(file("sorted.csv"));
    await app.expectText("Exported 2 rows to sorted.csv.");
    expect(readFileSync(file("sorted.csv"), "utf8")).toBe(
      'code,note\n001,"line 1\nline 2"\n003,"a,b"\n',
    );
    await finish();
    await app.openFile(file("sorted.csv"));
    await app.expectResultBar("csv_data (2 rows)");
    await app.expectColumn(0, ["001", "003"]);
    await app.expectColumn(1, ["line 1↵line 2", "a,b"]);
  });

  it("X02 writes the selected columns with the Excel settings", async () => {
    await app.openFile(app.fixture("items.csv"));
    await $('//*[@row-index="0"]//div[@col-id="col_1"]').dragAndDrop(
      $('//*[@row-index="1"]//div[@col-id="col_2"]'),
    );
    await openExport({ Columns: "selected" });
    await $("button=Use Excel settings").click();
    await exportTo(file("excel.csv"));
    await app.expectText("Exported 6 rows to excel.csv.");
    const text = readFileSync(file("excel.csv"), "utf8");
    expect(text.startsWith("\uFEFFname,city\r\nalpha,Tokyo\r\n")).toBe(true);
    await finish();
    // The choices stay for the next export, except for the columns.
    await openExport();
    await expect($('select[aria-label="Encoding"]')).toHaveValue("utf8Bom");
    await expect($('select[aria-label="Columns"]')).toHaveValue("all");
    await choose("Encoding", "utf8");
    await choose("Line endings", "lf");
  });

  it("X03 asks before replacing characters Shift_JIS doesn't have", async () => {
    writeFileSync(file("emoji.csv"), "id,都市\n1,東京\n2,😀大阪\n");
    await app.openFile(file("emoji.csv"));
    await openExport({ Encoding: "shiftJis" });
    await exportTo(file("sjis.csv"));
    await app.expectText("Shift_JIS doesn't have 1 character of this data");
    await app.expectText("The first is “😀” in row 2, column “都市”.");
    expect(readdirSync(dir)).not.toContain("sjis.csv");
    await $("button=Replace and export").click();
    await app.expectText("Exported 2 rows to sjis.csv.");
    expect(new TextDecoder("shift_jis").decode(readFileSync(file("sjis.csv")))).toBe(
      "id,都市\n1,東京\n2,?大阪\n",
    );
    await finish();
    await openExport({ Encoding: "utf8" });
  });

  it("X04 splits the rows over several files", async () => {
    await app.openFile(app.fixture("items.csv"));
    await openExport();
    await $("#export-split").click();
    await $('input[aria-label="Rows per file"]').setValue("4");
    await exportTo(file("part.csv"));
    await app.expectText("Exported 6 rows to 2 files, part-1.csv to part-2.csv.");
    const parts = [1, 2].map((n) => readFileSync(file(`part-${n}.csv`), "utf8").split("\n"));
    expect(parts.map((lines) => lines.length)).toEqual([6, 4]);
    expect(parts[1][0]).toBe(parts[0][0]);
    await finish();
    await openExport();
    await exportTo(file("part.csv"));
    await app.expectText("Can't export: part-1.csv already exists");
    await $("#export-split").click();
  });

  it("X05 shows progress over 1,000,000 rows and can be cancelled", async () => {
    await app.openFile(app.testData("utf8_100k.csv"));
    await app.openSql();
    await app.applySql("SELECT a.* FROM csv_data a, range(10) LIMIT 1000000");
    await app.expectResultBar("100,000 rows → sql (1,000,000 rows)", 30_000);
    await openExport();
    await exportTo(file("large.csv"));
    const progress = () =>
      browser.execute(() => document.querySelector<HTMLProgressElement>("progress")?.value ?? -1);
    await browser.waitUntil(async () => (await progress()) > 0, { interval: 50 });
    // ⌘W behind the dialog must not close the tab.
    await browser.keys([Key.Command, "w"]);
    await $("dialog").$("button=Cancel").click();
    await app.expectText("Export 1,000,000 rows");
    expect(await app.tabNames()).toEqual(["utf8_100k.csv"]);
    expect(readdirSync(dir).filter((n) => /large|tmp/.test(n))).toEqual([]);
  });

  it("X06 refuses a file that is open in a tab", async () => {
    writeFileSync(file("source.csv"), "a,b\n1,2\n");
    await app.openFile(file("source.csv"));
    await app.openFile(app.fixture("items.csv"));
    await openExport();
    await exportTo(file("source.csv"));
    await app.expectText("Can't export: source.csv is open in a tab — choose another name");
    expect(readFileSync(file("source.csv"), "utf8")).toBe("a,b\n1,2\n");
  });
});
