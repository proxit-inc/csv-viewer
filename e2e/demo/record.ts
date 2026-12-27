import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { $, browser } from "@wdio/globals";
import { Key } from "webdriverio";
import * as app from "../helpers";
import { moveTo, save, shot, showClipboard, showKeys, start } from "./recorder";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "csv-viewer-demo-data-"));

/** Made-up orders; the same on every run, so the GIFs only change with the app. */
function writeOrders(
  name: string,
  rows: number,
  header: string,
  cities: string[],
  products: string[],
) {
  let seed = 7;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const lines = [header];
  for (let i = 1; i <= rows; i++) {
    const code = String(i * 7).padStart(6, "0");
    const amount = 100 + next(9900);
    const date = `2026-${String(1 + next(12)).padStart(2, "0")}-${String(1 + next(28)).padStart(2, "0")}`;
    lines.push(
      [code, products[next(products.length)], cities[next(cities.length)], amount, date].join(","),
    );
  }
  const file = path.join(dir, name);
  fs.writeFileSync(file, lines.join("\n") + "\n");
  return file;
}

const cellAt = (row: number, column: number) =>
  `[row-index="${row}"] .ag-cell[col-id="col_${column}"]`;

async function center(selector: string | ReturnType<typeof $>) {
  const el = typeof selector === "string" ? $(selector) : selector;
  const { x, y } = await el.getLocation();
  const { width, height } = await el.getSize();
  return [x + width / 2, y + height / 2] as const;
}
async function click(target: ReturnType<typeof $>) {
  await moveTo(...(await center(target)));
  await shot(150);
  await target.click();
}
/** Types into whatever has the focus, one character a frame. */
async function type(text: string) {
  for (const char of text) {
    await browser.execute((c) => document.execCommand("insertText", false, c), char);
    await shot(55);
  }
}
async function press(label: string, keys: string[]) {
  await showKeys(label);
  await shot(350);
  await browser.keys(keys);
}
const mouse = (kind: string, x: number, y: number) =>
  browser.execute(
    (t, left, top) =>
      document
        .elementFromPoint(left, top)
        ?.dispatchEvent(
          new MouseEvent(t, { bubbles: true, cancelable: true, clientX: left, clientY: top }),
        ),
    kind,
    x,
    y,
  );

describe("README GIFs", () => {
  let orders = "";
  let japanese = "";

  before(async () => {
    await browser.setWindowSize(900, 600);
    orders = writeOrders(
      "orders.csv",
      100_000,
      "code,product,city,amount,date",
      ["Tokyo", "Osaka", "Nagoya", "Fukuoka", "Sapporo"],
      ["Notebook", "Desk lamp", "Pen set", "Backpack", "Mug"],
    );
    const utf8 = writeOrders(
      "utf8.csv",
      10_000,
      "商品コード,商品名,都市,金額,日付",
      ["東京", "大阪", "名古屋", "福岡", "札幌"],
      ["ノート", "デスクライト", "ペンセット", "リュック", "マグカップ"],
    );
    japanese = path.join(dir, "受注一覧.csv");
    fs.writeFileSync(japanese, execFileSync("iconv", ["-f", "UTF-8", "-t", "SHIFT_JIS", utf8]));
  });
  beforeEach(async () => {
    await app.resetApp();
    await app.captureClipboard();
  });
  after(() => fs.rmSync(dir, { recursive: true }));

  it("open", async () => {
    await start();
    await shot(700);
    await app.pickInDialog(japanese);
    await click($("button*=Open file"));
    await $(cellAt(0, 0)).waitForExist();
    await moveTo(...(await center(cellAt(2, 0))));
    await shot(2500);
    await save("open");
  });

  it("search", async () => {
    await app.openFile(orders);
    await start();
    await shot(700);
    await press("⌘F", [Key.Command, "f"]);
    await app.textInput().waitForDisplayed();
    await shot(500);
    await showKeys("");
    await type("Sapporo");
    await app.expectText("1 / 10000+");
    await shot(1000);
    for (let i = 2; i <= 4; i++) {
      await press("Enter", [Key.Enter]);
      await app.expectText(`${i} / 10000+`);
      await shot(500);
    }
    await shot(1200);
    await save("search");
  });

  it("filter", async () => {
    await app.openFile(orders);
    await start();
    await shot(700);
    await click(app.toolbar("Filter"));
    await app.whereInput().waitForDisplayed();
    await app.whereInput().click();
    await shot(300);
    await type("city = 'Tokyo' AND amount::INT > 9000");
    await app.expectText("(preview)");
    await shot(1300);
    await press("⌘Enter", [Key.Command, Key.Enter]);
    await app.expectText("filtered (");
    await $(cellAt(0, 0)).waitForExist();
    await shot(700);
    await showKeys("");
    await shot(1800);
    await save("filter");
  });

  it("sql", async () => {
    await app.openFile(orders);
    await start();
    await shot(700);
    await press("⌘⇧F", [Key.Command, Key.Shift, "f"]);
    await app.sqlEditor().waitForDisplayed();
    await shot(500);
    await showKeys("");
    await app.sqlEditor().click();
    await type(
      "SELECT city, sum(amount::INT) AS total FROM csv_data GROUP BY city ORDER BY total DESC ",
    );
    await app.expectText("(preview)");
    await shot(1300);
    await press("⌘Enter", [Key.Command, Key.Enter]);
    await app.expectText("sql (5 rows)");
    await $(cellAt(0, 0)).waitForExist();
    await shot(700);
    await showKeys("");
    await shot(1800);
    await save("sql");
  });

  it("copy", async () => {
    await app.openFile(orders);
    await start();
    await shot(500);
    const from = await center(cellAt(1, 0));
    const to = await center(cellAt(5, 2));
    await moveTo(...from);
    await mouse("mousedown", ...from);
    await moveTo(...to, 12, (x, y) => mouse("mousemove", x, y));
    await mouse("mouseup", ...to);
    await shot(500);
    await mouse("contextmenu", ...to);
    await $('[role="menu"]').waitForExist();
    await shot(500);
    const item = $('//button[@role="menuitem"][.="Copy as Markdown table"]');
    await moveTo(...(await center(item)));
    await browser.execute(() =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].at(-1)!.focus(),
    );
    await shot(700);
    await item.click();
    await app.eventually(async () => (await app.copied()).length, 1);
    await shot(400);
    await showClipboard((await app.copied())[0]);
    await shot(2500);
    await save("copy");
  });
});
