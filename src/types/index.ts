export type QueryMode = "text" | "where" | "sql";

export interface CsvTab {
  id: string;
  filePath: string;
  filename: string;
  metadata: FileMetadata | null;
  /// Null until the check of the data, which starts after loading, is done.
  diagnosis: Diagnosis | null;
  isLoading: boolean;
  scrollOffset: number;
  searchQuery: string;
  searchHits: SearchHit[];
  searchHitIndex: number;
  searchTruncated: boolean;
  /// What is wrong with the regular expression.
  searchError: string | null;
  searchOptions: SearchOptions;
  /// Per tab, so switching tabs never opens or closes another tab's bar.
  isSearchOpen: boolean;
  /// Bumped by the backend on every apply_query/clear_query; 0 means the
  /// grid is reading csv_data directly. Threaded into DataGrid's key so a
  /// view change forces a full grid remount (column defs, cache, and scroll
  /// position all reset together).
  generation: number;
  searchMode: QueryMode;
  /// Kept separate per mode so switching text/where/sql doesn't clobber
  /// whatever the user typed in the other editor.
  queryDrafts: { where: string; sql: string };
  queryStatus: QueryStatus;
  resultView: QueryOutcome | null;
  preview: PreviewState | null;
  /// The last sort the user asked for by clicking a column header. Threaded
  /// back into DataGrid's colDefs (as `sort: "asc" | "desc" | null`) after a
  /// generation-triggered remount, since AG-Grid's own sort indicator would
  /// otherwise reset to unsorted on every apply/clear.
  sort: SortSpec[];
  /// Pinned and hidden columns, by the column names they were chosen for.
  columnLayouts: Record<string, ColumnLayout>;
  /// What led to `resultView`, in order, to do it again after a reload.
  appliedQueries: QueryRequest[];
  /// Most-recently-applied predicate/SQL first, capped at 50 entries per
  /// mode. In-memory only — there is no persistence layer in this app, so
  /// history does not survive closing the tab.
  queryHistory: { where: string[]; sql: string[] };
  /// Set when a per-tab IPC call fails in a way that indicates the tab's
  /// DuckDB session is unusable (docs/ARCHITECTURE.md, "Error Handling"). Drives the ⚠
  /// icon on the tab. Deliberately NOT queryStatus: that one is scoped to
  /// apply/preview and is auto-cleared by QUERY_DRAFT_SET and friends.
  connectionError: string | null;
  /// How this tab's file was read. A non-null `encoding` keeps the encoding
  /// notice reachable, so a wrong manual pick is recoverable, and changes its
  /// wording.
  readOptions: ReadOptions;
  dismissedNotices: Record<Notice, boolean>;
}

/// Indexes into the columns of the view.
export interface ColumnLayout {
  /// From left to right.
  pinned: number[];
  hidden: number[];
}

/// Null means detected from the content.
export interface ReadOptions {
  /// One of ENCODING_OPTIONS' labels.
  encoding: string | null;
  /// A single character.
  delimiter: string | null;
  /// Whether the first line read has the column names.
  header: boolean;
  /// Counted from 1; the lines above are left out.
  firstLine: number;
}

export const DEFAULT_READ_OPTIONS: ReadOptions = {
  encoding: null,
  delimiter: null,
  header: true,
  firstLine: 1,
};

export type Notice = "encoding" | "largeRows" | "diagnosis" | "firstLine";

export const MAX_QUERY_HISTORY = 50;

/// Files with more rows than this get the large-file notice.
/// Numerically equal to the backend's sql::MAX_RESULT_ROWS but unrelated to
/// it — that one caps query-result materialization; this one is a UX notice
/// shown for the source file itself.
export const LARGE_FILE_ROW_THRESHOLD = 1_000_000;

/// `label` is what is passed to Rust (`TextEncoding::for_label`), a WHATWG label
/// except for the Mac's; `name` is what it reports back in `FileMetadata.encoding`, so the
/// currently-loaded encoding can be matched without a reverse lookup.
export const ENCODING_OPTIONS = [
  { label: "utf-8", name: "UTF-8" },
  { label: "shift_jis", name: "Shift_JIS" },
  { label: "x-mac-japanese", name: "Shift_JIS (Mac)" },
  { label: "euc-jp", name: "EUC-JP" },
  { label: "iso-2022-jp", name: "ISO-2022-JP" },
  { label: "utf-16le", name: "UTF-16LE" },
  { label: "utf-16be", name: "UTF-16BE" },
  { label: "windows-1252", name: "windows-1252" },
  { label: "gbk", name: "GBK" },
  { label: "big5", name: "Big5" },
  { label: "euc-kr", name: "EUC-KR" },
] as const;

