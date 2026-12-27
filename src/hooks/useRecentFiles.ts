import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export function useRecentFiles(): string[] {
  const [files, setFiles] = useState<string[]>([]);

  useEffect(() => {
    invoke<string[]>("get_recent_files").then(setFiles).catch(console.error);
    const unlisten = listen<string[]>("recent-files", (event) => setFiles(event.payload));
    return () => void unlisten.then((stop) => stop()).catch(console.error);
  }, []);

  return files;
}
