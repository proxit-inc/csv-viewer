import { $, browser, expect } from "@wdio/globals";
import { Key } from "webdriverio";
import * as app from "../helpers";

const [A, B, C] = ["items.csv", "semicolon.csv", "euc_jp.csv"];

describe("tabs", () => {
  beforeEach(async () => {
    await app.resetApp();
    for (const name of [A, B, C]) await app.openFile(app.fixture(name));
  });

  it("T01 switches by click and by ⌘1–⌘9", async () => {
    expect(await app.statusBar()).toContain("3 tabs");
    await app.tab(A).click();
    await app.expectResultBar("csv_data (6 rows)");
    await browser.keys([Key.Command, "2"]);
    await app.expectResultBar("csv_data (3 rows)");
    await browser.keys([Key.Command, "3"]);
    await app.expectResultBar("csv_data (40 rows)");
    await browser.keys([Key.Command, "9"]);
    await app.expectResultBar("csv_data (40 rows)");
  });

  it("T02 closes by button and ⌘W and frees the backend session", async () => {
    await browser.keys([Key.Command, "w"]);
    await app.eventually(app.tabNames, [A, B]);
    await app.expectResultBar("csv_data (3 rows)");

    const closeTab = await browser.tauri.mock("close_tab");
    await app.tab(A).moveTo();
    await $(`//span[normalize-space(.)="${A}"]/../button[@title="Close tab"]`).click();
    await app.eventually(app.tabNames, [B]);
    await closeTab.update();
    const [{ tabId }] = closeTab.mock.calls[0] as [{ tabId: string }];
    await closeTab.mockRestore();

    const read = () =>
      browser.tauri.execute(
        ({ core }, id) =>
          core
            .invoke("get_csv_data_range", { tabId: id, startRow: 0, endRow: 1, generation: 0 })
            .then(
              () => "alive",
              (e: { code: string }) => e.code,
            ),
        tabId,
      );
    expect(await read()).toBe("alive");
    await browser.tauri.execute(({ core }, id) => core.invoke("close_tab", { tabId: id }), tabId);
    expect(await read()).toBe("tabNotFound");

    await browser.keys([Key.Command, "w"]);
    await expect($("p=No file open")).toBeDisplayed();
  });

  it("T03 keeps search, drafts, filter and sort separate per tab", async () => {
    await app.tab(A).click();
    await app.openWhere();
    await app.applyWhere("city = 'Tokyo'");
    await app.expectResultBar("6 rows → filtered (3 rows)");

    await app.tab(B).click();
    await app.expectResultBar("csv_data (3 rows)");
    await expect(app.whereInput()).not.toBeDisplayed();

    await app.tab(A).click();
    await app.expectResultBar("6 rows → filtered (3 rows)");
    await expect(app.whereInput()).toHaveValue("city = 'Tokyo'");
  });

  it("T05 starts each tab at its own most recent history entry", async () => {
    for (const [name, older, newer] of [
      [B, "1 = 1", "2 = 2"],
      [A, "3 = 3", "4 = 4"],
    ]) {
      await app.tab(name).click();
      await app.openWhere();
      await app.applyWhere(older);
      await app.expectText("→ filtered");
      await $("button=Reset").click();
      await app.applyWhere(newer);
      await app.expectText("→ filtered");
    }
    await browser.keys(Key.ArrowUp);
    await browser.keys(Key.ArrowUp);
    await expect(app.whereInput()).toHaveValue("3 = 3");
    await app.tab(B).click();
    await expect(app.whereInput()).toHaveValue("2 = 2");
    await app.whereInput().click();
    await browser.keys(Key.ArrowUp);
    await expect(app.whereInput()).toHaveValue("2 = 2");
  });

  it("T04 restores the scroll position when returning to a tab", async () => {
    await app.openFile(app.testData("small.csv"));
    const viewport = () =>
      browser.execute(() => document.querySelector(".ag-grid-viewport")?.scrollTop ?? -1);
    await browser.execute(() => {
      document.querySelector(".ag-grid-viewport")!.scrollTop = 1000;
    });
    await app.eventually(async () => (await app.column(0)).includes("50"), true);
    await browser.pause(500); // AG-Grid's scroll-end debounce
    await app.tab(A).click();
    await app.expectResultBar("csv_data (6 rows)");
    await app.tab("small.csv").click();
    await app.eventually(viewport, 1000);
  });
});
