import { $, $$, browser, expect } from "@wdio/globals";
import { Key } from "webdriverio";
import * as app from "../helpers";

const mouse = (type: string, selector: string) =>
  browser.execute(
    (t, s) =>
      document
        .querySelector(s)!
        .dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true })),
    type,
    selector,
  );
const cell = (row: number, column: number) =>
  `[row-index="${row}"] .ag-cell[col-id="col_${column}"]`;

async function openStats(column: number) {
  await mouse("contextmenu", `.ag-header-cell[col-id="col_${column}"]`);
  await $('//button[@role="menuitem"][.="Column statistics…"]').click();
}
const stats = () =>
  browser.execute(() =>
    [...document.querySelectorAll("dialog dl > div, dialog li")].map((line) =>
      [...line.children].map((c) => c.textContent).join(": "),
    ),
  );
const close = async () => {
  await $("button=Close").click();
  await app.eventually(async () => (await $$("dialog").getElements()).length, 0);
};

describe("statistics", () => {
  beforeEach(app.resetApp);

  it("K01 shows what is in a column, of the rows on screen", async () => {
    await app.openFile(app.fixture("items.csv"));
    await openStats(3);
    await app.eventually(
      async () => (await stats()).slice(0, 7),
      [
        "Rows: 6",
        "Empty: 0",
        "Different values: 6",
        "Smallest: 3",
        "Largest: 1000",
        "Sum: 1,387",
        "Average: 231.1666666667",
      ],
    );
    await close();
    await app.openWhere();
    await app.applyWhere("city <> 'Osaka'");
    await app.expectResultBar("6 rows → filtered (4 rows)");
    await openStats(2);
    await app.eventually(stats, [
      "Rows: 4",
      "Empty: 0",
      "Different values: 2",
      "Smallest: Nagoya",
      "Largest: Tokyo",
      "Tokyo: 3 (75.0%)",
      "Nagoya: 1 (25.0%)",
    ]);
    await close();
  });

  it("K02 has the statistics of 100,000 rows within a second", async () => {
    await app.openFile(app.testData("utf8_100k.csv"));
    const started = Date.now();
    await openStats(0);
    await app.eventually(async () => (await stats())[2], "Different values: 100,000");
    const elapsed = Date.now() - started;
    console.log(`statistics of 100,000 rows in ${elapsed} ms`);
    expect(elapsed).toBeLessThan(1_000);
    await close();
  });

  it("K03 counts and adds up the selected cells", async () => {
    await app.openFile(app.fixture("items.csv"));
    await mouse("mousedown", cell(0, 3));
    await mouse("mousemove", cell(2, 3));
    await mouse("mouseup", cell(2, 3));
    const shows = (text: string) =>
      app.eventually(async () => (await app.statusBar()).replace(/\s+/g, " ").includes(text), true);
    await shows("3 cells selected Count: 3 Sum: 134 Average: 44.6666666667");
    // A whole column, with the other rows gone.
    await app.openWhere();
    await app.applyWhere("city = 'Tokyo'");
    await app.expectResultBar("6 rows → filtered (3 rows)");
    await app.eventually(async () => (await app.statusBar()).includes("selected"), false);
    await mouse("contextmenu", '.ag-header-cell[col-id="col_1"]');
    await browser.keys(Key.Escape);
    await shows("3 cells selected Count: 3");
    expect(await app.statusBar()).not.toContain("Sum");
  });

  it("K04 takes a column of numbers with nan and inf for numbers", async () => {
    await app.openFile(app.fixture("gaps.csv"));
    await app.sortBy("score");
    await app.expectColumn(1, ["9", "25", "100", "inf", "nan"]);
    await openStats(1);
    await app.eventually(
      async () => (await stats()).slice(0, 7),
      [
        "Rows: 5",
        "Empty: 0",
        "Different values: 5",
        "Smallest: 9",
        "Largest: 100",
        "Sum: 134",
        "Average: 44.6666666667",
      ],
    );
    await close();
  });
});
