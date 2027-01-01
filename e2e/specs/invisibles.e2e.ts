import { $, browser, expect } from "@wdio/globals";
import { Key } from "webdriverio";
import * as app from "../helpers";

/** Changes it as the menu does. */
const show = (isShown: boolean) =>
  browser.tauri.execute(({ core }, s) => core.invoke("set_show_invisibles", { show: s }), isShown);

const texts = () =>
  browser.execute(() =>
    [1, 2, 3, 4, 5].map(
      (row) => document.querySelector(`[row-index="${row}"] .ag-cell[col-id="col_1"]`)?.textContent,
    ),
  );

const PLAIN = [" in front, and behind  ", "山田　太郎", "a\tb", "zero\u200bwidth", "👨‍👩‍👧"];
const MARKED = ["·in front, and behind··", "山田□太郎", "a→b", "zeroU+200Bwidth", "👨‍👩‍👧"];

describe("invisible characters", () => {
  before(app.resetApp);
  after(() => show(false));

  it("I01 marks them in the grid when switched on, and copies the values as they are", async () => {
    await app.openFile(app.fixture("invisibles.csv"));
    await app.eventually(texts, PLAIN);

    await show(true);
    await app.eventually(texts, MARKED);
    await expect($('span[title="U+3000"]')).toHaveText("□");

    await app.captureClipboard();
    await $('[row-index="2"] .ag-cell[col-id="col_1"]').click();
    await browser.keys([Key.Command, "c"]);
    await app.eventually(app.copied, ["山田　太郎"]);

    // Also in another view.
    await app.openWhere();
    await app.applyWhere("id > '1'");
    await app.expectResultBar("6 rows → filtered (5 rows)");
    await app.eventually(async () => (await texts())[0], MARKED[1]);

    await show(false);
    await app.eventually(async () => (await texts())[0], PLAIN[1]);
  });
});
