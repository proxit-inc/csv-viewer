import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Search, X, ChevronUp, ChevronDown } from "lucide-react";
import type { AppAction, CsvTab, QueryMode, SearchOptions } from "../types";
import { useSearch } from "../hooks/useSearch";
import { useQuery } from "../hooks/useQuery";
import { useDebounce } from "../hooks/useDebounce";
import { QueryPreviewPanel } from "./QueryPreviewPanel";
import { CopyButton } from "./CopyButton";
import { useText } from "../i18n";

// Dynamically imported: CodeMirror is only worth its ~60-80KB gz cost once
// the user actually opens sql mode (docs/SEARCH_ARCHITECTURE.md §3-1).
const SqlEditor = lazy(() => import("./SqlEditor").then((m) => ({ default: m.SqlEditor })));

interface SearchBarProps {
  tab: CsvTab;
  /** Columns that a text search leaves out. */
  hidden: number[];
  dispatch: React.Dispatch<AppAction>;
  onClose: () => void;
}

const MODES: QueryMode[] = ["text", "where", "sql"];
const OPTIONS = [
  { key: "regex", title: "regexTitle" },
  { key: "loose", title: "looseTitle" },
] as const;

// macOS/WebKit auto-substitutes straight quotes for their typographic
// ("smart") counterparts as the user types in a plain <input> (and pasted
// text from apps like Notes/Pages commonly already uses them). DuckDB only
// recognizes ASCII ' and " as SQL delimiters — a smart quote doesn't error
// obviously, it silently changes what the query means (a curly '/' isn't a
// string delimiter at all, and a curly "/" isn't recognized as the matching
// close for its own opener either, so it's just as broken). Normalize back
// to ASCII on every edit so what the user sees is what actually gets sent.
export function normalizeSmartQuotes(text: string): string {
  // ‘/’ = left/right single quotation mark, “/” =
  // left/right double quotation mark.
  return text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
}

