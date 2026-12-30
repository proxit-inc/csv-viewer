import { browser } from "@wdio/globals";

/** Changes the app's language, as the menu does, and waits for the window. */
export async function setLanguage(language: "en" | "ja") {
  await browser.waitUntil(() =>
    browser.execute(() => document.querySelector("#root > *") !== null),
  );
  await browser.tauri.execute(
    ({ core }, l) => core.invoke("set_language", { language: l }),
    language,
  );
  await browser.waitUntil(() =>
    browser.execute((l) => document.documentElement.lang === l, language),
  );
}
