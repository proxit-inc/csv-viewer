# Architecture

CSV Viewer is a macOS desktop app built with Tauri 2 (Rust backend) and React 19 (TypeScript frontend). It is a **read-only** viewer: viewing, text search, column sort, and `where`/`sql` querying — nothing ever writes back to the file; exporting goes to a new one. All data processing happens in Rust; the frontend never reads files directly.

> **Which document to read**
>
> | Document | Role |
> |---|---|
> | `docs/ARCHITECTURE.md` (this file) | Concise English overview of the system **as implemented today**. Start here. |
> | [`docs/SEARCH_ARCHITECTURE.md`](SEARCH_ARCHITECTURE.md) | Japanese design document for the view pipeline (`where`/`sql` query modes, `csv_result`, `generation`, the SQL security boundary). Written as a proposal; now implemented. The authority on *why* the query layer is shaped the way it is. |
> | `CLAUDE.md` (repo root) | Agent-facing guidance. Mirrors this file's content plus build/lint/test commands. |

## System Boundary

```
Frontend (React/TS)  ←→  Tauri IPC (invoke)  ←→  Backend (Rust/DuckDB)
```

## Backend State Model

Each tab owns an independent DuckDB **in-memory** connection plus the view state describing what the grid is currently reading. State lives in `src-tauri/src/state.rs`:

```
DuckDBState {
    tabs: Mutex<HashMap<String, Arc<TabSession>>>
        "tab-1" → Arc<TabSession>  (sales.csv loaded)
        "tab-2" → Arc<TabSession>  (customers.csv loaded)
}
```

`DuckDBState::session()` locks the map, clones the `Arc<TabSession>`, and drops the map lock — so a command can then hold that tab's own connection lock without also holding the (unrelated) tabs-map lock.

`TabSession` holds:

| Field | Purpose |
|---|---|
| `conn: Arc<Mutex<Connection>>` | The tab's DuckDB connection |
| `interrupt_handle: Arc<InterruptHandle>` | Taken at load, so the timeout watchdog can interrupt a query, and a preview can see that the connection is busy, without waiting for the connection lock |
| `result: Mutex<Option<ResultView>>` | The materialized `csv_result` table from the last applied `where`/`sql` query (`table`, `total_rows`, `src_row_id_col`). `None` means the grid reads `csv_data` directly |
| `generation: AtomicU64` | Bumped by every `apply_query`/`clear_query`, echoed back in `DataRange` so the frontend can discard responses for a superseded view |
| `base_total_rows` / `base_columns` | Captured at load; used by `clear_query` and by `apply_query`'s post-execution check that the query didn't mutate `csv_data` |

`TabSession::current_view()` returns `(table, generation, source_row_id_column)` — the single source of truth every command uses to know what to read. When a tab closes, its entry is removed, the connection is dropped, and memory is freed immediately.

## IPC Commands

Sixteen commands, registered in `src-tauri/src/lib.rs`, implemented under `src-tauri/src/commands/`.

| Command | Signature | Purpose |
|---|---|---|
| `open_csv_file` | `(path, tab_id, options?) → FileMetadata` | Detect encoding/delimiter, unless `ReadOptions` set them (it also has `header` and `firstLine`) → load into DuckDB → lock the connection down (`enable_external_access=false`, `lock_configuration=true`) → return metadata including `encoding_confident` |
| `get_csv_data_range` | `(tab_id, start_row, end_row, generation) → DataRange` | Page the tab's *current view* (`csv_data` or `csv_result`), ordered by that view's ordinal column. Returns rows, the current `generation`, and the original `row_ids` when the view still carries them |
| `copy_cells` | `(tab_id, request) → String` | Build the selected cells of the current view as clipboard text: TSV with or without headers, or a Markdown table. Capped at 1,000,000 cells. A stale `generation` is an error here, because row and column numbers mean something else in another view |
| `export_csv` | `(tab_id, request, on_progress) → ExportOutcome` | Write the current view to a new CSV/TSV file in the requested encoding, quoting, line ending, column range and rows per file, reporting progress over a channel. Reads 10,000 rows at a time so that the connection stays free, writes to temporary files and renames them at the end. Refuses a file that is open in a tab. Characters Shift_JIS doesn't have are reported (`unmappable`) and nothing is written, unless `replaceUnmappable` is set |
| `cancel_export` | `() → ()` | Stop the running export; there is only ever one, as its dialog is modal |
| `search_csv` | `(tab_id, query, options) → SearchResponse` | Text search over the current view in a single `UNION ALL` statement, capped at 10,000 hits; returns `(row, column)` hits for highlighting. With `regex` or `loose`, the cells are compared in Rust, 10,000 rows at a time |
| `count_values` | `(tab_id, column) → ColumnValues` | The 200 most frequent values of a column in the current view, with row counts and the number of different values. 5 s timeout. Empty and NULL count as one value, `""`, as they look the same in the grid |
| `apply_query` | `(tab_id, request) → QueryOutcome` | Run a `where` predicate (+ optional sort) or a `sql` SELECT against the current view, materialize it as `csv_result` via CTAS, bump `generation` |
| `preview_query` | `(tab_id, request, request_id) → QueryPreview` | The same query run read-only (`SELECT … LIMIT 100` inside a rolled-back transaction) to feed the live preview panel |
| `clear_query` | `(tab_id) → QueryOutcome` | Drop `csv_result`, revert the view to `csv_data`, bump `generation` |
| `take_pending_files` | `() → Vec<String>` | Hand over the files the OS or the Open Recent menu asked to open. The backend emits `open-files` when there are any; the frontend also asks once on start, because a double-click in Finder that starts the app arrives before the page can listen |
| `get_default_encoding`, `set_default_encoding` | `() → Option<String>`, `(encoding?) → ()` | The encoding for files whose detection is in doubt, kept in `settings.json` |
| `diagnose` | `(tab_id) → Diagnosis` | Look through `csv_data` for quotes that are not closed, unreadable characters, and values that Excel can change on opening the file. Called after the file is shown; runs on a connection of its own (10 s timeout, after which it returns what it has) |
| `get_recent_files` | `() → Vec<String>` | Paths of the last 10 opened files. The backend emits `recent-files` when the list changes |
| `close_tab` | `(tab_id) → ()` | Drop the `TabSession` (and its connection), free memory |

