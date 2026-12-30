import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { describeError } from "./backendError";
import { en, type Text } from "./en";
import { ja } from "./ja";

export type Language = "en" | "ja";

const TEXTS: Record<Language, Text> = { en, ja };

let current: Text = en;
const listeners = new Set<() => void>();

export function setLanguage(language: Language) {
  current = TEXTS[language];
  // Also picks the shapes of the kanji that Chinese and Japanese share.
  document.documentElement.lang = language;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The texts in the current language, outside of rendering. */
export const text = () => current;

/** What to show for `err`, whatever was thrown or a command was rejected with. */
export const errorText = (err: unknown) => describeError(err, current.backendErrors);

/** The same as `text` for a component, which renders again when the language changes. */
export const useText = () => useSyncExternalStore(subscribe, text);

/** Takes the language from the backend, and follows it from then on. */
export async function followLanguage() {
  await listen<Language>("language-changed", (event) => setLanguage(event.payload));
  setLanguage(await invoke<Language>("get_language"));
}
