import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { $, browser, expect } from "@wdio/globals";
import { Key } from "webdriverio";
import * as app from "../helpers";

describe("files", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "csv-viewer-e2e-"));
  after(() => rmSync(dir, { recursive: true }));
  beforeEach(app.resetApp);

  it("F01 shows the empty state with file actions disabled", async () => {
    expect(await app.statusBar()).toMatch(/^No file\s+v\d+\.\d+\.\d+$/);
    for (const label of ["Search", "Sort", "Filter"] as const) {
      await expect(app.toolbar(label)).toBeDisabled();
    }
  });

  it("F02 opens a file from the empty state, the toolbar, + and ⌘O", async () => {
    const files = ["items.csv", "euc_jp.csv", "gbk.csv", "semicolon.csv"];
    const openers = [
      () => $("button=Open file (⌘O)").click(),
      () => app.toolbar("Open").click(),
      () => $('button[title="Open new file"]').click(),
      () => browser.keys([Key.Command, "o"]),
    ];
    for (const [i, open] of openers.entries()) {
      await app.pickInDialog(app.fixture(files[i]));
      await open();
      await app.eventually(app.tabNames, files.slice(0, i + 1));
    }
  });

  it("F03 does nothing when the file dialog is cancelled", async () => {
    const dialog = await app.pickInDialog(null);
    await app.toolbar("Open").click();
    await browser.waitUntil(async () => {
      await dialog.update();
      return dialog.mock.calls.length === 1;
    });
    expect(await app.tabNames()).toEqual([]);
    await expect($("p=No file open")).toBeDisplayed();
  });

  it("F04 opens dropped CSV/TSV/TXT files and ignores other types", async () => {
    const txt = path.join(dir, "note.txt");
    writeFileSync(txt, "a,b\n1,2\n");
    await browser.tauri.emitEvent("tauri://drag-drop", {
      paths: [app.fixture("items.csv"), "/tmp/image.png", app.testData("tab_delimited.tsv"), txt],
      position: { x: 10, y: 10 },
    });
    await app.eventually(
      async () => (await app.tabNames()).sort(),
      ["items.csv", "note.txt", "tab_delimited.tsv"],
    );
  });

  it("F20 opens files with unusual names and long paths", async () => {
    // Close to the 1,024 bytes that macOS allows.
    const deep = path.join(dir, ...Array<string>(6).fill("長いフォルダ名".repeat(6)));
    mkdirSync(deep, { recursive: true });
    const files = [
      path.join(dir, "売上 2026年 (最終).csv"),
      path.join(dir, "it's 100% {a,b} [x]*?.csv"),
      // As other systems and older Macs write it: か and ゙ apart.
      path.join(dir, "ガイド.csv".normalize("NFD")),
      path.join(deep, "深い.csv"),
    ];
    for (const [i, file] of files.entries()) {
      writeFileSync(file, `name\nfile ${i}\n`);
      await app.openFile(file);
      await app.expectColumn(0, [`file ${i}`]);
    }
    await app.eventually(
      app.tabNames,
      files.map((f) => path.basename(f)),
    );
  });

  it("F05 shows file info, status and cells for a UTF-8 file", async () => {
    await app.openFile(app.testData("small.csv"));
    for (const info of ["100 rows", "6 columns", "UTF-8", "Comma (,)", "4.0 KB"]) {
      await expect(app.fileInfo(info)).toBeDisplayed();
    }
    await app.expectResultBar("csv_data (100 rows)");
    expect(await app.headers()).toEqual(["id", "name", "city", "category", "value", "date"]);
    expect((await app.column(1))[0]).toBe("okjBOCMZ");
    expect(await app.statusBar()).toMatch(/^Ready\s+100 rows total\s+1 tab\s+v/);
  });

  it("F12 shows the file name in the window title", async () => {
    await app.openFile(app.testData("small.csv"));
    await app.eventually(
      () =>
        browser.tauri.execute(({ core }) =>
          core.invoke<string>("plugin:window|title", { label: "main" }),
        ),
      "small.csv — CSV Viewer",
    );
  });

  it("F06 detects tab and semicolon delimiters", async () => {
    await app.openFile(app.testData("tab_delimited.tsv"));
    await expect(app.fileInfo("Tab")).toBeDisplayed();
    await app.openFile(app.fixture("semicolon.csv"));
    await expect(app.fileInfo("Semicolon (;)")).toBeDisplayed();
    await app.expectColumn(1, ["Apple", "Banana", "Cherry"]);
  });

  it("F07 detects Shift_JIS and EUC-JP and shows readable text", async () => {
    await app.openFile(app.testData("sjis_sample.csv"));
    await expect(app.fileInfo("Shift_JIS")).toBeDisplayed();
    expect((await app.column(2))[0]).toBe("福岡");
    await app.openFile(app.fixture("euc_jp.csv"));
    await expect(app.fileInfo("EUC-JP")).toBeDisplayed();
    expect((await app.column(1)).slice(0, 2)).toEqual(["大阪", "名古屋"]);
  });

  it("F16 reads the Shift_JIS of a Mac, whose ①, Ⅱ and ㈱ differ", async () => {
    await app.openFile(app.fixture("mac_japanese.csv"));
    await expect(app.fileInfo("Shift_JIS (Mac)")).toBeDisplayed();
    await app.expectColumn(1, ["Ⅱ型 ①番", "Ⅳ型 ⑫番", "㎡単価"]);
    await app.expectColumn(2, ["㈱山田商店", "大阪商事㈲", "東京～大阪"]);
  });

  it("F08 warns on uncertain encoding and reopens with the chosen one", async () => {
    await app.openFile(app.fixture("gbk.csv"));
    await app.expectText("Encoding detection was uncertain — reading this file as UTF-8");
    await app.select("gbk");
    await $("button=Reload").click();
    await app.expectText("Reading this file as GBK (manually selected)");
    await expect(app.fileInfo("GBK")).toBeDisplayed();
    await app.eventually(async () => (await app.column(1)).slice(0, 2), ["上海", "广州"]);
    await $("button=Dismiss").click();
    await app.eventually(() => app.pageHas("manually selected"), false);
  });

  it("F09 shows the loading state, then 100k rows within the 3 s budget", async () => {
    await browser.execute(() => {
      const w = window as unknown as { __loading: string[] };
      w.__loading = [];
      new MutationObserver(() => {
        const text = document.body.textContent ?? "";
        for (const t of ["Loading utf8_100k.csv…", "Loading..."]) {
          if (text.includes(t) && !w.__loading.includes(t)) w.__loading.push(t);
        }
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    await app.pickInDialog(app.testData("utf8_100k.csv"));
    await app.toolbar("Open").click();
    await app.expectResultBar("csv_data (100,000 rows)", 3_000);
    expect(
      await browser.execute(() => (window as unknown as { __loading: string[] }).__loading),
    ).toEqual(["Loading utf8_100k.csv…", "Loading..."]);
  });

  it("F10 warns above 1,000,000 rows, with dismiss and close", async () => {
    const large = path.join(dir, "large.csv");
    writeFileSync(large, "a,b\n" + "1,2\n".repeat(1_000_001));
    const warning = "1,000,001 rows — large files may scroll and query slowly";
    await app.openFile(large);
    await app.expectText(warning);
    await $("button=Dismiss").click();
    await app.eventually(() => app.pageHas(warning), false);
    await app.closeTabs();
    await app.openFile(large);
    await app.expectText(warning);
    await $("button=Close file").click();
    await app.eventually(app.tabNames, []);
  });

  it("F21 answers while a file loads or a query runs", async () => {
    const large = path.join(dir, "slow.csv");
    writeFileSync(large, "a,b,c,d\n" + "1,Tokyo,2026-01-02,some text\n".repeat(2_000_000));
    // How long each takes, and the longest wait meanwhile for the answer to a
    // command that has nothing to do with it.
    const phases = await browser.tauri.execute(async ({ core }, filePath) => {
      const tabId = "f21";
      const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
      const watch = async (commands: Promise<unknown>[]) => {
        const start = performance.now();
        let took = 0;
        let longestWait = 0;
        const all = Promise.all(commands).finally(() => (took = performance.now() - start));
        while (!took) {
          const asked = performance.now();
          await core.invoke("get_language");
          longestWait = Math.max(longestWait, performance.now() - asked);
          await sleep(10);
        }
        await all;
        return { took: Math.round(took), longestWait: Math.round(longestWait) };
      };
      try {
        const load = await watch([core.invoke("open_csv_file", { path: filePath, tabId })]);
        const sql =
          "SELECT count(*) AS n FROM range(60000) a, range(800) b WHERE a.range <> b.range";
        const query = core.invoke("apply_query", { tabId, request: { mode: "sql", sql } });
        await sleep(100);
        // What scrolling and Reset send, which wait for the query.
        const range = { tabId, startRow: 0, endRow: 1, generation: 0 };
        const blocked = await watch([
          query,
          core.invoke("get_csv_data_range", range),
          core.invoke("clear_query", { tabId }),
        ]);
        return { load, blocked };
      } finally {
        await core.invoke("close_tab", { tabId });
      }
    }, large);
    console.log("F21 (ms):", JSON.stringify(phases));
    for (const { took, longestWait } of Object.values(phases)) {
      expect(longestWait).toBeLessThan(took / 2);
    }
  });

  it("F22 closes a tab while its file loads", async () => {
    const large = path.join(dir, "closed.csv");
    writeFileSync(large, "a,b,c,d\n" + "1,Tokyo,2026-01-02,some text\n".repeat(2_000_000));
    const closeTab = await browser.tauri.mock("close_tab");
    await app.pickInDialog(large);
    await app.toolbar("Open").click();
    await app.expectText("Loading closed.csv…");
    await browser.keys([Key.Command, "w"]);
    await app.eventually(app.tabNames, []);
    await closeTab.update();
    const [{ tabId }] = closeTab.mock.calls[0] as [{ tabId: string }];
    await closeTab.mockRestore();
    await browser.tauri.execute(({ core }, id) => core.invoke("close_tab", { tabId: id }), tabId);

    // Files load one at a time, so that of the closed tab is done after this.
    await app.openFile(app.fixture("items.csv"));
    expect(await app.tabNames()).toEqual(["items.csv"]);
    expect(await app.pageHas("Failed to open")).toBe(false);
    const code = await browser.tauri.execute(
      ({ core }, id) =>
        core
          .invoke("get_csv_data_range", { tabId: id, startRow: 0, endRow: 1, generation: 0 })
          .then(
            () => "alive",
            (e: { code: string }) => e.code,
          ),
      tabId,
    );
    expect(code).toBe("tabNotFound");
  });

  it("F13 warns about rows that do not fit the columns, with dismiss", async () => {
    const broken = path.join(dir, "broken.csv");
    writeFileSync(broken, "id,name\n1,a\n2,b,EXTRA\n3,c\n4\n5,d\n");
    const warning = "2 rows could not be read and are not shown (lines 3, 5)";
    await app.openFile(broken);
    await app.expectText(warning);
    await app.expectColumn(0, ["1", "3", "5"]);
    await $("button=Dismiss").click();
    await app.eventually(() => app.pageHas(warning), false);
  });

  it("F17 reloads a changed file with ⌘R and the menu, keeping the view", async () => {
    const growing = path.join(dir, "growing.csv");
    const rows = ["1,Tokyo,30", "2,Osaka,5", "3,Tokyo,9"];
    const write = () => writeFileSync(growing, `id,city,n\n${rows.join("\n")}\n`);
    write();
    await app.openFile(growing);
    await app.expectResultBar("csv_data (3 rows)");

    rows.push("4,Tokyo,100");
    write();
    await browser.keys([Key.Command, "r"]);
    await app.expectResultBar("csv_data (4 rows)");

    await app.openWhere();
    await app.applyWhere("city = 'Tokyo'");
    await app.expectResultBar("4 rows → filtered (3 rows)");
    await app.sortBy("n");
    await app.expectColumn(2, ["9", "30", "100"]);
    rows.push("5,Tokyo,20", "6,Osaka,1");
    write();
    // The menu item can't be clicked from here; this is the event it sends.
    await browser.tauri.emitEvent("reload-file", null);
    await app.expectResultBar("6 rows → filtered (4 rows)");
    await app.expectColumn(2, ["9", "20", "30", "100"]);
    await expect(app.whereInput()).toHaveValue("city = 'Tokyo'");

    await $("button=Reset").click();
    await app.expectResultBar("csv_data (6 rows)");
    await browser.keys([Key.Command, "r"]);
    await app.expectColumn("#", ["1", "2", "3", "4", "5", "6"]);
    await app.expectResultBar("csv_data (6 rows)");
  });

  it("F18 shows the whole file when the filter no longer fits, and keeps the tab when the file is gone", async () => {
    const changing = path.join(dir, "changing.csv");
    writeFileSync(changing, "id,city\n1,Tokyo\n2,Osaka\n");
    await app.openFile(changing);
    await app.openWhere();
    await app.applyWhere("city = 'Tokyo'");
    await app.expectResultBar("2 rows → filtered (1 rows)");

    writeFileSync(changing, "id,town\n1,Tokyo\n2,Osaka\n3,Nara\n");
    await browser.keys([Key.Command, "r"]);
    await app.expectText("the filter, the sort or the query could not be applied again:");
    await app.expectResultBar("csv_data (3 rows)");
    await app.expectColumn(1, ["Tokyo", "Osaka", "Nara"]);
    await $("button=Dismiss").click();

    rmSync(changing);
    await browser.keys([Key.Command, "r"]);
    await app.expectText("Failed to reload file: Cannot read file");
    await app.expectResultBar("csv_data (3 rows)");
    await app.expectColumn(1, ["Tokyo", "Osaka", "Nara"]);
  });

  it("F11 reports a file that cannot be read and closes its tab", async () => {
    await app.pickInDialog(path.join(dir, "missing.csv"));
    await app.toolbar("Open").click();
    await app.expectText("Failed to open file: Cannot read file:");
    expect(await app.tabNames()).toEqual([]);
    await $("button=Dismiss").click();
    await app.eventually(() => app.pageHas("Failed to open file"), false);
  });

  it("F14 lists recent files, reopens one, and drops one that is gone", async () => {
    const gone = path.join(dir, "gone.csv");
    writeFileSync(gone, "a,b\n1,2\n");
    const recent = (name: string) => $(`//li/button[@title="${name}"]`);
    for (const file of [app.fixture("items.csv"), gone]) {
      await app.openFile(file);
      await app.closeTabs();
    }
    await expect(recent(gone)).toBeDisplayed();
    rmSync(gone);
    await recent(gone).click();
    await app.expectText("Failed to open file: Cannot read file");
    await expect(recent(gone)).not.toBeExisting();
    await recent(app.fixture("items.csv")).click();
    await expect(app.fileInfo("6 rows")).toBeDisplayed();
  });

  it("F15 opens the files Finder asks for, in the open tab if there is one", async () => {
    await app.openFile(app.fixture("items.csv"));
    // macOS hands the paths to the backend, which the suite can't trigger.
    const pending = await browser.tauri.mock("take_pending_files");
    await pending.mockResolvedValue([app.testData("small.csv"), app.fixture("items.csv")]);
    await browser.tauri.emitEvent("open-files", null);
    await app.eventually(app.tabNames, ["items.csv", "small.csv"]);
    await expect(app.fileInfo("6 rows")).toBeDisplayed();
  });

  it("F19 shows where the file is, in Finder too, and copies the path", async () => {
    const gone = path.join(dir, "moved.csv");
    writeFileSync(gone, "a,b\n1,2\n");
    await app.openFile(gone);
    await app.openFile(app.fixture("items.csv"));
    const items = app.fixture("items.csv");
    const folder = $(`button=${path.dirname(items)}`);

    // The real one would put a Finder window over the app on every run.
    const finder = await browser.tauri.mock("show_in_finder");
    await folder.click();
    await browser.tauri.emitEvent("show-in-finder", null);
    await app.eventually(async () => {
      await finder.update();
      return finder.mock.calls.map(([args]) => args);
    }, [{ path: items }, { path: items }]);
    await finder.mockRestore();

    const choose = async (label: string) => {
      await browser.execute(
        (file) =>
          document
            .querySelector(`div[title="${file}"]`)!
            .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })),
        gone,
      );
      await $(`//button[@role="menuitem"][normalize-space(.)="${label}"]`).click();
    };
    await app.captureClipboard();
    await choose("Copy path");
    expect(await app.copied()).toEqual([gone]);
    rmSync(gone);
    await choose("Show in Finder");
    await app.expectText("Can't show the file in Finder: Cannot read file");
  });
});
