import { useEffect, useRef } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { NO_NOTICES_DISMISSED } from "../store/appReducer";
import { DEFAULT_READ_OPTIONS } from "../types";
import type {
  Diagnosis,
  FileMetadata,
  AppAction,
  CsvTab,
  QueryOutcome,
  QueryRequest,
  ReadOptions,
} from "../types";
import { errorText, text } from "../i18n";

// Finder and the file picker can spell the same accented or Japanese name with
// different code points.
const isSamePath = (a: string, b: string) => a.normalize() === b.normalize();

async function applyAll(tabId: string, requests: QueryRequest[]) {
  let view: QueryOutcome | undefined;
  for (const request of requests) {
    view = await invoke<QueryOutcome>("apply_query", { tabId, request });
  }
  return view;
}

export function useFileOpen(dispatch: React.Dispatch<AppAction>, tabs: CsvTab[] = []) {
  const tabsRef = useRef(tabs);
  useEffect(() => {
    tabsRef.current = tabs;
  });

  const openFile = async (
    tabId: string,
    forcePath?: string,
    reloadWith?: ReadOptions,
    { keepView = false }: { keepView?: boolean } = {},
  ) => {
    let path: string | null = forcePath ?? null;

    if (!path) {
      const selected = await open({
        multiple: false,
        filters: [{ name: "CSV Files", extensions: ["csv", "tsv", "txt"] }],
      });
      if (!selected || typeof selected !== "string") return;
      path = selected;
    }

    const filePath = path;
    const existing = tabsRef.current.find((t) => isSamePath(t.filePath, filePath));
    if (existing && !reloadWith) {
      dispatch({ type: "TAB_SWITCH", payload: { tabId: existing.id } });
      return;
    }

    if (reloadWith) {
      dispatch({ type: "TAB_RELOAD_START", payload: { tabId, options: reloadWith, keepView } });
    } else {
      dispatch({
        type: "TAB_ADD",
        payload: {
          id: tabId,
          filePath: path,
          filename: path.split("/").pop() ?? "file.csv",
          metadata: null,
          diagnosis: null,
          isLoading: true,
          scrollOffset: 0,
          searchQuery: "",
          searchHits: [],
          searchHitIndex: 0,
          searchTruncated: false,
          searchError: null,
          searchOptions: { regex: false, loose: false },
          isSearchOpen: false,
          generation: 0,
          searchMode: "text",
          queryDrafts: { where: "", sql: "" },
          queryStatus: { state: "idle" },
          resultView: null,
          preview: null,
          sort: [],
          appliedQueries: [],
          columnLayouts: {},
          queryHistory: { where: [], sql: [] },
          connectionError: null,
          readOptions: DEFAULT_READ_OPTIONS,
          dismissedNotices: NO_NOTICES_DISMISSED,
        },
      });
    }

    try {
      const metadata = await invoke<FileMetadata>("open_csv_file", {
        path,
        tabId,
        options: reloadWith,
      });
      try {
        // Before the file is shown, so that the unfiltered rows don't flash up.
        const view =
          keepView && existing ? await applyAll(tabId, existing.appliedQueries) : undefined;
        dispatch({ type: "TAB_METADATA_LOADED", payload: { tabId, metadata, view } });
      } catch (err) {
        // Closed meanwhile.
        if (!tabsRef.current.some((t) => t.id === tabId)) return;
        // A column may be gone. Some of the queries would give a view that
        // nobody asked for, so show the whole file.
        const outcome = await invoke<QueryOutcome>("clear_query", { tabId });
        dispatch({ type: "TAB_METADATA_LOADED", payload: { tabId, metadata } });
        dispatch({ type: "QUERY_CLEAR", payload: { tabId, outcome } });
        dispatch({ type: "SET_ERROR", payload: text().errors.applyAgain(errorText(err)) });
      }
      // Not awaited, and only logged when it fails: the file can be used
      // without it, and the tab may have been closed meanwhile.
      invoke<Diagnosis>("diagnose", { tabId })
        .then((diagnosis) =>
          dispatch({ type: "TAB_DIAGNOSED", payload: { tabId, metadata, diagnosis } }),
        )
        .catch((err) => console.error("Failed to check the data:", err));
    } catch (err) {
      // Closed while it was loading.
      if ((err as { code?: string } | null)?.code === "tabNotFound") return;
      const msg = errorText(err);
      console.error("Failed to open file:", msg);
      if (reloadWith && existing) dispatch({ type: "TAB_RELOAD_FAILED", payload: existing });
      else dispatch({ type: "TAB_CLOSE", payload: { tabId } });
      dispatch({
        type: "SET_ERROR",
        payload: reloadWith ? text().errors.reload(msg) : text().errors.open(msg),
      });
    }
  };

  return { openFile };
}
