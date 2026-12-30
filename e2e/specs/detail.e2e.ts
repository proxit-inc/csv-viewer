import { $, browser, expect } from "@wdio/globals";
import { Key } from "webdriverio";
import * as app from "../helpers";

const cell = (row: number, column: number | "#") =>
  $(
    `//*[@row-index="${row}"]//div[contains(@class,"ag-cell") and @col-id="${
      column === "#" ? "__rowNum" : `col_${column}`
    }"]`,
  );
const pane = () => $('aside[aria-label="Row details"]');
const toggle = () => browser.keys([Key.Command, "i"]);
const expectTitle = (text: string) =>
  app.eventually(
    () => browser.execute(() => document.querySelector("aside > div")?.textContent ?? ""),
    text,
  );
const value = (column: string) =>
  browser.execute(
    (name) => document.querySelector(`aside [data-column="${name}"]`)?.textContent ?? "",
    column,
  );
const expectValue = (column: string, text: string) => app.eventually(() => value(column), text);
const copyValue = (column: string) =>
  $(`//aside//span[@title="${column}"]/../button[@title="Copy"]`).click();

describe("row details", () => {
  beforeEach(app.resetApp);
  afterEach(async () => {
    if (await pane().isExisting()) await toggle();
  });

  it("D01 opens, follows the selected row and closes", async () => {
    await expect(app.toolbar("Details")).toBeDisabled();
    await app.openFile(app.fixture("items.csv"));
    await cell(1, 1).click();
    await toggle();
    await expectTitle("Row 2");
    await expectValue("name", "bravo");
    await cell(2, "#").click();
    await expectTitle("Row 3");
    await expectValue("name", "charlie");
    await $('button[title^="Close row details"]').click();
    await expect(pane()).not.toBeExisting();
    await app.toolbar("Details").click();
    await expectTitle("Row 3");
    await toggle();
    await expect(pane()).not.toBeExisting();
    await browser.execute(() =>
      document
        .querySelector('[row-index="0"] .ag-cell[col-id="col_1"]')!
        .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })),
    );
    await $('//button[@role="menuitem"][span="Show row details"]').click();
    await expectTitle("Row 1");
  });

  it("D02 keeps line breaks and tabs, and marks them in the grid", async () => {
    await app.openFile(app.fixture("details.csv"));
    await app.captureClipboard();
    await expect(cell(0, 1)).toHaveText("line 1↵line 2\tafter a tab");
    await cell(0, 1).click();
    await toggle();
    await expectValue("note", "line 1\nline 2\tafter a tab");
    // Two lines on screen, not one.
    const lines = await browser.execute(() => {
      const el = document.querySelector('aside [data-column="note"]')!;
      return Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight));
    });
    expect(lines).toBe(2);
    await copyValue("note");
    await app.eventually(app.copied, ["line 1\nline 2\tafter a tab"]);
    await expectValue(
      "json",
      '{\n  "id": 12345678901234567890,\n  "tags": [\n    "a",\n    "b"\n  ],\n  "none": {}\n}',
    );
    await copyValue("json");
    await app.eventually(
      async () => (await app.copied())[1],
      '{"id":12345678901234567890,"tags":["a","b"],"none":{}}',
    );
  });

  it("D03 shows 10,000 characters to the end", async () => {
    await app.openFile(app.fixture("details.csv"));
    await cell(1, 1).click();
    await toggle();
    await app.eventually(async () => (await value("note")).length, 10_003);
    expect(await value("note")).toMatch(/END$/);
    const fits = await browser.execute(() => {
      const el = document.querySelector('aside [data-column="note"]')!;
      const list = el.closest(".overflow-y-auto")!;
      list.scrollTop = list.scrollHeight;
      const last = list.lastElementChild!.getBoundingClientRect();
      return (
        el.scrollWidth <= el.clientWidth && last.bottom <= list.getBoundingClientRect().bottom + 1
      );
    });
    expect(fits).toBe(true);
    await cell(2, 2).click();
    await expectValue("json", "[draft] not JSON");
  });

  it("D04 shows the original row number, and starts over in another view", async () => {
    await app.openFile(app.testData("utf8_100k.csv"));
    await toggle();
    await app.expectText("Click a row to see its values here.");
    await app.openWhere();
    await app.applyWhere("id::INT > 99990");
    await app.expectResultBar("100,000 rows → filtered (10 rows)");
    await app.expectText("Click a row to see its values here.");
    await cell(1, 0).click();
    await expectTitle("Row 99,992");
    await expectValue("id", "99992");
  });
});
