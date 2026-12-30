import { $, expect } from "@wdio/globals";
import * as app from "../helpers";
import { setLanguage } from "../language";

const button = (name: string) => $(`//button[normalize-space(.)="${name}"]`);

describe("language", () => {
  beforeEach(app.resetApp);
  // The other specs, and the helpers that clean up, look for English.
  afterEach(() => setLanguage("en"));

  it("L01 changes to Japanese and back without losing the view", async () => {
    await expect($("p=No file open")).toBeDisplayed();
    await setLanguage("ja");
    await expect($("p=ファイルが開かれていません")).toBeDisplayed();
    await setLanguage("en");

    await app.openFile(app.fixture("items.csv"));
    await app.openWhere();
    await app.applyWhere("city = 'Tokyo'");
    await app.expectResultBar("6 rows → filtered (3 rows)");
    await setLanguage("ja");
    await app.expectText("6行 → 絞り込み・並べ替え (3行)");
    await app.expectColumn(3, ["9", "25", "250"]);
    await expect(app.fileInfo("カンマ（,）")).toBeDisplayed();
    expect(await app.statusBar()).toContain("全6行");
    await expect(app.whereInput()).toHaveValue("city = 'Tokyo'");

    await button("書き出し").click();
    await expect($("h2=3行を書き出す")).toBeDisplayed();
    await button("キャンセル").click();
    await button("元に戻す").click();
    await app.expectText("csv_data (6行)");

    await app.applyWhere("city = 'Nowhere'");
    await expect($(".ag-overlay")).toHaveText("該当する行はありません");
  });
});
