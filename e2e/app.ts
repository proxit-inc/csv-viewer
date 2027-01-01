import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export const appBinary = path.resolve(import.meta.dirname, "../src-tauri/target/debug/csv-viewer");

const folder = path.join(homedir(), "Library/Application Support/com.proxit.csvviewer.e2e");
const settingsFile = path.join(folder, "settings.json");

/** Makes the app start with its usual window and no tabs, whatever the last run left. */
export function forgetLastRun() {
  if (!existsSync(settingsFile)) return;
  const {
    openTabs: _,
    startEmpty: __,
    window: ___,
    ...settings
  } = JSON.parse(readFileSync(settingsFile, "utf8"));
  writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
}
