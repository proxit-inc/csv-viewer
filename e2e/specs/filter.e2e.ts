import { $, $$, browser, expect } from "@wdio/globals";
import { Key } from "webdriverio";
import * as app from "../helpers";

// Dispatched in the page: the embedded driver has no right-click.
const rightClick = (selector: string) =>
  browser.execute(
    (s) =>
      document
        .querySelector(s)!
        .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })),
    selector,
  );
const onCell = (row: number, column: number) =>
  rightClick(`[row-index="${row}"] .ag-cell[col-id="col_${column}"]`);
/** By script, because XPath can't express a label with both kinds of quotes. */
async function choose(label: string) {
  await app.eventually(
    () =>
      browser.execute((text) => {
        const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
          (i) => i.querySelector("span")?.textContent === text,
        );
        item?.click();
        return item !== undefined;
      }, label),
    true,
  );
}
const values = () =>
  browser.execute(() =>
    [...document.querySelectorAll('[role="menuitem"]')].map((item) =>
      [...item.querySelectorAll("span")].map((s) => s.textContent).join(": "),
    ),
  );
async function listValues(column: number) {
  await rightClick(`.ag-header-cell[col-id="col_${column}"]`);
  await choose("Filter by value…");
}

describe("filter without SQL", () => {
  beforeEach(app.resetApp);

  it("V01 filters by a cell, excludes another, and resets", async () => {
    await app.openFile(app.fixture("items.csv"));
    await onCell(0, 2);
    await choose('Filter by "Tokyo"');
    await app.expectResultBar("6 rows → filtered (3 rows)");
    await expect(app.whereInput()).toHaveValue(`"city" = 'Tokyo'`);
    await app.expectColumn("#", ["1", "3", "5"]);
    await onCell(1, 1);
    await choose('Exclude "charlie"');
    await app.expectResultBar("6 rows → filtered (2 rows)");
    await app.expectColumn("#", ["1", "5"]);

    await app.whereInput().click();
    await browser.keys(Key.ArrowUp);
    await browser.keys(Key.ArrowUp);
    await expect(app.whereInput()).toHaveValue(`"city" = 'Tokyo'`);
    await $("button=Reset").click();
    await app.expectResultBar("csv_data (6 rows)");
  });

  it("V02 handles empty cells, quotes, % and line breaks", async () => {
    await app.openFile(app.fixture("values.csv"));
    for (const [row, label, rows] of [
      [0, `Filter by "it's 100%"`, ["1", "5"]],
      [0, `Exclude "it's 100%"`, ["2", "3", "4"]],
      [1, "Filter by empty", ["2"]],
      [1, "Exclude empty", ["1", "3", "4", "5"]],
    ] as const) {
      await onCell(row, 1);
      await choose(label);
      await app.expectColumn("#", [...rows]);
      await $("button=Reset").click();
      await app.expectResultBar("csv_data (5 rows)");
      await app.expectColumn("#", ["1", "2", "3", "4", "5"]);
    }
    await onCell(2, 1);
    await choose('Filter by "line 1\nline 2"');
    await app.expectColumn("#", ["3"]);
    await expect(app.whereInput()).toHaveValue(`"note" = E'line 1\\nline 2'`);
  });

  it("V03 lists the values of what is on screen, and filters by one", async () => {
    await app.openFile(app.fixture("items.csv"));
    await listValues(2);
    await app.eventually(values, ["Tokyo: 3", "Osaka: 2", "Nagoya: 1"]);
    await choose("Osaka");
    await app.expectColumn("#", ["2", "6"]);
    await listValues(1);
    await app.eventually(values, ["bravo: 1", "foxtrot: 1"]);
    await browser.keys(Key.Escape);
    await app.eventually(async () => (await $$('[role="menu"]').getElements()).length, 0);
  });

  it("V04 keeps the sort, and works on a query's number column", async () => {
    await app.openFile(app.fixture("items.csv"));
    await app.sortBy("amount");
    await app.expectColumn(3, ["3", "9", "25", "100", "250", "1000"]);
    await onCell(1, 2);
    await choose('Filter by "Tokyo"');
    await app.expectColumn(3, ["9", "25", "250"]);
    await app.openSql();
    await app.applySql(
      "SELECT city, nullif(count(*), 1) AS n FROM csv_data GROUP BY city ORDER BY city",
    );
    await app.expectResultBar("6 rows → sql (3 rows)");
    await listValues(1);
    await app.eventually(values, ["(empty): 1", "2: 1", "3: 1"]);
    await choose("(empty)");
    await app.expectColumn(0, ["Nagoya"]);
  });

  it("V05 lists the top values of 100,000 different ones", async () => {
    await app.openFile(app.testData("utf8_100k.csv"));
    const started = Date.now();
    await listValues(0);
    await app.expectText("Top 200 of 100,000 values");
    console.log(`100,000 different values listed in ${Date.now() - started} ms`);
    expect((await values()).length).toBe(200);
  });
});
