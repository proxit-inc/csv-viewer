import { $, browser, expect } from "@wdio/globals";
import { Key } from "webdriverio";
import * as app from "../helpers";

/** Changes it as the menu does, and waits for the page. */
async function setAppearance(appearance: "light" | "dark") {
  await browser.tauri.execute(
    ({ core }, a) => core.invoke("set_appearance", { appearance: a }),
    appearance,
  );
  await app.eventually(
    () => browser.execute(() => matchMedia("(prefers-color-scheme: dark)").matches),
    appearance === "dark",
  );
}

/** The texts on screen that are hard to read, with their contrast (WCAG: 4.5). */
const faintTexts = () =>
  browser.execute(() => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    canvas.canvas.width = canvas.canvas.height = 1;
    const over = (layers: string[]) => {
      layers.forEach((color) => {
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
      });
      return [...canvas.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    };
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb
        .map((v) => v / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const faint: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const element = walker.currentNode.parentElement!;
      const text = walker.currentNode.textContent!.trim();
      if (
        !/[\p{L}\p{N}]/u.test(text) ||
        element.closest("script, style, :disabled") ||
        !element.checkVisibility()
      )
        continue;
      const layers: string[] = [];
      for (let e: Element | null = element; e; e = e.parentElement)
        layers.unshift(getComputedStyle(e).backgroundColor);
      const background = luminance(over(layers));
      const foreground = luminance(over([...layers, getComputedStyle(element).color]));
      const contrast =
        (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05);
      if (contrast < 4.5) faint.push(`${text.slice(0, 30)}: ${contrast.toFixed(2)}`);
    }
    return [...new Set(faint)];
  });

const background = (row: number, column: number) =>
  browser.execute(
    (r, c) =>
      getComputedStyle(document.querySelector(`[row-index="${r}"] .ag-cell[col-id="col_${c}"]`)!)
        .backgroundColor,
    row,
    column,
  );

describe("appearance", () => {
  beforeEach(app.resetApp);
  afterEach(async () => {
    await setAppearance("light");
    await browser.keys([Key.Command, "0"]);
  });

  it("Y01 is readable in the dark: table, search, SQL editor, messages", async () => {
    await setAppearance("dark");
    await app.eventually(faintTexts, []);
    await app.openFile(app.fixture("items.csv"));
    await app.toolbar("Search").click();
    await app.textInput().setValue("Tokyo");
    await app.expectText("1 / 3");
    const [current, hit, other] = [
      await background(0, 2),
      await background(2, 2),
      await background(1, 2),
    ];
    expect(new Set([current, hit, other]).size).toBe(3);
    await app.eventually(faintTexts, []);

    await app.mode("Where").click();
    await app.applyWhere("nope = 1");
    await app.expectText('Referenced column "nope" not found');
    await app.eventually(faintTexts, []);
    await app.openSql();
    await app.typeSql("SELECT city, 1 AS n FROM csv_data /* two */ WHERE city = 'Osaka'");
    await app.expectText("2 rows (preview)");
    await app.eventually(faintTexts, []);

    await app.pickInDialog(app.fixture("no-such-file.csv"));
    await app.toolbar("Open").click();
    await expect($("button=Dismiss")).toBeDisplayed();
    await app.toolbar("Export").click();
    await expect($("dialog")).toBeDisplayed();
    await app.eventually(faintTexts, []);
    await $("//dialog//button[.='Cancel']").click();
    await $("button=Dismiss").click();
  });

  it("Y02 changes the text size with ⌘+, ⌘− and ⌘0", async () => {
    await app.openFile(app.testData("utf8_100k.csv"));
    const width = () => browser.execute(() => window.innerWidth);
    const normal = await width();
    await browser.keys([Key.Command, "="]);
    await app.eventually(async () => Math.round((normal / (await width())) * 100), 110);
    await browser.keys([Key.Command, "-"]);
    await app.eventually(width, normal);
    for (let i = 0; i < 4; i++) await browser.keys([Key.Command, "+"]);
    await app.eventually(async () => Math.round((normal / (await width())) * 100), 175);
    // Scrolling and clicking still meet the right cells.
    await browser.keys([Key.Command, Key.ArrowDown]);
    await app.eventually(async () => (await app.column("#")).at(-1), "100000");
    await app.captureClipboard();
    await browser.execute(() => {
      const cell = [...document.querySelectorAll('.ag-cell[col-id="col_0"]')].find(
        (c) => c.textContent === "99999",
      )!;
      const { left, top, width: w, height } = cell.getBoundingClientRect();
      const at = { clientX: left + w / 2, clientY: top + height / 2, bubbles: true };
      const target = document.elementFromPoint(at.clientX, at.clientY)!;
      target.dispatchEvent(new MouseEvent("mousedown", at));
      target.dispatchEvent(new MouseEvent("mouseup", at));
    });
    await browser.keys([Key.Command, "c"]);
    await app.eventually(app.copied, ["99999"]);
    await browser.keys([Key.Command, "0"]);
    await app.eventually(width, normal);
  });
});
