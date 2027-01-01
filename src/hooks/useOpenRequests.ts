import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/**
 * Opens the files the backend was asked to open from outside the window:
 * Finder, the Dock icon, the Open Recent menu. On the start, `reopenTabs` goes
 * first, so that a file that started the app ends up in front.
 */
export function useOpenRequests(open: (path: string) => void, reopenTabs: () => Promise<void>) {
  const openRef = useRef(open);
  const reopenTabsRef = useRef(reopenTabs);
  useEffect(() => {
    openRef.current = open;
    reopenTabsRef.current = reopenTabs;
  });

  useEffect(() => {
    const takePending = () =>
      invoke<string[]>("take_pending_files")
        .then((paths) => paths.forEach((path) => openRef.current(path)))
        .catch(console.error);
    const unlisten = listen("open-files", takePending);
    // Only once listening, so a file can't slip in between: one that started
    // the app has been waiting since before this page loaded.
    unlisten
      .then(() => reopenTabsRef.current())
      .catch(console.error)
      .then(takePending);
    return () => void unlisten.then((stop) => stop()).catch(console.error);
  }, []);
}
