import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { $, browser, expect } from "@wdio/globals";
import { appBinary } from "../app";
import type * as TauriWindow from "@tauri-apps/api/window";
import * as app from "../helpers";

describe("last run", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "csv-viewer-restore-"));
  let restarted: ChildProcess | undefined;

  /** Closes the only window, which quits the app, and starts it again. */
  async function restartApp(whileClosed = () => {}) {
    const driver = `http://127.0.0.1:${browser.options.port}`;
    const isRunning = () =>
      fetch(`${driver}/status`).then(
        () => true,
        () => false,
      );
    // browser.closeWindow() throws when it was the last one.
    // The app can be gone before it answers.
    await fetch(`${driver}/session/${browser.sessionId}/window`, { method: "DELETE" }).catch(
      () => {},
    );
    await browser.waitUntil(async () => !(await isRunning()), { timeoutMsg: "did not quit" });
    whileClosed();
    restarted = spawn(appBinary, {
      stdio: "ignore",
      env: { ...process.env, TAURI_WEBDRIVER_PORT: String(browser.options.port) },
    });
    await browser.waitUntil(isRunning, { timeoutMsg: "did not start again" });
    await browser.reloadSession();
  }

  before(app.resetApp);
  after(async () => {
    await app.resetApp();
    rmSync(dir, { recursive: true });
    // Only when this process ends, as the session is still to be closed. The
    // next spec file gets a new app.
    process.once("exit", () => restarted?.kill());
  });

  it("A01 comes back with the same window and tabs, without a file that is gone", async () => {
    const gone = path.join(dir, "gone.csv");
    writeFileSync(gone, "a,b\n1,2\n");
    for (const file of [app.fixture("items.csv"), gone, app.testData("small.csv")]) {
      await app.openFile(file);
    }
    await $("span=items.csv").click();
    await expect(app.fileInfo("6 rows")).toBeDisplayed();
    await browser.setWindowRect(70, 90, 930, 660);
    const rect = await browser.getWindowRect();
    expect(rect.width).toBe(930);

    await restartApp(() => rmSync(gone));

    await app.eventually(app.tabNames, ["items.csv", "small.csv"]);
    await expect(app.fileInfo("6 rows")).toBeDisplayed();
    await app.expectText("Not opened again, because the file is gone: gone.csv");
    expect(await browser.getWindowRect()).toEqual(rect);
  });

  it("A02 starts empty after every tab was closed", async () => {
    await app.closeTabs();
    await restartApp();
    await expect($("p=No file open")).toBeDisplayed();
    expect(await app.tabNames()).toEqual([]);
  });

  // With displays of different scales, macOS can start the app on another one
  // than it was on.
  it("A03 comes back to the same place on every display", async () => {
    const displays = await browser.execute(async () => {
      const { window: api } = (window as unknown as { __TAURI__: { window: typeof TauriWindow } })
        .__TAURI__;
      return (await api.availableMonitors()).map(({ position, scaleFactor }) => ({
        x: position.x / scaleFactor,
        y: position.y / scaleFactor,
      }));
    });
    for (const { x, y } of displays) {
      await browser.setWindowRect(x + 130, y + 110, 840, 640);
      const rect = await browser.getWindowRect();
      expect(rect).toMatchObject({ x: x + 130, y: y + 110 });
      await restartApp();
      expect(await browser.getWindowRect()).toEqual(rect);
    }
  });
});
