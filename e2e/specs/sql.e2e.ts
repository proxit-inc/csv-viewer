import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { $, browser, expect } from "@wdio/globals";
import { Key } from "webdriverio";
import * as app from "../helpers";

const ITEMS = app.fixture("items.csv");
const hash = () => createHash("sha256").update(readFileSync(ITEMS)).digest("hex");

describe("sql query", () => {
  beforeEach(async () => {
    await app.resetApp();
    await app.openFile(ITEMS);
    await app.openSql();
  });

  it("Q01 aggregates into new columns and resets", async () => {
    await app.applySql("SELECT city, count(*) AS n FROM csv_data GROUP BY city ORDER BY n DESC");
    await app.expectResultBar("6 rows → sql (3 rows)");
    await app.eventually(app.headers, ["city", "n"]);
    await app.expectColumn(0, ["Tokyo", "Osaka", "Nagoya"]);
    await app.expectColumn(1, ["3", "2", "1"]);
    await app.expectColumn("#", ["1", "2", "3"]);
    await $("button=Reset").click();
    await app.expectResultBar("csv_data (6 rows)");
    await app.eventually(app.headers, ["id", "name", "city", "amount"]);
  });

  it("Q02 previews while typing and closes on Esc", async () => {
    await app.typeSql("SELECT name FROM csv_data LIMIT 2");
    await app.expectText("2 rows (preview)");
    await app.expectResultBar("csv_data (6 rows)");
    await browser.keys(Key.Escape); // may only close the completion popup
    if (await app.sqlEditor().isExisting()) await browser.keys(Key.Escape);
    await expect(app.sqlEditor()).not.toBeDisplayed();
  });

  it("Q03 queries the filtered result as csv_result", async () => {
    await app.mode("Where").click();
    await app.applyWhere("city = 'Tokyo'");
    await app.expectResultBar("6 rows → filtered (3 rows)");
    await app.mode("SQL").click();
    await app.applySql("SELECT max(amount::INT) AS top FROM csv_result");
    await app.expectResultBar("6 rows → sql (1 rows)");
    await app.expectColumn(0, ["250"]);
  });

  const completeAtEnd = async (sql: string) => {
    await app.typeSql(sql);
    await browser.keys([Key.Ctrl, " "]);
  };
  const completions = () =>
    browser.execute(() =>
      [...document.querySelectorAll(".cm-tooltip-autocomplete li")].map((li) => li.textContent),
    );

  it("Q04 completes column names after the table name with Ctrl+Space", async () => {
    await completeAtEnd("SELECT csv_data.am");
    await app.eventually(async () => (await completions())[0], "amount");
    await browser.pause(200); // CodeMirror ignores Enter for 75 ms after opening
    await browser.keys(Key.Enter);
    await app.eventually(() => app.sqlEditor().getText(), "SELECT csv_data.amount");
  });

  it("Q10 completes unqualified column names", async () => {
    await completeAtEnd("SELECT * FROM csv_data WHERE am");
    await app.eventually(async () => (await completions()).includes("amount"), true, 3_000);
  });

  it("Q12 styles the editor and the completion popup under the app's CSP", async () => {
    await completeAtEnd("SELECT csv_data.am");
    await app.eventually(async () => (await completions())[0], "amount");
    const styles = await browser.execute(() => {
      const style = (selector: string) => getComputedStyle(document.querySelector(selector)!);
      return {
        font: style(".cm-content").fontFamily.includes("mono"),
        padding: style(".cm-content").padding,
        popup: style(".cm-tooltip-autocomplete").position,
      };
    });
    expect(styles).toEqual({ font: true, padding: "6px 8px", popup: "fixed" });
  });

  it("Q05 rejects writes and other files, and leaves the CSV untouched", async () => {
    const before = hash();
    for (const sql of [
      "DELETE FROM csv_data",
      "UPDATE csv_data SET city = 'x'",
      "INSERT INTO csv_data SELECT * FROM csv_data",
      "CREATE TABLE t AS SELECT 1",
      "SELECT 1; DROP TABLE csv_data",
      "SELECT * FROM read_csv('/etc/hosts')",
      `COPY csv_data TO '${ITEMS}'`,
    ]) {
      await app.applySql(sql);
      const error = $('button[title="Dismiss"]');
      await expect(error).toBeDisplayed();
      await app.expectResultBar("csv_data (6 rows)");
      await error.click();
    }
    await app.applySql("SELECT * FROM csv_data");
    await app.expectResultBar("6 rows → sql (6 rows)");
    expect(hash()).toBe(before);
  });

  it("Q06 truncates results above 1,000,000 rows", async () => {
    await app.applySql("SELECT * FROM range(1000001)");
    await app.expectResultBar(
      "6 rows → sql (1,000,000 rows) · truncated at 1,000,000 rows",
      20_000,
    );
  });

  it("Q07 shows progress and times out after 10 s", async () => {
    await app.applySql("SELECT count(*) FROM range(1000000) a, range(1000000) b");
    await app.expectText("Applying…");
    await app.expectText("Query timed out after 10000 ms", 15_000);
  });

  it("Q09 shows a busy preview while a query is applying", async () => {
    await app.applySql("SELECT count(*) FROM range(1000000) a, range(1000000) b");
    await app.expectText("Applying…");
    await app.typeSql("SELECT 1");
    await app.expectText("Busy…", 5_000);
  });

  it("Q11 shows only the file's columns for SELECT * FROM csv_result", async () => {
    await app.mode("Where").click();
    await app.applyWhere("city = 'Tokyo'");
    await app.expectResultBar("6 rows → filtered (3 rows)");
    await app.mode("SQL").click();
    await app.applySql("SELECT * FROM csv_result");
    await app.expectResultBar("6 rows → sql (3 rows)");
    await app.eventually(app.headers, ["id", "name", "city", "amount"]);
    await app.expectColumn("#", ["1", "3", "5"]);
  });

  it("Q08 keeps separate drafts per mode", async () => {
    await app.typeSql("SELECT 1");
    await app.mode("Where").click();
    await app.whereInput().setValue("id = '1'");
    await app.mode("SQL").click();
    await expect(app.sqlEditor()).toHaveText("SELECT 1");
    await app.mode("Where").click();
    await expect(app.whereInput()).toHaveValue("id = '1'");
  });
});
