import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { SearchOptions, SearchResponse, AppAction } from "../types";
import { errorText, text } from "../i18n";

/** A search that is done sooner doesn't say that it is running. */
const RUNNING_DELAY_MS = 300;

export function useSearch(dispatch: React.Dispatch<AppAction>) {
  const [isRunning, setIsRunning] = useState(false);
  const latest = useRef(0);
  const runningTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** Ignores the result of the search that is running, if any. */
  const cancel = () => {
    latest.current++;
    clearTimeout(runningTimer.current);
    setIsRunning(false);
  };

  useEffect(
    () => () => {
      latest.current++;
      clearTimeout(runningTimer.current);
    },
    [],
  );

  const search = async (
    tabId: string,
    query: string,
    options: SearchOptions,
    hidden: number[] = [],
  ) => {
    cancel();
    if (!query.trim()) {
      dispatch({
        type: "SEARCH_UPDATE",
        payload: { tabId, query: "", hits: [], truncated: false },
      });
      return;
    }

    const id = latest.current;
    runningTimer.current = setTimeout(() => setIsRunning(true), RUNNING_DELAY_MS);
    try {
      const result = await invoke<SearchResponse>("search_csv", { tabId, query, options, hidden });
      if (id !== latest.current) return;
      const { hits, truncated, generation } = result;
      dispatch({ type: "SEARCH_UPDATE", payload: { tabId, query, hits, truncated, generation } });
    } catch (err) {
      if (id !== latest.current) return;
      const msg = errorText(err);
      if ((err as { code?: unknown } | null)?.code === "invalidRegex") {
        // Every half-typed expression is one, so it is said next to the input.
        dispatch({
          type: "SEARCH_UPDATE",
          payload: { tabId, query, hits: [], truncated: false, error: msg },
        });
      } else {
        console.error("Search failed:", msg);
        dispatch({ type: "SET_ERROR", payload: text().errors.search(msg) });
      }
    }
    cancel();
  };

  return { search, cancel, isRunning };
}
