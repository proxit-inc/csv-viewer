import { useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { AppAction, PreviewState, QueryOutcome, QueryRequest } from "../types";
import { errorText, text } from "../i18n";

// How soon to retry a preview that was skipped because an apply was running.
const BUSY_RETRY_MS = 300;

// The last apply/clear of each tab. Shared by all users of the hook, because
// a header click (App) and ⌘Enter (SearchBar) change the same view.
const lastViewChange = new Map<string, Promise<void>>();

/**
 * Runs `change` after the tab's earlier applies and clears have finished.
 * Overlapping ones could finish in a different order than they were started,
 * leaving the tab on an outdated `generation`: every page of rows would then
 * be discarded as stale and the grid would stay empty.
 */
function afterEarlierChanges(tabId: string, change: () => Promise<void>): Promise<void> {
  const earlier = lastViewChange.get(tabId);
  // Without an earlier change, start right away instead of a tick later.
  const current = (earlier ? earlier.then(change) : change()).finally(() => {
    if (lastViewChange.get(tabId) === current) lastViewChange.delete(tabId);
  });
  lastViewChange.set(tabId, current);
  return current;
}

export function useQuery(dispatch: React.Dispatch<AppAction>) {
  // Persisted across renders (unlike a plain closure variable) so a preview
  // response arriving after a newer one was requested can still be detected
  // as stale — the same "drop stale responses" pattern datasource.ts uses
  // for latestReqId.
  const latestRequestIdRef = useRef(0);

  const runApply = async (tabId: string, request: QueryRequest, onlySorts: boolean) => {
    dispatch({ type: "QUERY_RUN_START", payload: { tabId } });
    try {
      const outcome = await invoke<QueryOutcome>("apply_query", { tabId, request });
      dispatch({ type: "QUERY_RUN_SUCCESS", payload: { tabId, request, outcome } });
      // Clicking a column header shouldn't push its "1=1" placeholder
      // predicate into the where history.
      if (!onlySorts) {
        const entry = request.mode === "where" ? request.predicate : request.sql;
        dispatch({ type: "HISTORY_PUSH", payload: { tabId, mode: request.mode, entry } });
      }
    } catch (err) {
      const msg = errorText(err);
      if (onlySorts) {
        // The search bar, where the other errors are shown, may be closed.
        dispatch({ type: "SORT_FAILED", payload: { tabId } });
        dispatch({ type: "SET_ERROR", payload: text().errors.sort(msg) });
        return;
      }
      dispatch({ type: "QUERY_RUN_ERROR", payload: { tabId, message: msg } });
    }
  };

  const applyQuery = (
    tabId: string,
    request: QueryRequest,
    { onlySorts = false }: { onlySorts?: boolean } = {},
  ) => afterEarlierChanges(tabId, () => runApply(tabId, request, onlySorts));

  const previewQuery = async (tabId: string, request: QueryRequest) => {
    const requestId = ++latestRequestIdRef.current;
    try {
      const preview = await invoke<PreviewState>("preview_query", { tabId, request, requestId });
      if (requestId !== latestRequestIdRef.current) return;
      dispatch({
        type: "QUERY_PREVIEW_UPDATE",
        payload: { tabId, preview: { ...preview, error: null } },
      });
      if (preview.busy) {
        setTimeout(() => {
          if (requestId === latestRequestIdRef.current) previewQuery(tabId, request);
        }, BUSY_RETRY_MS);
      }
    } catch (err) {
      if (requestId !== latestRequestIdRef.current) return;
      const msg = errorText(err);
      dispatch({ type: "QUERY_PREVIEW_ERROR", payload: { tabId, message: msg } });
    }
  };

  const runClear = async (tabId: string) => {
    try {
      const outcome = await invoke<QueryOutcome>("clear_query", { tabId });
      dispatch({ type: "QUERY_CLEAR", payload: { tabId, outcome } });
    } catch (err) {
      const msg = errorText(err);
      dispatch({ type: "SET_ERROR", payload: text().errors.clear(msg) });
    }
  };

  const clearQuery = (tabId: string) => afterEarlierChanges(tabId, () => runClear(tabId));

  return { applyQuery, previewQuery, clearQuery };
}