export interface QueryStatus {
  state: "idle" | "running" | "error";
  message?: string;
}

export interface SortSpec {
  column: string;
  descending: boolean;
}

export type QueryRequest =
  | { mode: "where"; predicate: string; sort: SortSpec[] }
  | { mode: "sql"; sql: string };

export interface ColumnValues {
  /// Most frequent first. An empty string stands for empty and missing cells.
  values: { value: string; count: number }[];
  /// How many different values there are, including the ones left out.
  distinctCount: number;
}

export interface ColumnStats {
  rows: number;
  empty: number;
  /// Different values, without the empty one.
  distinct: number;
  min: string | null;
  max: string | null;
  /// Only for a column of numbers.
  sum: number | null;
  average: number | null;
  top: ColumnValues["values"];
}

export interface SelectionStats {
  cells: number;
  filled: number;
  numbers: number;
  /// Null when it is too large for a number.
  sum: number | null;
}

export type CopyFormat = "tsv" | "tsvWithHeaders" | "markdown";

export interface ExportOptions {
  format: "csv" | "tsv";
  encoding: "utf8" | "utf8Bom" | "shiftJis";
  quoteAll: boolean;
  crlf: boolean;
  split: boolean;
  /// As typed; checked when exporting.
  rowsPerFile: string;
}

/// Nothing is written unless the status is "done".
export type ExportOutcome =
  | { status: "done"; rows: number; files: string[] }
  /// `row` is null when the character is in a column name; `column` counts
  /// among the exported columns.
  | { status: "unmappable"; count: number; character: string; row: number | null; column: number }
  | { status: "cancelled" };

export interface QueryOutcome {
  generation: number;
  columns: string[];
  /// Positions of the columns that hold only numbers.
  numericColumns: number[];
  totalRows: number;
  truncated: boolean;
  hasSourceRowId: boolean;
  elapsedMs: number;
  description: "csv_data" | "filtered" | "sql";
}

export interface PreviewState {
  requestId: number;
  columns: string[];
  rows: string[][];
  elapsedMs: number;
  busy: boolean;
  /// Set by a failed preview_query call; the rest of the fields keep
  /// whatever the last *successful* preview returned, per
  /// docs/SEARCH_ARCHITECTURE.md §3-3's "don't blank the panel on every
  /// keystroke error" requirement.
  error: string | null;
}

export interface FileMetadata {
  filename: string;
  filePath: string;
  fileSize: number;
  totalRows: number;
  totalColumns: number;
  encoding: string;
  /// False when encoding detection was uncertain (or fell back to UTF-8
  /// without real evidence); drives the manual-encoding notice. Always true
  /// when the encoding was explicitly chosen by the user.
  encodingConfident: boolean;
  delimiter: string;
  headers: string[];
  /// Positions of the headers whose columns hold only numbers.
  numericColumns: number[];
  /// Rows that could not be read and are missing from the grid.
  skippedRows: number;
  /// Line numbers in the file of the first few skipped rows.
  skippedLines: number[];
}

export interface Finding {
  kind:
    | "brokenQuotes"
    | "unreadable"
    | "formula"
    | "leadingZeros"
    | "longNumber"
    | "plusSign"
    | "exponent"
    | "date"
    | "monthName";
  /// Null for broken quotes whose row could not be read.
  column: number | null;
  count: number;
  /// Line numbers of the first few; only for broken quotes.
  lines: number[];
  /// Row (from 0) of the first one in the unfiltered file.
  row: number | null;
  /// The first one.
  example: string;
}

export interface Diagnosis {
  findings: Finding[];
  /// False when it took too long and some columns weren't looked at.
  complete: boolean;
}

export interface DataRange {
  rows: string[][];
  totalRows: number;
  /// The generation of the view these rows came from; a response that
  /// doesn't match the generation asked for should be silently discarded
  /// (see docs/SEARCH_ARCHITECTURE.md §2-3 — not an error, just a stale
  /// scroll/apply race).
  generation: number;
  /// Original file row number per returned row, when the current view still
  /// carries one; `null` for e.g. an aggregation result.
  rowIds: number[] | null;
}