export function SearchBar({ tab, hidden, dispatch, onClose }: SearchBarProps) {
  const t = useText();
  const {
    id: tabId,
    searchMode: mode,
    searchQuery,
    searchHits: hits,
    searchHitIndex: currentIndex,
    searchTruncated: truncated,
    searchError,
    searchOptions,
    queryDrafts,
    queryStatus,
    preview,
    metadata,
    resultView,
    queryHistory,
    sort,
  } = tab;

  const inputRef = useRef<HTMLInputElement>(null);
  const { search, cancel, isRunning } = useSearch(dispatch);
  const { applyQuery, previewQuery } = useQuery(dispatch);

  // Local value updates instantly for responsive typing; the backend call is
  // debounced. Kept per-mode so switching modes doesn't clobber whatever the
  // user typed in the other editor.
  const [localQuery, setLocalQuery] = useState(searchQuery);
  const debouncedSearch = useDebounce(search, 300);

  const [localWhere, setLocalWhere] = useState(queryDrafts.where);
  const debouncedWherePreview = useDebounce(
    (predicate: string) => previewQuery(tabId, { mode: "where", predicate, sort }),
    200,
  );

  // `null` = editing fresh (not browsing history); an index into
  // `queryHistory.where` while cycling back with ↑/↓. A single-line input
  // has no "cursor is at the first/last line" ambiguity the way a multi-line
  // editor would, so arrow keys can always mean "browse history" here.
  const [whereHistoryIndex, setWhereHistoryIndex] = useState<number | null>(null);

  const [localSql, setLocalSql] = useState(queryDrafts.sql);
  const debouncedSqlPreview = useDebounce(
    (sql: string) => previewQuery(tabId, { mode: "sql", sql }),
    200,
  );

  useEffect(() => {
    if (mode !== "sql") inputRef.current?.focus();
  }, [mode]);

  // Sync if the draft/query is reset externally (e.g. Reset clearing the text search).
  useEffect(() => {
    setLocalQuery(searchQuery);
  }, [searchQuery]);

  useEffect(() => {
    setLocalWhere(queryDrafts.where);
    setWhereHistoryIndex(null);
  }, [queryDrafts.where]);

  useEffect(() => {
    setLocalSql(queryDrafts.sql);
  }, [queryDrafts.sql]);

  const hiddenKey = hidden.join();
  const searchedHidden = useRef(hiddenKey);
  useEffect(() => {
    if (searchedHidden.current === hiddenKey) return;
    searchedHidden.current = hiddenKey;
    if (searchQuery) search(tabId, searchQuery, searchOptions, hidden);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hiddenKey]);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setLocalQuery(e.target.value);
    // Its result would put the text it searched for back into the input.
    cancel();
    debouncedSearch(tabId, e.target.value, searchOptions, hidden);
  };

  const toggleOption = (option: keyof SearchOptions) => {
    const options = { ...searchOptions, [option]: !searchOptions[option] };
    dispatch({ type: "SEARCH_OPTIONS_SET", payload: { tabId, options } });
    debouncedSearch(tabId, localQuery, options, hidden);
    inputRef.current?.focus();
  };

  const handleWhereChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = normalizeSmartQuotes(e.target.value);
    setLocalWhere(value);
    setWhereHistoryIndex(null);
    dispatch({ type: "QUERY_DRAFT_SET", payload: { tabId, mode: "where", draft: value } });
    if (value.trim()) debouncedWherePreview(value);
  };

  const navigateWhereHistory = (delta: 1 | -1) => {
    const history = queryHistory.where;
    if (history.length === 0) return;
    if (delta === 1) {
      // Older: from fresh editing, start at the most recent entry; from
      // partway through, step further back.
      const next =
        whereHistoryIndex === null ? 0 : Math.min(whereHistoryIndex + 1, history.length - 1);
      setWhereHistoryIndex(next);
      setLocalWhere(history[next]);
    } else if (whereHistoryIndex !== null) {
      // Newer: step forward, or back out to the in-progress draft once past
      // the most recent history entry.
      if (whereHistoryIndex === 0) {
        setWhereHistoryIndex(null);
        setLocalWhere(queryDrafts.where);
      } else {
        const next = whereHistoryIndex - 1;
        setWhereHistoryIndex(next);
        setLocalWhere(history[next]);
      }
    }
  };

  const handleSqlChange = (value: string) => {
    // Deliberately NOT normalizing smart quotes here the way handleWhereChange
    // does: SqlEditor pushes external `value` changes back into the live CM
    // doc via a full-range replace (see SqlEditor.tsx), which would fight
    // the user's cursor position mid-typing in a way a plain <input>'s
    // controlled value doesn't. The backend's error-message improvements
    // still make a smart-quote mistake in sql mode diagnosable even without
    // this.
    setLocalSql(value);
    dispatch({ type: "QUERY_DRAFT_SET", payload: { tabId, mode: "sql", draft: value } });
    if (value.trim()) debouncedSqlPreview(value);
  };

  const applyWhere = () => {
    if (!localWhere.trim()) return;
    applyQuery(tabId, { mode: "where", predicate: localWhere, sort });
  };

  const applySql = () => {
    if (!localSql.trim()) return;
    applyQuery(tabId, { mode: "sql", sql: localSql });
  };

  const navigate = (delta: number) => {
    if (hits.length === 0) return;
    const next = (currentIndex + delta + hits.length) % hits.length;
    dispatch({ type: "SEARCH_NAVIGATE", payload: { tabId, index: next } });
  };

  // A new object resets the editor's completion, closing the list the user is
  // choosing from, so not on every render.
  const sqlSchema = useMemo(
    () => ({ csv_data: metadata?.headers ?? [], csv_result: resultView?.columns ?? [] }),
    [metadata, resultView],
  );

  return (
    <div
      className="flex flex-col border-b"
      style={{ background: "var(--col-surface)", borderColor: "var(--col-border)" }}
    >
      <div className="flex items-center gap-2 px-3" style={{ height: "var(--h-searchbar)" }}>
        <div className="flex gap-0.5 shrink-0">
          {MODES.map((m) => (
            <button
              key={m}
              onClick={() => dispatch({ type: "SEARCH_MODE_SET", payload: { tabId, mode: m } })}
              className={`px-2 py-0.5 text-xs rounded-sm ${mode === m ? "" : "hover:bg-(--col-hover)"}`}
              style={{
                background: mode === m ? "var(--col-accent)" : "transparent",
                color: mode === m ? "#fff" : "var(--col-text2)",
              }}
            >
              {t.search.modes[m]}
            </button>
          ))}
        </div>

        <Search size={14} style={{ color: "var(--col-text3)" }} />

        {mode === "text" && (
          <input
            ref={inputRef}
            type="text"
            value={localQuery}
            onChange={handleTextChange}
            onKeyDown={(e) => {
              if (e.key === "Enter") navigate(e.shiftKey ? -1 : 1);
              if (e.key === "Escape") onClose();
            }}
            placeholder={t.search.placeholder}
            autoCorrect="off"
            spellCheck={false}
            className="flex-1 bg-transparent outline-hidden text-sm"
            style={{ color: "var(--col-text)" }}
          />
        )}

        {mode === "where" && (
          <>
            <span className="text-xs shrink-0" style={{ color: "var(--col-text3)" }}>
              WHERE
            </span>
            <input
              ref={inputRef}
              type="text"
              autoCorrect="off"
              spellCheck={false}
              value={localWhere}
              onChange={handleWhereChange}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) applyWhere();
                if (e.key === "Escape") onClose();
                if (e.key === "ArrowUp") {
                  navigateWhereHistory(1);
                  e.preventDefault();
                }
                if (e.key === "ArrowDown") {
                  navigateWhereHistory(-1);
                  e.preventDefault();
                }
              }}
              placeholder="amount::DOUBLE > 1000 AND city LIKE '%Tokyo%'"
              className="flex-1 bg-transparent outline-hidden text-sm"
              style={{ color: "var(--col-text)", fontFamily: "var(--font-mono)" }}
            />
          </>
        )}

        {mode === "sql" && <span className="flex-1" />}

        {mode === "text" && (
          <>
            <span
              className="text-xs truncate"
              style={{ color: searchError ? "var(--col-error)" : "var(--col-text3)" }}
              title={searchError ?? undefined}
            >
              {isRunning
                ? t.search.running
                : (searchError ??
                  (hits.length > 0
                    ? `${currentIndex + 1} / ${hits.length}${truncated ? "+" : ""}`
                    : localQuery && localQuery === searchQuery
                      ? hidden.length > 0
                        ? t.search.noResultsShown
                        : t.search.noResults
                      : ""))}
            </span>
            {OPTIONS.map(({ key, title }) => (
              <button
                key={key}
                onClick={() => toggleOption(key)}
                aria-pressed={searchOptions[key]}
                title={t.search[title]}
                className={`px-2 py-0.5 text-xs rounded-sm shrink-0 ${searchOptions[key] ? "" : "hover:bg-(--col-hover)"}`}
                style={{
                  background: searchOptions[key] ? "var(--col-accent)" : "transparent",
                  color: searchOptions[key] ? "#fff" : "var(--col-text2)",
                }}
              >
                {t.search[key]}
              </button>
            ))}
          </>
        )}

        {(mode === "where" || mode === "sql") && (
          <span className="text-xs shrink-0" style={{ color: "var(--col-text3)" }}>
            {queryStatus.state === "running" ? t.search.applying : t.search.applyHint}
          </span>
        )}

        {mode === "text" && (
          <>
            <button
              onClick={() => navigate(-1)}
              disabled={hits.length === 0}
              className="p-0.5 rounded-sm hover:bg-(--col-hover) disabled:opacity-40"
              title={t.search.previous}
            >
              <ChevronUp size={14} />
            </button>
            <button
              onClick={() => navigate(1)}
              disabled={hits.length === 0}
              className="p-0.5 rounded-sm hover:bg-(--col-hover) disabled:opacity-40"
              title={t.search.next}
            >
              <ChevronDown size={14} />
            </button>
          </>
        )}

        <button
          onClick={onClose}
          className="p-0.5 rounded-sm hover:bg-(--col-hover)"
          style={{ color: "var(--col-text2)" }}
          title={t.search.close}
        >
          <X size={14} />
        </button>
      </div>

      {mode === "sql" && (
        <div
          className="border-t flex flex-col"
          style={{ borderColor: "var(--col-border)", height: "80px", overflow: "hidden" }}
        >
          <Suspense
            fallback={
              <div className="px-3 py-2 text-xs" style={{ color: "var(--col-text3)" }}>
                {t.search.loadingEditor}
              </div>
            }
          >
            <SqlEditor
              value={localSql}
              onChange={handleSqlChange}
              onApply={applySql}
              onClose={onClose}
              schema={sqlSchema}
            />
          </Suspense>
        </div>
      )}

      {(mode === "where" || mode === "sql") && queryStatus.state === "error" && (
        <div
          className="flex items-start justify-between gap-2 px-3 pb-1 text-xs"
          style={{ color: "var(--col-error)" }}
        >
          <span className="flex-1">{queryStatus.message}</span>
          <CopyButton text={queryStatus.message ?? ""} label={t.copyError} />
          <button
            onClick={() => dispatch({ type: "QUERY_STATUS_CLEAR", payload: { tabId } })}
            className="p-0.5 rounded-sm hover:bg-(--col-hover) shrink-0"
            title={t.dismiss}
          >
            <X size={12} />
          </button>
        </div>
      )}

      {mode === "where" && localWhere.trim() && <QueryPreviewPanel preview={preview} />}
      {mode === "sql" && localSql.trim() && <QueryPreviewPanel preview={preview} />}
    </div>
  );
}
