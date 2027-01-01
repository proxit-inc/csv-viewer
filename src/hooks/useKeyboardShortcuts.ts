import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";

/** By what the key types: "+" is somewhere else on a Japanese keyboard. */
const ZOOM_KEYS: Record<string, string> = { "+": "in", "=": "in", "-": "out", "0": "reset" };

interface Options {
  onOpen: () => void;
  onReload: () => void;
  onGoTo: () => void;
  onSearch: () => void;
  onSearchSql: () => void;
  onSearchClose: () => void;
  onToggleDetail: () => void;
  onExport: () => void;
  onCloseTab: () => void;
  onSwitchTab: (index: number) => void;
}

export function useKeyboardShortcuts(opts: Options) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Behind a modal dialog nothing should change.
      if (document.querySelector("dialog[open]")) return;
      const meta = e.metaKey;
      const key = e.key.toLowerCase();

      if (meta && key === "o") {
        e.preventDefault();
        opts.onOpen();
      } else if (meta && key === "r") {
        e.preventDefault();
        opts.onReload();
      } else if (meta && key === "l") {
        e.preventDefault();
        opts.onGoTo();
      } else if (meta && e.shiftKey && key === "f") {
        // Checked before the plain ⌘F branch, and shiftKey is checked
        // explicitly rather than relying on `e.key`'s case (which varies by
        // keyboard layout) to distinguish ⌘F from ⌘⇧F.
        e.preventDefault();
        opts.onSearchSql();
      } else if (meta && key === "f") {
        e.preventDefault();
        opts.onSearch();
      } else if (meta && key === "i") {
        e.preventDefault();
        opts.onToggleDetail();
      } else if (meta && key === "e") {
        e.preventDefault();
        opts.onExport();
      } else if (meta && ZOOM_KEYS[key]) {
        e.preventDefault();
        invoke("set_zoom", { zoom: ZOOM_KEYS[key] }).catch(console.error);
      } else if (e.key === "Escape") {
        opts.onSearchClose();
      } else if (meta && key === "w") {
        e.preventDefault();
        opts.onCloseTab();
      } else if (meta && key >= "1" && key <= "9") {
        e.preventDefault();
        opts.onSwitchTab(parseInt(key, 10) - 1);
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [opts]);
}
