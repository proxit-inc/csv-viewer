import path from "node:path";
import { $, $$, browser, expect } from "@wdio/globals";
import { Key } from "webdriverio";

const root = path.resolve(import.meta.dirname, "..");
export const testData = (name: string) => path.join(root, "test-data", name);
export const fixture = (name: string) => path.join(import.meta.dirname, "fixtures", name);

/**
 * Back to an empty app: all view state lives on the tabs. Not a page reload,
 * because a script sent while the page navigates never gets a response from
 * the embedded driver.
 */
export async function resetApp() {
  await browser.tauri.restoreAllMocks();
  await closeTabs();
}

/** Closes every tab and dismisses any error, through the UI. */
export async function closeTabs() {
  await browser.waitUntil(
    () =>
      browser.execute(() => {
        const button =
          document.querySelector<HTMLElement>('button[title="Close tab"]') ??
          [...document.querySelectorAll("button")].find((b) => b.textContent === "Dismiss");
        button?.click();
        return !button;
      }),
    { interval: 50, timeoutMsg: "could not close every tab" },
  );
  await expect($("p=No file open")).toBeDisplayed();
}

/** Makes the native file picker return `file` (null = the user cancelled). */
export async function pickInDialog(file: string | null) {
  const dialog = await browser.tauri.mock("plugin:dialog|open");
  await dialog.mockResolvedValue(file);
  return dialog;
}

export const toolbar = (label: "Open" | "Search" | "Sort" | "Filter" | "Details" | "Export") =>
  $(`//button[normalize-space(.)="${label}"]`);

export async function openFile(file: string) {
  await pickInDialog(file);
  await toolbar("Open").click();
  await expect(fileInfo(path.basename(file))).toBeDisplayed();
  await eventually(async () => (await column(0)).length > 0, true);
}

export const fileInfo = (text: string) =>
  $(`//div[contains(@style,"--h-fileinfo")]/span[normalize-space(.)="${text}"]`);

/** Polls `read` until it deep-equals `expected`; reports the last value. */
export async function eventually<T>(read: () => Promise<T>, expected: T, timeout = 10_000) {
  let last: T | undefined;
  try {
    await browser.waitUntil(
      async () => {
        last = await read();
        return JSON.stringify(last) === JSON.stringify(expected);
      },
      { timeout, interval: 100 },
    );
  } catch {
    expect(last).toEqual(expected);
  }
}

/** ResultBar text without the timing, e.g. "6 rows → filtered (3 rows)". */
export const resultBar = () =>
  browser.execute(() => {
    const spans = [...document.querySelectorAll("span")].map((s) => s.textContent ?? "");
    const text = spans.find((t) => /^csv_data \(|^[\d,]+ rows → /.test(t)) ?? "";
    return text.replace(/ · \d+ms/, "");
  });
export const expectResultBar = (text: string, timeout?: number) =>
  eventually(resultBar, text, timeout);

export const headers = () =>
  browser.execute(() =>
    [...document.querySelectorAll<HTMLElement>(".ag-header-cell[col-id^='col_']")]
      .sort((a, b) => Number(a.ariaColIndex) - Number(b.ariaColIndex))
      .map((h) => h.querySelector(".ag-header-cell-text")?.textContent ?? ""),
  );

/** Text of the rendered cells of one column, top to bottom. "#" = row number. */
export const column = (index: number | "#") =>
  browser.execute(
    (id) =>
      [...document.querySelectorAll<HTMLElement>(`.ag-row .ag-cell[col-id="${id}"]`)]
        .map((c) => ({
          row: Number(c.closest("[row-index]")?.getAttribute("row-index")),
          text: c.textContent ?? "",
        }))
        .filter((c) => c.text !== "")
        .sort((a, b) => a.row - b.row)
        .map((c) => c.text),
    index === "#" ? "__rowNum" : `col_${index}`,
  );
export const expectColumn = (index: number | "#", values: string[]) =>
  eventually(() => column(index), values);

/**
 * Clicks a column header and waits for the sorted grid, which replaces the old
 * one. The arrow shows on the old grid already, where a next click can get lost.
 */
export async function sortBy(name: string) {
  await browser.execute(() =>
    document.querySelector(".ag-root-wrapper")!.setAttribute("data-unsorted", ""),
  );
  await headerCell(name).$(".ag-header-cell-text").click();
  await eventually(
    () =>
      browser.execute(
        () => document.querySelector(".ag-root-wrapper:not([data-unsorted])") !== null,
      ),
    true,
  );
}
export const headerCell = (name: string) =>
  $(`//div[contains(@class,"ag-header-cell") and @col-id][.//*[text()="${name}"]]`);

export const tabNames = () =>
  browser.execute(() =>
    [...document.querySelectorAll('button[title="Close tab"]')].map(
      (b) => b.parentElement?.querySelector("span")?.textContent ?? "",
    ),
  );
export const tab = (name: string) =>
  $(`//button[@title="Close tab"]/../span[normalize-space(.)="${name}"]`);
export const statusBar = () =>
  browser.execute(
    () => document.querySelector<HTMLElement>('[style*="--h-statusbar"]')?.innerText ?? "",
  );

export const textInput = () => $('input[placeholder="Search..."]');
export const whereInput = () => $('input[placeholder^="amount"]');
export const sqlEditor = () => $(".cm-content");
export const mode = (label: "Text" | "Where" | "SQL") => $(`button=${label}`);
export const apply = () => browser.keys([Key.Command, Key.Enter]);

export async function openWhere() {
  await toolbar("Filter").click();
  await expect(whereInput()).toBeDisplayed();
}
export async function applyWhere(predicate: string) {
  await whereInput().setValue(predicate);
  await apply();
}
export async function openSql() {
  await browser.keys([Key.Command, Key.Shift, "f"]);
  await expect(sqlEditor()).toBeDisplayed();
}
// setValue, not browser.keys: the embedded driver's key-by-key typing loses
// characters in CodeMirror.
export const typeSql = (sql: string) => sqlEditor().setValue(sql);
export async function applySql(sql: string) {
  await typeSql(sql);
  await apply();
}

/**
 * What ⌘V does to the focused input, without the user's clipboard: the page
 * gets the event, and the text goes in unless the page took care of it.
 */
export const paste = (text: string) =>
  browser.execute((t) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", t);
    const event = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
    if (document.activeElement!.dispatchEvent(event)) {
      document.execCommand("insertText", false, t);
    }
  }, text);

/** Captures clipboard writes so a run never clobbers the user's clipboard. */
export const captureClipboard = () =>
  browser.execute(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    navigator.clipboard.writeText = async (text) => void w.__copied.push(text);
    navigator.clipboard.write = async ([item]) => {
      w.__copied.push(await (await item.getType("text/plain")).text());
    };
  });
export const copied = () =>
  browser.execute(() => (window as unknown as { __copied: string[] }).__copied);

export const previewRowCount = async () => (await $$("tbody tr").getElements()).length;
export const pageHas = (text: string) =>
  browser.execute((t) => document.body.innerText.includes(t), text);
export const expectText = (text: string, timeout?: number) =>
  eventually(() => pageHas(text), true, timeout);

/** Picks an option of a dialog's <select>, by its label. */
export const choose = (label: string, value: string) =>
  browser.execute(
    (l, v) => {
      const el = document.querySelector<HTMLSelectElement>(`dialog select[aria-label="${l}"]`)!;
      el.value = v;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    },
    label,
    value,
  );

/** Picks a <select> option; the embedded driver's option click has no effect. */
export const select = (value: string) =>
  browser.execute((v) => {
    const el = document.querySelector("select")!;
    el.value = v;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
