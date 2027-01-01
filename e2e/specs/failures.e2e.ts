import { $, browser, expect } from "@wdio/globals";
import { Key } from "webdriverio";
import * as app from "../helpers";

// The backend cannot be made to fail this way from the UI, so these specs fake
// the failing IPC response and check only how the app reacts to it.
describe("backend failures", () => {
  beforeEach(async () => {
    await app.resetApp();
    await app.openFile(app.fixture("items.csv"));
  });

  it("E01 marks the tab when its connection is lost, and recovers", async () => {
    const range = await browser.tauri.mock("get_csv_data_range");
    await range.mockRejectedValue({ code: "connection", message: "DuckDB error: gone" });
    await app.openWhere();
    await app.applyWhere("1=1");
    await expect($('span[title="DuckDB error: gone"]')).toBeDisplayed();
    await range.mockRestore();
    await $("button=Reset").click();
    await expect($('span[title="DuckDB error: gone"]')).not.toBeExisting();
  });

  it("E02 shows search and reset failures in the error banner", async () => {
    const search = await browser.tauri.mock("search_csv");
    await search.mockRejectedValue("boom");
    await app.toolbar("Search").click();
    await app.textInput().setValue("a");
    await app.expectText("Search failed: boom");
    await $("button=Dismiss").click();

    await app.mode("Where").click();
    await app.applyWhere("city = 'Tokyo'");
    await app.expectResultBar("6 rows → filtered (3 rows)");
    const clear = await browser.tauri.mock("clear_query");
    await clear.mockRejectedValue("boom");
    await $("button=Reset").click();
    await app.expectText("Clear failed: boom");
  });

  it("E03 contains a rendering crash in the grid area", async () => {
    await app.openFile(app.fixture("details.csv"));
    const search = await browser.tauri.mock("search_csv");
    await search.mockResolvedValue({ hits: [null], truncated: false });
    await browser.keys([Key.Command, "f"]);
    await app.textInput().setValue("x");
    await app.expectText("An error occurred");
    await app.tab("items.csv").click();
    await $("button=Dismiss").click();
    await app.eventually(async () => (await app.column(0)).length, 6);
  });
});
