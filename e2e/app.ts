import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export const appBinary = path.resolve(import.meta.dirname, "../src-tauri/target/debug/csv-viewer");

const folder = path.join(homedir(), "Library/Application Support/com.proxit.csvviewer.e2e");
const settingsFile = path.join(folder, "settings.json");

/**
 * Makes the app start with its usual window and no tabs, whatever the last run
 * left, and light, whatever the Mac is: some specs look at colors.
 */
export function forgetLastRun() {
  const {
    openTabs: _,
    startEmpty: __,
    window: ___,
    zoom: ____,
    showInvisibles: _____,
    ...settings
  } = existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile, "utf8")) : {};
  mkdirSync(folder, { recursive: true });
  writeFileSync(settingsFile, JSON.stringify({ ...settings, appearance: "light" }, null, 2));
}
