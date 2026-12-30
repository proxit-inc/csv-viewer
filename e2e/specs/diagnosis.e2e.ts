import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { $, expect } from "@wdio/globals";
import * as app from "../helpers";

const details = () => $("button=Show details").click();
const goTo = (row: string) => $(`button=Go to row ${row}`).click();

describe("diagnosis", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "csv-viewer-diagnosis-"));
  const open = (name: string, content: string | Uint8Array) => {
    writeFileSync(path.join(dir, name), content);
    return app.openFile(path.join(dir, name));
  };
  // Row 1501 is the first one with a leading zero.
  const zips = ["id,zip,day"];
  for (let i = 1; i <= 3000; i++) zips.push(`${i},${i > 1500 ? `0${i}` : i},2026-01-02`);
  after(() => rmSync(dir, { recursive: true }));
  beforeEach(app.resetApp);

  it("P01 names the column that Excel could change, and goes to the first value", async () => {
    await open("zips.csv", zips.join("\n"));
    await app.expectText("Excel could change values in “zip”");
    await details();
    await app.expectText("zip: 1,500 values could lose the leading zeros in Excel, such as 01501");
    await goTo("1,501");
    await app.eventually(async () => (await app.column("#")).includes("1501"), true);
    await $("button=Dismiss").click();
    await app.eventually(() => app.pageHas("Excel could change"), false);
    expect(await app.pageHas("such as 01501")).toBe(false);
  });

  it("P02 clears the filter to go to a value", async () => {
    await open("zips.csv", zips.join("\n"));
    await app.openWhere();
    await app.applyWhere("id = '2'");
    await app.expectColumn("#", ["2"]);
    await details();
    await app.expectText("Going to a row clears the filter, the sort and the query result.");
    await goTo("1,501");
    await app.expectResultBar("csv_data (3,000 rows)");
    await app.eventually(async () => (await app.column("#")).includes("1501"), true);
  });

  it("P03 finds a quote that is not closed and unreadable characters", async () => {
    await open("quote.csv", 'id,name\n1,a\n2,"b\n3,\uFFFD\n');
    await app.expectText("1 quote is not closed · 1 value with unreadable characters");
    await details();
    await app.expectText("1 value with a quote that is not closed (line 3)");
    await expect($("button=Go to row 2")).toBeDisplayed();
    await expect($("button=Go to row 3")).toBeDisplayed();
  });

  it("P05 shows the other rows in full in spite of a quote that is not closed", async () => {
    await open("quotes.csv", 'id,name\n1,"a, b"\n2,"b\n3,"c, d"\n');
    await app.expectText("1 quote is not closed");
    await app.expectResultBar("csv_data (3 rows)");
    await app.expectColumn(1, ["a, b", '"b', "c, d"]);
  });

  it("P04 shows nothing for a file without problems", async () => {
    await open("quote.csv", 'id,name\n1,"b\n');
    await app.expectText("1 quote is not closed");
    await app.openFile(app.fixture("items.csv"));
    // The check of this small file takes far less.
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await $("button=Show details").isExisting()).toBe(false);
    expect(await $("button=Dismiss").isExisting()).toBe(false);
  });
});
