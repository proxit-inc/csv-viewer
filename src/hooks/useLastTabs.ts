import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { v4 as uuid } from "uuid";
import type { AppAction, AppState } from "../types";
import { text } from "../i18n";

interface OpenTabs {
  files: string[];
  active: string | null;
}

/** Keeps the open files in the settings, and opens those of the last run. */
export function useLastTabs(
  { tabs, activeTabId }: AppState,
  dispatch: React.Dispatch<AppAction>,
  openFile: (tabId: string, path: string) => void,
) {
  // Only what has loaded: a file that brings the app down must not do so again
  // on every start.
  const loaded = tabs.filter((t) => t.metadata);
  const openTabs: OpenTabs = {
    files: loaded.map((t) => t.filePath),
    active: loaded.find((t) => t.id === activeTabId)?.filePath ?? null,
  };
  const json = JSON.stringify(openTabs);
  useEffect(() => {
    invoke("set_open_tabs", { tabs: JSON.parse(json) }).catch(console.error);
  }, [json]);

  const reopenTabs = async () => {
    const { files, active, missing } = await invoke<OpenTabs & { missing: string[] }>(
      "take_last_tabs",
    );
    let activeId: string | undefined;
    for (const path of files) {
      const tabId = uuid();
      openFile(tabId, path);
      if (path === active) activeId = tabId;
    }
    if (activeId) dispatch({ type: "TAB_SWITCH", payload: { tabId: activeId } });
    if (missing.length) {
      const names = missing.map((path) => path.split("/").pop() ?? path);
      dispatch({ type: "SET_ERROR", payload: text().errors.filesGone(names) });
    }
  };

  return { reopenTabs };
}
