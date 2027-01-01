import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";

/** Calls `handler` when the menu bar's item that emits `event` is chosen. */
export function useMenuEvent(
  event: "reload-file" | "show-in-finder" | "go-to",
  handler: () => void,
) {
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  });

  useEffect(() => {
    const unlisten = listen(event, () => {
      // Behind a modal dialog nothing should change.
      if (!document.querySelector("dialog[open]")) handlerRef.current();
    });
    return () => void unlisten.then((stop) => stop()).catch(console.error);
  }, [event]);
}
