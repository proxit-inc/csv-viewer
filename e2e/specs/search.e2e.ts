import { $, $$, browser, expect } from "@wdio/globals";
import { Key } from "webdriverio";
import * as app from "../helpers";

const background = (row: number, col: number) =>
  browser.execute(
    (r, c) => {
      const cell = document.querySelector(`[row-index="${r}"] .ag-cell[col-id="col_${c}"]`);
      return cell ? getComputedStyle(cell).backgroundColor : "";
    },
    row,
    col,
  );
const CURRENT = "rgb(253, 230, 138)";
const HIT = "rgb(254, 249, 195)";

describe("text search", () => {
  beforeEach(async () => {
    await app.resetApp();
    await app.openFile(app.fixture("items.csv"));
  });

  it("S01 opens by toolbar and ⌘F, closes by Esc and ×", async () => {
    await app.toolbar("Search").click();
    await expect(app.textInput()).toBeFocused();
    await browser.keys(Key.Escape);
    await expect(app.textInput()).not.toBeDisplayed();
    await browser.keys([Key.Command, "f"]);
    await expect(app.textInput()).toBeDisplayed();
    await $('button[title="Close (Esc)"]').click();
    await expect(app.textInput()).not.toBeDisplayed();
  });

  it("S02 counts and highlights hits, and steps through them", async () => {
    await app.toolbar("Search").click();
    await app.textInput().setValue("Tokyo");
    await app.expectText("1 / 3");
    await app.eventually(() => background(0, 2), CURRENT);
    expect(await background(2, 2)).toBe(HIT);

    await browser.keys(Key.Enter);
    await app.expectText("2 / 3");
    await app.eventually(() => background(2, 2), CURRENT);
    expect(await background(0, 2)).toBe(HIT);
    await browser.keys([Key.Shift, Key.Enter]);
    await app.expectText("1 / 3");
    await $('button[title="Previous (Shift+Enter)"]').click();
    await app.expectText("3 / 3");
    await $('button[title="Next (Enter)"]').click();
    await app.expectText("1 / 3");
  });

  it("S03 reports no results, and clears with the input", async () => {
    await app.toolbar("Search").click();
    await app.textInput().setValue("no-such-text");
    await app.expectText("0 results");
    await expect($('button[title="Next (Enter)"]')).toBeDisabled();
    await browser.keys([Key.Command, "a"]);
    await browser.keys(Key.Backspace);
    await app.eventually(() => app.pageHas("0 results"), false);
  });

  it("S04 caps hits at 10,000 and scrolls to an off-screen hit", async () => {
    await app.openFile(app.testData("utf8_100k.csv"));
    await app.toolbar("Search").click();
    await app.textInput().setValue("2024");
    await app.expectText("1 / 10000+");
    await $('button[title="Previous (Shift+Enter)"]').click();
    await app.expectText("10000 / 10000+");
    await app.eventually(async () => Number((await app.column(0))[0]) > 9_000, true);
  });

  it("S08 takes pasted text in all modes, with Japanese and line breaks", async () => {
    await app.openFile(app.fixture("values.csv"));
    await app.toolbar("Search").click();
    await app.paste("札幌 ガ\n支店");
    await expect(app.textInput()).toHaveValue("札幌 ガ 支店");

    await app.openWhere();
    await app.whereInput().click();
    await app.paste("'東京'\nIN\n('大阪', '東京')");
    await expect(app.whereInput()).toHaveValue("'東京' IN ('大阪', '東京')");
    await app.expectText("(preview)");

    await app.openSql();
    await app.sqlEditor().click();
    await app.paste("SELECT '東京' AS 都市\nFROM csv_data\nLIMIT 2");
    await app.expectText("2 rows (preview)");
    expect(await $$(".cm-line").map((line) => line.getText())).toEqual([
      "SELECT '東京' AS 都市",
      "FROM csv_data",
      "LIMIT 2",
    ]);
  });

  it("S05 searches only the filtered rows", async () => {
    await app.openWhere();
    await app.applyWhere("city = 'Osaka'");
    await app.expectResultBar("6 rows → filtered (2 rows)");
    await app.mode("Text").click();
    await app.textInput().setValue("o");
    await app.expectText("1 / 2"); // bravo, foxtrot (x2 in one cell); "Osaka" has no lowercase o
    await app.textInput().setValue("Tokyo");
    await app.expectText("0 results");
  });
});