**Sync vs. async.** A synchronous command runs on the main thread and freezes the window until it is done, so every command that loads a file or waits for a tab's connection is `async` and does its work on `spawn_blocking` — also `get_csv_data_range` and `clear_query`, which are fast but wait for a running query. DuckDB's `Connection` is `Send` (it is `!Sync`, which the `Arc<Mutex<_>>` already handles), which is what allows this. Files load one at a time; `DuckDBState::finish_load` drops the data of a tab that was closed or reloaded meanwhile, and the command fails with `tabNotFound`, which the frontend ignores. `apply_query`/`preview_query` are guarded by a `std::thread` + `Condvar` watchdog that calls `InterruptHandle::interrupt()` on timeout (10 s apply / 2 s preview).

**Stale generations are not errors.** A request carrying an outdated `generation` is served normally; the response always reflects the tab's current view and the frontend silently discards a mismatch. Returning an error here would trigger AG-Grid's retry path for what is just an ordinary scroll-vs-apply race.

**Error shapes.** Every command is rejected with `CommandError`: `CsvError` as `{ code, …fields, message }`. The frontend shows it with `errorText(err)`, in the user's language where `src/i18n/ja.ts` has a text for the `code`, otherwise the English `message`. For `get_csv_data_range`, any code but `tabNotFound` (an ordinary close/switch race) drives the tab's ⚠ icon.

**SQL safety.** Every user-authored SQL string must pass through `sql::validate::assert_single_statement` plus `sql::wrap_ctas`/`wrap_select`. `Connection::prepare()` alone is *not* a security boundary: it executes all but the last statement of a multi-statement input. See [`SEARCH_ARCHITECTURE.md`](SEARCH_ARCHITECTURE.md) §4.

## File Loading Pipeline

```
User selects file (dialog or drag-and-drop)
  → chardetng + encoding_rs      detect encoding (UTF-8 / Shift_JIS / EUC-JP; BOM short-circuits;
                                 Shift_JIS of the Mac if Windows' doesn't fit: csv/mac_japanese.rs),
                                 or use the encoding the user chose. In doubt: the default encoding
  → from_line()                  cut off the lines above `firstLine`, if set
  → detect_delimiter()           hand-rolled scoring over the first 8 KB (, / \t / ;).
                                 No `csv` crate is used — see csv/delimiter.rs
  → escape_broken_quotes()       quotes that are not closed become a part of their value; left in, one
                                 can make DuckDB read the whole file as if quotes meant nothing
  → UTF-8 temp file              only when the source is not UTF-8 or was changed: DuckDB's reader assumes UTF-8,
                                 so the decoded text is written out and loaded from there
  → DuckDB read_csv_auto()       CREATE TABLE csv_data AS SELECT (row_number() OVER () - 1)
                                 AS __row_id, * FROM read_csv_auto(…, all_varchar=true)
  → skipped rows                 rows that don't fit the columns are left out (ignore_errors);
                                 their count and first line numbers come from DuckDB's reject tables
  → connection lockdown          SET enable_external_access=false; SET lock_configuration=true;
  → return FileMetadata          (row_count, col_count, headers, encoding, encoding_confident, delimiter,
                                 skipped_rows, skipped_lines)
```

