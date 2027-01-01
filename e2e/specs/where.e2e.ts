import { $, $$, browser, expect } from "@wdio/globals";
import { Key } from "webdriverio";
import * as app from "../helpers";

describe("where filter", () => {
  beforeEach(async () => {
    await app.resetApp();
    await app.openFile(app.fixture("items.csv"));
    await app.openWhere();
  });

  // Repeats invoke()-triggering input followed by script execution: the
  // sequence reported to wedge the embedded driver in
  // https://github.com/webdriverio/desktop-mobile/issues/591
  it("W01 applies and resets, keeping the original row numbers", async () => {
    for (const [city, rows] of [
      ["Tokyo", ["1", "3", "5"]],
      ["Osaka", ["2", "6"]],
      ["Nagoya", ["4"]],
    ] as const) {
      await app.applyWhere(`city = '${city}'`);
      await app.expectResultBar(`6 rows → filtered (${rows.length} rows)`);
      await app.expectColumn("#", [...rows]);
      await $("button=Reset").click();
      await app.expectResultBar("csv_data (6 rows)");
      await app.eventually(async () => (await app.column(0)).length, 6);
    }
  });

  it("W02 previews matching rows while typing, without applying", async () => {
    await app.whereInput().setValue("city = 'Tokyo'");
    await app.expectText("3 rows (preview)");
    expect(await app.previewRowCount()).toBe(3);
    await app.expectResultBar("csv_data (6 rows)");
    await app.whereInput().setValue("city = 'Kyoto'");
    await app.expectText("No rows");
  });

  it("W03 stacks filters on the current result", async () => {
    await app.applyWhere("city = 'Tokyo'");
    await app.expectResultBar("6 rows → filtered (3 rows)");
    await app.applyWhere("amount::INT > 20");
    await app.expectResultBar("6 rows → filtered (2 rows)");
    await app.expectColumn("#", ["3", "5"]);
  });

  it("W04 recalls applied predicates with ↑ and ↓", async () => {
    await app.applyWhere("id = '1'");
    await app.expectResultBar("6 rows → filtered (1 rows)");
    await $("button=Reset").click();
    await app.applyWhere("city = 'Osaka'");
    await app.expectResultBar("6 rows → filtered (2 rows)");
    await app.whereInput().setValue("draft");
    await browser.keys(Key.ArrowUp);
    await expect(app.whereInput()).toHaveValue("city = 'Osaka'");
    await browser.keys(Key.ArrowUp);
    await expect(app.whereInput()).toHaveValue("id = '1'");
    await browser.keys(Key.ArrowDown);
    await browser.keys(Key.ArrowDown);
    await expect(app.whereInput()).toHaveValue("draft");
  });

  it("W05 turns smart quotes into plain ones", async () => {
    await app.applyWhere("city = ‘Tokyo’");
    await expect(app.whereInput()).toHaveValue("city = 'Tokyo'");
    await app.expectResultBar("6 rows → filtered (3 rows)");
  });

  it("W06 explains a failed apply, with copy and dismiss", async () => {
    await app.captureClipboard();
    await app.applyWhere('city = "Sapporo"');
    const message =
      "Invalid query: \"Sapporo\" is being read as a column name, not text — for a text value, use single quotes: 'Sapporo'";
    await app.expectText(message);
    await app.expectResultBar("csv_data (6 rows)");
    // The preview has the same message and button, a moment later or, on a busy
    // machine, already.
    await $$("button=Copy error")[0].click();
    await app.expectText("Copied");
    expect(await app.copied()).toEqual([message]);
    const timesShown = () =>
      browser.execute((m) => document.body.innerText.split(m).length - 1, message);
    await app.eventually(timesShown, 2);
    await $('button[title="Dismiss"]').click();
    await app.eventually(timesShown, 0);
  });

  it("W07 shows a preview error, keeps the last rows, and copies either", async () => {
    await app.captureClipboard();
    await app.whereInput().setValue("city = 'Osaka'");
    await app.expectText("2 rows (preview)");
    await $("button=Copy as TSV").click();
    await app.whereInput().setValue("nope = 1");
    await app.expectText('Referenced column "nope" not found');
    expect(await app.previewRowCount()).toBe(2);
    await $("button=Copy error").click();
    await app.eventually(async () => (await app.copied()).length, 2);
    const [tsv, error] = await app.copied();
    expect(tsv).toBe("id\tname\tcity\tamount\n2\tbravo\tOsaka\t100\n6\tfoxtrot\tOsaka\t3");
    expect(error).toContain('Referenced column "nope" not found');
  });

  it("W09 shows an error in the very first preview", async () => {
    await app.whereInput().setValue("nope = 1");
    await app.expectText('Referenced column "nope" not found');
    expect(await app.pageHas("No rows")).toBe(false);
  });

  it("W10 explains how to compare a column with a number", async () => {
    await app.whereInput().setValue("amount > 90");
    await app.expectText("write ::DOUBLE after its name");
    await app.applyWhere("amount::DOUBLE > 90");
    await app.expectColumn(3, ["100", "1000", "250"]);
  });

  it("W08 closes on Esc and keeps the draft", async () => {
    await app.whereInput().setValue("id = '1'");
    await browser.keys(Key.Escape);
    await expect(app.whereInput()).not.toBeDisplayed();
    await app.toolbar("Search").click();
    await expect(app.whereInput()).toHaveValue("id = '1'");
  });
});
