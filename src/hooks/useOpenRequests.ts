import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/**
 * Opens the files the backend was asked to open from outside the window:
 * Finder, the Dock icon, the Open Recent menu.
 */
export function useOpenRequests(open: (path: string) => void) {
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });

  useEffect(() => {
    const takePending = () =>
      invoke<string[]>("take_pending_files")
        .then((paths) => paths.forEach((path) => openRef.current(path)))
        .catch(console.error);
    const unlisten = listen("open-files", takePending);
    // Only once listening, so a file can't slip in between: one that started
    // the app has been waiting since before this page loaded.
    unlisten.then(takePending).catch(console.error);
    return () => void unlisten.then((stop) => stop()).catch(console.error);
  }, []);
}
