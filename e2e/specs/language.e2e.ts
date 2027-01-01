import { $, browser, expect } from "@wdio/globals";
import type * as TauriMenu from "@tauri-apps/api/menu";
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

  it("L02 shows errors in Japanese", async () => {
    await app.openFile(app.fixture("items.csv"));
    await app.openWhere();
    await setLanguage("ja");
    await app.applyWhere('city = "Tokyo"');
    await app.expectText("文字を指定するときは、'Tokyo' のように半角の ' で囲んでください。");
    await app.applyWhere("citty = 'Tokyo'");
    await app.expectText("DuckDB のエラー：Binder Error: Referenced column");
    await app.pickInDialog(app.fixture("no-such-file.csv"));
    await button("開く").click();
    await app.expectText("ファイルを開けませんでした：ファイルが見つかりません。");
    await button("閉じる").click();
  });

  it("L03 changes the menu bar", async () => {
    // The page can only get at the menu bar by putting up another one.
    const menuTexts = () =>
      browser.execute(async () => {
        const { menu } = (window as unknown as { __TAURI__: { menu: typeof TauriMenu } }).__TAURI__;
        const bar = (await (await menu.Menu.new({ items: [] })).setAsAppMenu())!;
        await bar.setAsAppMenu();
        const texts = async (items: Awaited<ReturnType<typeof bar.items>>): Promise<string[]> =>
          (
            await Promise.all(
              items.map(async (item) => [
                await item.text(),
                ...("items" in item ? await texts(await item.items()) : []),
              ]),
            )
          ).flat();
        return texts(await bar.items());
      });
    expect(await menuTexts()).toEqual(
      expect.arrayContaining([
        "File",
        "Open Recent",
        "Clear Menu",
        "Reload File",
        "Show in Finder",
        "Reopen Tabs at Launch",
        "Go to Row or Column…",
        "Zoom In",
        "Show Invisible Characters",
        "Appearance",
        "Dark",
        "Language",
        "日本語",
      ]),
    );
    await setLanguage("ja");
    const japanese = await menuTexts();
    expect(japanese).toEqual(
      expect.arrayContaining([
        "CSV Viewer を終了",
        "ファイル",
        "最近使ったファイルを開く",
        "メニューを消去",
        "ファイルを読み込み直す",
        "Finder で表示",
        "起動時に前回のタブを開く",
        "コピー",
        "行・列へ移動…",
        "拡大",
        "外観",
        "ダーク",
        "言語（Language）",
        "macOS に合わせる",
        "English",
        "ヘルプ",
      ]),
    );
    expect(japanese).not.toContain("File");
  });
});
