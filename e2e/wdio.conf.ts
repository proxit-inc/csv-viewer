import path from "node:path";
import { appBinary, forgetLastRun } from "./app";
import { setLanguage } from "./language";

// Drives the real compiled app (native window + Rust/DuckDB backend) through
// the WebDriver server that the `e2e` cargo feature embeds in it.
// Build it first with `pnpm e2e:build`.
export const config: WebdriverIO.Config = {
  runner: "local",
  specs: ["./specs/**/*.e2e.ts"],
  tsConfigPath: path.join(import.meta.dirname, "tsconfig.json"),
  maxInstances: 1,
  services: [["@wdio/tauri-service", { driverProvider: "embedded" }]],
  capabilities: [
    {
      browserName: "tauri",
      "tauri:options": {
        application: appBinary,
      },
    } as WebdriverIO.Capabilities,
  ],
  logLevel: "warn",
  waitforTimeout: 10_000,
  connectionRetryTimeout: 30_000,
  connectionRetryCount: 1,
  framework: "mocha",
  reporters: ["spec"],
  mochaOpts: { ui: "bdd", timeout: 60_000 },
  onPrepare: forgetLastRun,
  // The app starts in the system's language, and the specs look for English.
  before: () => setLanguage("en"),
};
