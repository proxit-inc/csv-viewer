import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { $, browser } from "@wdio/globals";
import * as app from "../helpers";
import { setLanguage } from "../language";
import { dir, writeOrders } from "./data";

const OUT = path.resolve(import.meta.dirname, "../../site/assets");

/** Saves the window as it is, with the texts in `language`. */
async function picture(name: string, language: "en" | "ja") {
  await setLanguage(language);
  // No focus ring, cursor or list of completions.
  await browser.execute(() => (document.activeElement as HTMLElement | null)?.blur());
  await browser.pause(400);
  const raw = path.join(dir, `${name}.png`);
  await browser.saveScreenshot(raw);
  await setLanguage("en");
  const palette = "split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=none";
  execFileSync(
    "ffmpeg",
    ["-y", "-v", "error", "-i", raw, "-vf", palette, path.join(OUT, `${name}-${language}.png`)],
    { stdio: "inherit" },
  );
}

const rightClick = (selector: string) =>
  browser.execute((s) => {
    const el = document.querySelector(s)!;
    const { x, y, width, height } = el.getBoundingClientRect();
    el.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: x + width / 2,
        clientY: y + height / 2,
      }),
    );
  }, selector);

describe("pictures of the site", () => {
  const files = { en: "", ja: "" };

  before(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    // Sharp pictures need a Retina display, which is taken to be the main one.
    await browser.setWindowRect(80, 80, 900, 560);
    await browser.waitUntil(() => browser.execute(() => devicePixelRatio === 2), {
      timeoutMsg: "the window is not on a Retina display",
    });
    files.en = writeOrders(
      "orders.csv",
      100_000,
      "code,product,city,amount,date",
      ["Tokyo", "Osaka", "Nagoya", "Fukuoka", "Sapporo"],
      ["Notebook", "Desk lamp", "Pen set", "Backpack", "Mug"],
    );
    const utf8 = writeOrders(
      "utf8.csv",
      100_000,
      "商品コード,商品名,都市,金額,日付",
      ["東京", "大阪", "名古屋", "福岡", "札幌"],
      ["ノート", "デスクライト", "ペンセット", "リュック", "マグカップ"],
    );
    files.ja = path.join(dir, "受注一覧.csv");
    const sjis = execFileSync("iconv", ["-f", "UTF-8", "-t", "SHIFT_JIS", utf8], {
      maxBuffer: 1 << 26,
    });
    fs.writeFileSync(files.ja, sjis);
  });
  beforeEach(app.resetApp);
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  for (const language of ["en", "ja"] as const) {
    it(`open (${language})`, async () => {
      await app.openFile(files[language]);
      await app.expectText("Excel");
      await picture("open", language);
    });

    it(`values (${language})`, async () => {
      await app.openFile(files[language]);
      await rightClick('.ag-header-cell[col-id="col_2"]');
      const item = $('//button[@role="menuitem"][.="Filter by value…"]');
      await item.waitForExist();
      await item.click();
      await app.eventually(
        () => browser.execute(() => document.querySelectorAll('[role="menuitem"]').length >= 5),
        true,
      );
      await picture("values", language);
    });

    it(`sql (${language})`, async () => {
      await app.openFile(files[language]);
      const [city, amount, total] =
        language === "en" ? ["city", "amount", "total"] : ["都市", "金額", "合計"];
      await browser.setWindowSize(900, 650);
      await app.openSql();
      await app.applySql(
        `SELECT ${city}, sum(${amount}::INT) AS ${total} FROM csv_data GROUP BY ${city} ORDER BY ${total} DESC`,
      );
      await app.expectText("sql (5 rows)");
      await picture("sql", language);
      await browser.setWindowSize(900, 560);
    });
  }
});
