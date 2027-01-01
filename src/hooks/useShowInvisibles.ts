import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** Whether View > Show Invisible Characters is on. */
export function useShowInvisibles(): boolean {
  const [isShown, setIsShown] = useState(false);

  useEffect(() => {
    invoke<boolean>("get_show_invisibles").then(setIsShown).catch(console.error);
    const unlisten = listen<boolean>("show-invisibles", (event) => setIsShown(event.payload));
    return () => void unlisten.then((stop) => stop()).catch(console.error);
  }, []);

  return isShown;
}