`__row_id` is a stable ordinal materialized once at load time, giving `get_csv_data_range` and `search_csv` a shared row identity to `ORDER BY` — DuckDB does not guarantee scan order is consistent across separate queries.

## View Pipeline

`where`/`sql` queries are **not** appended to `get_csv_data_range`'s SQL. Instead:

```
apply_query  → CREATE OR REPLACE TABLE csv_result AS <wrapped user query>  (capped at 1M rows)
             → TabSession.result = Some(ResultView), generation += 1
every read   → TabSession::current_view() → csv_result
clear_query  → drop csv_result, result = None, generation += 1 → back to csv_data
```

- A `where` apply is rewritten against the *current* view, so filters chain automatically.
- A `sql` apply passes the user's statement through verbatim, so it chains only if it names `csv_result` itself.
- Each table carries its own ordinal column (`__row_id` for `csv_data`, `__view_row_id` for `csv_result`, plus `__src_row_id` when the original file row number survives the query), so the `#` column keeps showing real file row numbers whenever the view preserves row identity. A sorted `csv_result` also carries `__unsorted_row_id`, the order that clearing the sort restores.
- Text search (⌘F) does not go through this pipeline — it highlights hits within whatever view is current.

**Sort** composes with the pipeline rather than bypassing it: a header click dispatches `SORT_SET` and re-runs `apply_query` with the no-op predicate `1=1` plus the new sort, on top of the current view. Because every column is loaded as `VARCHAR` (`all_varchar=true`), a column whose values all parse as numbers is ordered by `TRY_CAST(… AS DOUBLE) … NULLS LAST` rather than lexicographically.

## Virtual Scrolling

AG-Grid's **Infinite Row Model** drives all data fetching. `src/components/DataGrid/datasource.ts` implements `IDatasource`, calling `get_csv_data_range` on each scroll event. The frontend never holds the full dataset in memory.

```
User scrolls
  → AG-Grid IDatasource.getRows({ startRow, endRow })
  → invoke("get_csv_data_range", { tabId, startRow, endRow, generation })
  → Rust: read the tab's current view, ORDER BY its ordinal column, LIMIT n OFFSET m
  → response's generation matches? render : discard
```

`DataGrid` is keyed on `` `${activeTab.id}:${activeTab.generation}` ``, so the grid instance is recreated on a tab switch *and* on every view change (apply/clear) — column defs, block cache, and scroll position all reset together.

## Frontend State

Global state is managed with `useReducer` (Redux-like) in `src/store/appReducer.ts`. Hooks dispatch actions — no prop drilling.

Global `AppState` is deliberately small — `tabs`, `activeTabId`, `errorMessage`. Everything search/query related is **per tab** on `CsvTab` (`isSearchOpen`, `searchMode`, `queryDrafts.{where,sql}`, `queryStatus`, `resultView`, `preview`, `sort`, `queryHistory`, `generation`, `connectionError`, `readOptions`, `dismissedNotices`), so switching tabs never leaks one tab's search state onto another.

Tab lifecycle logic lives **in the reducer itself** (`TAB_ADD` / `TAB_CLOSE` / `TAB_SWITCH`), wired up in `App.tsx`.

| Hook | Responsibility |
|---|---|
| `useFileOpen` | Opening a file (dialog or given path) and reload with other `ReadOptions`; the drop listener is in `App.tsx` |
| `useSearch` | Runs `search_csv` and stores the hits |
| `useQuery` | `apply_query` / `preview_query` / `clear_query` orchestration |
| `useKeyboardShortcuts` | Global keyboard event handling (⌘O, ⌘F, ⌘⇧F, ⌘W, ⌘1–9) |
| `useDebounce` | Shared debounce used by search and live preview |

## Error Handling

| Situation | What the user sees |
|---|---|
| File cannot be opened | Dismissible banner (`SET_ERROR`), and the tab closes |
| Encoding detection is uncertain | `EncodingNotice`, with a "Reopen as" picker |
| Rows that don't fit the columns, and what `diagnose` finds | `DiagnosisNotice`: one bar for everything, with the details under it |
| More than 1,000,000 rows | `LargeFileNotice`; the file stays usable |
| Search or Reset fails | Dismissible banner (`SET_ERROR`) |
| Query fails to apply | Inline message under the editor (`queryStatus`), cleared by the next edit |
| Preview fails | Message above the last successful preview (`preview.error`) |
| The tab's DuckDB session is unusable | ⚠ icon on the tab (`connectionError`), set only by `get_csv_data_range` |

