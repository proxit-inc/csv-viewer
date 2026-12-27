import { config as e2e } from "../wdio.conf";

// Records the README's GIFs: `pnpm e2e:build && pnpm demo`.
export const config: WebdriverIO.Config = {
  ...e2e,
  specs: ["./record.ts"],
  mochaOpts: { ui: "bdd", timeout: 180_000 },
};
