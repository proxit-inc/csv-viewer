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

  it("E04 says that sorting failed and takes the arrow back", async () => {
    await app.sortBy("city");
    const arrow = (name: string) => app.headerCell(name).getAttribute("aria-sort");
    await app.eventually(() => arrow("city"), "ascending");
    const sorted = ["4", "2", "6", "1", "3", "5"];
    await app.expectColumn(0, sorted);

    const apply = await browser.tauri.mock("apply_query");
    await apply.mockRejectedValue({ code: "queryTimeout", ms: 10_000, message: "too slow" });
    await app.headerCell("name").$(".ag-header-cell-text").click();
    await app.expectText("Failed to sort: too slow");
    await app.eventually(() => arrow("name"), "none");
    await app.eventually(() => arrow("city"), "ascending");
    await app.expectColumn(0, sorted);
    // Putting the arrows back doesn't sort again.
    await apply.update();
    expect(apply.mock.calls).toHaveLength(1);
    await apply.mockRestore();
    await $("button=Dismiss").click();

    // A filter doesn't bring the failed sort back.
    await app.openWhere();
    await app.applyWhere("city <> 'Nagoya'");
    await app.expectResultBar("6 rows → filtered (5 rows)");
    await app.expectColumn(
      0,
      sorted.filter((id) => id !== "4"),
    );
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
