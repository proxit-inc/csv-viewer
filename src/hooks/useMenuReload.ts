import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";

/** Calls `reload` when File > Reload File is chosen in the menu bar. */
export function useMenuReload(reload: () => void) {
  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  });

  useEffect(() => {
    const unlisten = listen("reload-file", () => {
      // Behind a modal dialog nothing should change.
      if (!document.querySelector("dialog[open]")) reloadRef.current();
    });
    return () => void unlisten.then((stop) => stop()).catch(console.error);
  }, []);
}