export interface SearchHit {
  row: number;
  column: number;
}

export interface SearchOptions {
  regex: boolean;
  /// Full-width and half-width, hiragana and katakana are the same.
  loose: boolean;
}

export interface SearchResponse {
  hits: SearchHit[];
  totalCount: number;
  truncated: boolean;
  generation: number;
}

export interface AppState {
  tabs: CsvTab[];
  activeTabId: string | null;
  errorMessage: string | null;
}

export type AppAction =
  | { type: "TAB_ADD"; payload: CsvTab }
  | { type: "TAB_CLOSE"; payload: { tabId: string } }
  | { type: "TAB_SWITCH"; payload: { tabId: string } }
  /// `view` is the result of the queries applied again after a reload.
  | {
      type: "TAB_METADATA_LOADED";
      payload: { tabId: string; metadata: FileMetadata; view?: QueryOutcome };
    }
  /// `metadata` tells which load of the tab was checked.
  | {
      type: "TAB_DIAGNOSED";
      payload: { tabId: string; metadata: FileMetadata; diagnosis: Diagnosis };
    }
  | { type: "TAB_SCROLL_SAVE"; payload: { tabId: string; offset: number } }
  | { type: "SEARCH_OPEN"; payload: { tabId: string } }
  | { type: "SEARCH_CLOSE"; payload: { tabId: string } }
  | {
      type: "SEARCH_UPDATE";
      payload: {
        tabId: string;
        query: string;
        hits: SearchHit[];
        truncated: boolean;
        /// Of the view that was searched: ignored when the tab has another.
        generation?: number;
        error?: string;
      };
    }
  | { type: "SEARCH_OPTIONS_SET"; payload: { tabId: string; options: SearchOptions } }
  | { type: "SEARCH_NAVIGATE"; payload: { tabId: string; index: number } }
  | { type: "SEARCH_MODE_SET"; payload: { tabId: string; mode: QueryMode } }
  | {
      type: "QUERY_DRAFT_SET";
      payload: { tabId: string; mode: "where" | "sql"; draft: string };
    }
  /// A filter chosen from a menu: shows its condition in the search bar.
  | { type: "FILTER_CHOSEN"; payload: { tabId: string; predicate: string } }
  | { type: "QUERY_PREVIEW_UPDATE"; payload: { tabId: string; preview: PreviewState } }
  | { type: "QUERY_PREVIEW_ERROR"; payload: { tabId: string; message: string } }
  | { type: "QUERY_RUN_START"; payload: { tabId: string } }
  | {
      type: "QUERY_RUN_SUCCESS";
      payload: { tabId: string; request: QueryRequest; outcome: QueryOutcome };
    }
  | { type: "QUERY_RUN_ERROR"; payload: { tabId: string; message: string } }
  | { type: "QUERY_CLEAR"; payload: { tabId: string; outcome: QueryOutcome } }
  | {
      type: "COLUMN_LAYOUT_SET";
      payload: { tabId: string; columns: string[]; layout: ColumnLayout };
    }
  | { type: "SORT_SET"; payload: { tabId: string; sort: SortSpec[] } }
  | { type: "SORT_FAILED"; payload: { tabId: string } }
  | { type: "QUERY_STATUS_CLEAR"; payload: { tabId: string } }
  | { type: "HISTORY_PUSH"; payload: { tabId: string; mode: "where" | "sql"; entry: string } }
  | { type: "SET_ERROR"; payload: string }
  | { type: "CLEAR_ERROR" }
  | { type: "TAB_ERROR_SET"; payload: { tabId: string; message: string } }
  | { type: "TAB_ERROR_CLEAR"; payload: { tabId: string } }
  /// `keepView` when the same view is going to be shown again.
  | {
      type: "TAB_RELOAD_START";
      payload: { tabId: string; options: ReadOptions; keepView?: boolean };
    }
  /// Puts back the tab as it was: the backend still has its old session.
  | { type: "TAB_RELOAD_FAILED"; payload: CsvTab }
  | { type: "NOTICE_DISMISS"; payload: { tabId: string; notice: Notice } };
