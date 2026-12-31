import { config as e2e } from "../wdio.conf";

// Records the README's GIFs and the site's pictures: `pnpm e2e:build && pnpm demo`.
export const config: WebdriverIO.Config = {
  ...e2e,
  specs: ["./record.ts", "./site.ts"],
  mochaOpts: { ui: "bdd", timeout: 180_000 },
};