## Directory Layout

```
src/                                   # React frontend
├── App.tsx                            # root, global state wiring
├── components/
│   ├── Toolbar.tsx                    # Open / Search / Filter / Clear-sort / Details / Export
│   ├── TabBar/{TabBar,Tab}.tsx
│   ├── FileInfoBar.tsx
│   ├── NoticeBar.tsx                  # shared notice-strip shell
│   ├── EncodingNotice.tsx             # manual encoding re-load when detection was unsure
│   ├── LargeFileNotice.tsx            # > 1M rows warning
│   ├── DiagnosisNotice.tsx            # skipped rows, broken quotes, values Excel could change
│   ├── SearchBar.tsx                  # text/where/sql mode switch, shown only when ⌘F active
│   ├── SqlEditor.tsx                  # CodeMirror 6, lazy-loaded on first sql-mode open
│   ├── QueryPreviewPanel.tsx          # ≤100-row live preview under the editor
│   ├── ResultBar.tsx                  # "csv_data (100,000 rows)" → "… → filtered (n rows)" + Reset
│   ├── CopyButton.tsx
│   ├── ContextMenu.tsx
│   ├── Dialog.tsx                     # modal dialog shell and its form parts
│   ├── ReadOptionsDialog.tsx          # encoding, delimiter, header, first line → reload
│   ├── ExportDialog.tsx               # options → progress → result of an export
│   ├── DataGrid/{DataGrid.tsx,datasource.ts,useCellSelection.ts,copyCells.ts,filterPredicate.ts,formatValue.ts,ValuesMenu.tsx,RowDetail.tsx}
│   ├── EmptyState.tsx
│   ├── LoadingState.tsx               # shown while a tab's file loads
│   ├── ErrorBoundary.tsx              # catches render errors
│   └── StatusBar.tsx
├── hooks/{useFileOpen,useOpenRequests,useRecentFiles,useSearch,useQuery,useKeyboardShortcuts,useDebounce}.ts
├── store/appReducer.ts
└── types/index.ts

src-tauri/src/                         # Rust backend
├── main.rs / lib.rs                   # command registration
├── settings.rs                        # settings.json in the app config folder (recent files)
├── state.rs                           # DuckDBState → per-tab TabSession (conn, ResultView, generation)
├── types.rs                           # FileMetadata, DataRange, QueryRequest/Outcome, CsvError, CommandError
├── commands/
│   ├── {mod,file,data,copy,export,kind,search,search_scan,values}.rs
│   ├── open.rs                        # files opened from Finder/Dock, recent files
│   ├── query.rs                       # apply_query / preview_query / clear_query + timeout watchdog
│   └── view.rs                        # csv_data / csv_result table + internal column-name rules
├── sql/{mod,validate,wrap}.rs         # single-statement gate + CTAS/SELECT wrapping
└── csv/{mod,encoding,mac_japanese,delimiter,quotes}.rs
```

The window uses macOS's `titleBarStyle: "Transparent"` (set in `src-tauri/tauri.conf.json`), so the system draws the traffic lights over the app's own chrome.

## Key Dependencies & Constraints

- **DuckDB** via the `duckdb` crate, pinned to 1.x with the `bundled` feature. `read_csv_auto` handles the initial load; every column is `VARCHAR`.
- **Encoding detection** with `chardetng` + `encoding_rs`, run *before* handing anything to DuckDB.
- **No `csv` crate** — delimiter detection is a hand-rolled scorer in `csv/delimiter.rs`.
- **Tauri v2 import paths**: `invoke` from `@tauri-apps/api/core`, `open` dialog from `@tauri-apps/plugin-dialog` (both differ from v1).
- **Reference implementation**: [Duckling](https://github.com/l1xnan/duckling) for Tauri + DuckDB IPC patterns (Parquet, DB connections, and the schema browser are deliberately omitted).

## Performance Targets

| Metric | Target |
|---|---|
| File load (100k rows) | < 3 s |
| Initial render | < 1 s |
| Scroll FPS | 60 fps |
| Memory (100k rows) | < 200 MB |
| App startup | < 2 s |

macOS 11 (Big Sur)+ — pinned explicitly as `bundle.macOS.minimumSystemVersion` in `tauri.conf.json`, since Tauri's own default is 10.13 — Universal Binary (x86_64 + arm64), no network calls. WKWebView uses whatever WebKit the OS has installed rather than a bundled engine, so the real floor is Safari 16.4+ (required by TailwindCSS v4); it shipped to Big Sur in the March 2023 OS updates, so macOS 11 stays accurate for a patched system.
