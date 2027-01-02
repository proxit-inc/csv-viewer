# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

macOS desktop app for viewing large CSV files (100k rows) across multiple tabs. Read-only: viewing, text search, column sort, and `where`/`sql` querying — nothing ever writes back to the file; exporting goes to a new one. Built with Tauri 2 (Rust backend) + React 19 (TypeScript frontend).

## Commands

### Development & Build

```bash
pnpm tauri dev                                              # dev server with HMR
pnpm tauri build                                            # native arch (Apple Silicon or Intel)
# Universal Binary (arm64 + x86_64) cannot be built locally via CLI due to a Tauri limitation.
# Push a version tag (e.g. v1.0.0) to trigger the release CI, which uses tauri-action to produce the Universal Binary.
```

### Lint & Format

```bash
pnpm lint           # oxlint (JS/TS linter)
pnpm lint:fix       # oxlint --fix
pnpm fmt            # oxfmt (JS/TS formatter)
pnpm fmt:check      # oxfmt --check
# cargo commands run in src-tauri/
cargo fmt           # Rust formatter
cargo clippy        # Rust linter
```

### Testing

```bash
cargo test                   # Rust unit tests (encoding, delimiter detection, IPC commands, queries)
pnpm test                    # frontend unit tests (vitest: appReducer, hooks, components, datasource)
python generate_test_data.py # generate test-data/ CSV fixtures (100k rows UTF-8, Shift_JIS, TSV)
cargo test -- --ignored      # opt-in timing checks: the 100k-row load budget + search micro-benches
```

```bash
pnpm e2e:build   # build the app with the E2E plugins (rerun after any app change)
pnpm e2e         # drive the real app with WebdriverIO (macOS, local only)
```

`pnpm e2e` tests the binary at `src-tauri/target/debug/csv-viewer`, which
`cargo test`/`tauri dev` overwrite with one that has no WebDriver server, so
rebuild if the session fails to start. Needs Node 24.22.1+ (24.x) or 26.12.1+.
The plugins come from the `e2e` cargo feature plus `tauri.e2e.conf.json`, and
must stay out of normal builds. Only the native file
dialog is mocked (plus backend failures in `failures.e2e.ts`). Name
specs `e2e/specs/*.e2e.ts` (vitest would pick up `*.spec.ts`), and assert row
counts on `ResultBar`, since AG-Grid only renders visible rows. When
you add a feature, add a spec and a row in `e2e/README.md`, which maps every
feature to its specs.

Timing-sensitive tests are `#[ignore]`d so a noisy CI runner can't flake the
default suite; run them explicitly (before a release, or when touching the load
path). `loads_100k_rows_within_the_performance_budget` in `commands/file.rs`
asserts the "File load (100k rows) < 3 s" target below.

## Architecture

### System Boundary

Frontend (React/TS) ↔ Tauri IPC ↔ Backend (Rust/DuckDB)

All data processing happens in Rust. The frontend never reads files directly — it calls `invoke()` and receives typed responses.

### Backend State Model

Each tab owns an independent DuckDB in-memory connection plus its current view state, held in `src-tauri/src/state.rs` as `DuckDBState { tabs: Mutex<HashMap<String, Arc<TabSession>>> }` (keyed by `tab_id`). `DuckDBState::session()` locks the map, clones the `Arc<TabSession>`, and drops the map lock so a command can hold the tab's own connection lock without holding the (unrelated) map lock.

`TabSession` holds:
- `conn: Arc<Mutex<Connection>>`
- `interrupt_handle: Arc<InterruptHandle>` — taken at load, so the timeout watchdog and a `busy` preview never wait for the connection lock
- `result: Mutex<Option<ResultView>>` — the materialized `csv_result` table from the last applied `where`/`sql` query (`table`, `total_rows`, `src_row_id_col`); `None` means the grid reads `csv_data` directly
- `generation: AtomicU64` — bumped by every `apply_query`/`clear_query`; echoed in `DataRange` so the frontend can discard responses for a superseded view
- `base_total_rows` / `base_columns` — captured at load, used by `clear_query` and by `apply_query`'s post-execution check that the query didn't mutate `csv_data`

`TabSession::current_view()` returns `(table, generation, source_row_id_column)` — the single source of truth every command uses to know what to read. When a tab closes, its entry is removed, the connection is dropped, and memory is freed.

### IPC Commands (`src-tauri/src/commands/`)

| Command | Purpose |
|---|---|
| `open_csv_file(path, tab_id, options?)` | Detect encoding/delimiter, unless `ReadOptions` set them (it also has `header` and `firstLine`; the lines above are cut off before anything else looks at the text). Where the detection is in doubt, the default encoding from `settings.json` is used → load into DuckDB → lock the connection down (`enable_external_access=false`, `lock_configuration=true`) → return `FileMetadata` (including `encoding_confident`) |
| `get_csv_data_range(tab_id, start_row, end_row, generation)` | Page the tab's *current view* (`csv_data` or `csv_result`) ordered by its ordinal column → return `DataRange` (rows, `generation`, original `row_ids` when the view still carries them). A stale request `generation` is ignored, not an error — the frontend discards mismatched responses. Its error drives the tab's ⚠ icon, except for `tabNotFound` (an ordinary close/switch race) |
| `find_row(tab_id, row_number)` | Position in the current view of the row with this number in the `#` column, or null |
| `copy_cells(tab_id, request)` | Build the selected cells of the current view as clipboard text (TSV with or without headers, or a Markdown table; capped at 1,000,000 cells). Unlike paging, a stale `generation` is an error, because row and column numbers mean something else in another view |
| `export_csv(tab_id, request, on_progress)` | Write the current view to a new CSV/TSV file in the requested encoding, quoting, line ending, column range and rows per file, reporting progress over a channel. Reads 10,000 rows at a time so that the connection stays free, writes to temporary files and renames them at the end. Refuses a file that is open in a tab. Characters Shift_JIS doesn't have are reported (`unmappable`) and nothing is written, unless `replaceUnmappable` is set |
| `cancel_export()` | Stop the running export; there is only ever one, as its dialog is modal |
| `search_csv(tab_id, query, options, hidden?)` | Text search over the current view, without the hidden columns (capped at 10,000 hits) → return `SearchResponse`, with the `generation` it searched. A plain search is one `LIKE` statement, 6 times faster than `regex` and `loose` (full/half width and kana are the same), which compare the cells in Rust (`search_scan.rs`), 10,000 rows at a time so that the connection stays free, and end when the tab gets a newer search |
| `count_values(tab_id, column)` | The 200 most frequent values of a column in the current view, with row counts and the number of different values (5 s timeout). Empty and NULL count as one value, `""` |
| `column_stats(tab_id, column)` | Rows, empty cells, different values, smallest, largest and the 10 most frequent values of a column in the current view; sum and average when all its values are numbers (5 s timeout) |
| `selection_stats(tab_id, request)` | Cells, cells with a value, numbers and their sum in the selected range, for the status bar. A stale `generation` is an error, as for `copy_cells` |
| `diagnose(tab_id)` | Look through `csv_data` for quotes that are not closed (found by `csv/quotes.rs` at load), unreadable characters, and values that Excel can change on opening the file. Called after the file is shown; runs on a connection of its own, with a 10 s timeout after which it returns what it has |
| `apply_query(tab_id, request)` | Run a `where` predicate (+ optional sort) or a `sql` SELECT against the current view, materialize it as `csv_result` via CTAS, bump `generation` → return `QueryOutcome` |
| `preview_query(tab_id, request, request_id)` | Same query, run read-only (`SELECT … LIMIT 100` inside a rolled-back transaction) for the live preview panel → return `QueryPreview` |
| `clear_query(tab_id)` | Drop `csv_result`, revert the view to `csv_data`, bump `generation` |
| `take_pending_files()` | Hand over the files the OS or the Open Recent menu asked to open. The backend emits `open-files` when there are any; the frontend also asks once on start, because a double-click in Finder that starts the app arrives before the page can listen |
| `show_in_finder(path)` | Open the file's folder in Finder with the file selected (`open -R`) |
| `get_default_encoding()` / `set_default_encoding(encoding)` | The encoding for files whose detection is in doubt, kept in `settings.json` |
| `get_language()` / `set_language(language)` | `"en"` or `"ja"`: the one in `settings.json`, otherwise the first of the macOS languages that the app has. The backend emits `language-changed` |
| `set_appearance(appearance)` / `set_zoom(zoom)` | `"light"`, `"dark"` or null for the one of macOS; `"in"`, `"out"` or `"reset"`. Both are kept in `settings.json` and applied before the window shows |
| `get_show_invisibles()` / `set_show_invisibles(show)` | View > Show Invisible Characters, kept in `settings.json`: the grid marks spaces at the ends of values, tabs, full-width spaces and zero-width or control characters (`splitInvisibles` in `formatValue.ts`). The backend emits `show-invisibles` |
| `get_recent_files()` | Paths of the last 10 opened files. The backend emits `recent-files` when the list changes |
| `take_last_tabs()` / `set_open_tabs(tabs)` | The files of the last run that still exist, the one in front, and those that are gone, handed over once per run; empty when File > Reopen Tabs at Launch is off. The frontend saves the loaded tabs on every change, so a file that crashes the app while loading isn't opened again. The window's size and place are kept by `window.rs` |
| `close_tab(tab_id)` | Drop the `TabSession` (and its connection), free memory |

`apply_query`/`preview_query` are `async` and run the blocking DB work on `spawn_blocking` with a watchdog that calls `InterruptHandle::interrupt()` on timeout (10 s apply / 2 s preview). Every user-authored SQL string must pass through `sql::validate::assert_single_statement` + `sql::wrap_ctas`/`wrap_select` — `Connection::prepare()` alone is *not* a security boundary (it executes all but the last statement of a multi-statement input).

### Virtual Scrolling

AG-Grid Infinite Row Model drives all data fetching. `src/components/DataGrid/datasource.ts` implements `IDatasource`, calling `get_csv_data_range` on each scroll event. The frontend never holds the full dataset.

### Frontend State

`src/store/appReducer.ts` uses `useReducer` (Redux-like). Global `AppState` is only `tabs`, `activeTabId`, `errorMessage` — everything search/query related is **per tab** on `CsvTab` (`isSearchOpen`, `searchMode`, `queryDrafts.{where,sql}`, `queryStatus`, `resultView`, `preview`, `sort`, `appliedQueries`, `queryHistory`, `generation`), so switching tabs never leaks one tab's search state onto another. Tab lifecycle logic lives in the reducer itself (`TAB_ADD`/`TAB_CLOSE`/`TAB_SWITCH`) wired up in `App.tsx`. The hooks (`useFileOpen`, `useSearch`, `useQuery`, `useKeyboardShortcuts`, `useDebounce`) dispatch actions — no prop drilling. Backend command failures surface via the `SET_ERROR`/`CLEAR_ERROR` actions that set `state.errorMessage`; query failures instead land in the active tab's `queryStatus` (cleared automatically on the next `QUERY_DRAFT_SET`).

### Languages

`README_ja.md` is the Japanese `README.md`: change both together, with the button names as in `ja.ts`.

The site (`site/`, plain HTML without a build, published by `pages.yml` on a push to main) has the same page in `site/ja/` and `site/en/`: change both together. It loads nothing from other hosts and has no analytics.

Every text of the window is in `src/i18n/en.ts`, and `ja.ts` has the same keys (`tsc` fails on a missing one). Components read them with `useText()`, other code with `text()`; never write a text into a component. A failed command is rejected with `CsvError` (`types.rs`) as `{ code, …fields, message }`: `message` is the English text, and `ja.ts` has a text per `code` (add the variant to `i18n/backendError.ts` too). Show it with `errorText(err)`. What DuckDB and the system say stays in English. The menu bar (`menu.rs`) has its texts in Rust and is built again when the language changes. Unit tests and E2E specs run in English (`e2e/language.ts`).

### Colors

Every color is a variable in `src/index.css`, with a second value for the dark mode (`prefers-color-scheme`); never write a color into a component. `appearance.rs` has a copy of `--col-surface` for the title bar. E2E specs run in the light mode (`e2e/app.ts`), and `Y01` measures the contrast of every text in the dark one.

### Frontend Directory Layout

```
src/
├── App.tsx                        # root, global state wiring
├── components/
│   ├── Toolbar.tsx
│   ├── TabBar/{TabBar,Tab}.tsx
│   ├── FileInfoBar.tsx
│   ├── NoticeBar.tsx              # shared warning/error banner shell (tone + dismiss)
│   ├── EncodingNotice.tsx         # low-confidence encoding warning + "Reopen as" picker
│   ├── LargeFileNotice.tsx        # large-row-count warning + Close file
│   ├── DiagnosisNotice.tsx        # skipped rows, broken quotes, values Excel could change
│   ├── SearchBar.tsx              # text/where/sql mode switch, shown only when ⌘F active
│   ├── SqlEditor.tsx              # CodeMirror 6, lazy-loaded on first sql-mode open
│   ├── QueryPreviewPanel.tsx      # ≤100-row live preview under the editor
│   ├── ResultBar.tsx              # "csv_data (100,000 rows)" → "… → filtered (n rows)" + Reset
│   ├── CopyButton.tsx
│   ├── ContextMenu.tsx
│   ├── Dialog.tsx                 # modal dialog shell and its form parts
│   ├── ReadOptionsDialog.tsx      # encoding, delimiter, header, first line → reload
│   ├── HiddenColumns.tsx          # "2 hidden columns" in the ResultBar, with a menu
│   ├── GoToDialog.tsx             # row number and column name → scroll there
│   ├── ExportDialog.tsx           # options → progress → result of an export
│   ├── DataGrid/{DataGrid.tsx,InvisiblesCell.tsx,datasource.ts,useCellSelection.ts,copyCells.ts,filterPredicate.ts,formatValue.ts,ValuesMenu.tsx,ColumnStats.tsx,RowDetail.tsx}
│   ├── EmptyState.tsx
│   ├── LoadingState.tsx           # shown while a tab's file loads
│   ├── ErrorBoundary.tsx          # catches render errors
│   └── StatusBar.tsx
├── hooks/{useFileOpen,useLastTabs,useMenuEvent,useOpenRequests,useRecentFiles,useSearch,useSelectionStats,useShowInvisibles,useQuery,useKeyboardShortcuts,useDebounce}.ts
├── store/appReducer.ts
├── columnLayout.ts                # pinned and hidden columns of a tab
├── i18n/{index,en,ja,backendError}.ts  # texts of the window, useText(), errorText()
└── types/index.ts
```

### Backend Directory Layout

```
src-tauri/src/
├── main.rs / lib.rs
├── language.rs      # language of the app: settings, otherwise macOS
├── appearance.rs    # light, dark or as macOS; paints the title bar
├── invisibles.rs    # View > Show Invisible Characters
├── zoom.rs          # size of everything in the window (WKWebView's page zoom)
├── menu.rs          # menu bar, with Open Recent, Reload File and Language
├── settings.rs      # settings.json in the app config folder (recent files, default encoding, language, open tabs, window)
├── window.rs        # size and place of the window between runs
├── state.rs         # DuckDBState → per-tab TabSession (conn, ResultView, generation)
├── types.rs         # FileMetadata, DataRange, QueryRequest/Outcome, CsvError, etc.
├── commands/
│   ├── {mod,file,data,copy,diagnose,export,kind,search,search_scan,stats,values}.rs
│   ├── open.rs      # files opened from Finder/Dock, recent files
│   ├── tabs.rs      # tabs of the last run
│   ├── query.rs     # apply_query / preview_query / clear_query + timeout watchdog
│   └── view.rs      # csv_data / csv_result table + internal column-name rules
├── sql/{mod,validate,wrap}.rs   # single-statement gate + CTAS/SELECT wrapping
└── csv/{mod,encoding,mac_japanese,delimiter,quotes}.rs
```

## Key Technical Decisions

- **DuckDB `read_csv_auto`** (from the `duckdb` crate, pinned to 1.x with the `bundled` feature) is used for initial load. Encoding is detected *before* passing to DuckDB — `chardetng`/`encoding_rs` in `csv/encoding.rs` — and the delimiter is chosen by a hand-rolled `detect_delimiter` in `csv/delimiter.rs` (there is no `csv` crate dependency). At load time a `__row_id` ordinal column is materialized so `get_csv_data_range` and `search_csv` share a stable row identity to `ORDER BY`.
- **Reference implementation**: [Duckling](https://github.com/l1xnan/duckling) is the primary reference for Tauri + DuckDB IPC patterns. Strip out Parquet, DB connections, and the schema browser (the search bar's `sql` mode already covers that need) — keep DuckDB connection management, `read_csv_auto` usage, encoding detection, and the AG-Grid datasource pattern.
- **View pipeline**: `where`/`sql` queries are not appended to `get_csv_data_range`'s SQL — `apply_query` materializes `csv_result` (`CREATE OR REPLACE TABLE`, capped at `sql::MAX_RESULT_ROWS` = 1M) and every subsequent read goes through `TabSession::current_view()`. A `where` apply is rewritten against the *current* view, so filters chain automatically; a `sql` apply passes the user's statement through verbatim, so it chains only if it names `csv_result` itself. `clear_query` drops back to `csv_data`. See `docs/SEARCH_ARCHITECTURE.md` for the full design.
- **Reload** (`⌘R`, File > Reload File): `open_csv_file` replaces the tab's session, then the tab's `appliedQueries` are applied again in order, before the file is shown. If one fails, the whole file is shown with an error. A reload from the reading options starts without them.
- **Sort**: header clicks dispatch `SORT_SET` and re-`apply_query` the current view with `1=1` and the new sort, so sorting composes with an active filter instead of resetting it. `sort` in a `where` request is the complete sort, not a change: a sorted `csv_result` carries `__unsorted_row_id`, and an empty `sort` restores that order. All columns are `VARCHAR` (`all_varchar=true` at load), so `kind.rs` orders a column whose values are all numbers, or all dates with the year first, by their value rather than lexicographically. It also tells the grid which columns to align right (`numericColumns`), from the first 10,000 rows only, as it runs on every load and query. The toolbar's Sort button only *clears* the sort; Filter opens the search bar in `where` mode.
- **Pinned and hidden columns** (`columnLayout.ts`): kept per tab and per list of column names, so a `sql` result with other columns starts plain. They change only the grid: the backend's tables keep all columns in the order of the file. A selection (`CellRange`) counts columns as on screen; `selectedCells()` turns it into the column indexes that `copy_cells`, `selection_stats` and `export_csv` take.
- **Tauri v2 import paths**: `invoke` is from `@tauri-apps/api/core`, `open` dialog is from `@tauri-apps/plugin-dialog` (different from v1).
- **`DataGrid` key prop**: keyed on `` `${activeTab.id}:${activeTab.generation}` `` — forces AG-Grid instance recreation on tab switch *and* on every view change (apply/clear), so column defs, the block cache, and scroll position all reset together.
- **No command may block the main thread**: a sync Tauri command runs there and freezes the window, so everything that loads a file or takes a tab's connection lock is `async` with `spawn_blocking`, also `get_csv_data_range` and `clear_query`, which are fast but wait for a running query. DuckDB's `Connection` is `Send` (it is `!Sync`, which the `Arc<Mutex<_>>` already handles). Files load one at a time; `DuckDBState::finish_load` drops the data of a tab that was closed meanwhile (`tabNotFound`, which the frontend ignores).

## Performance Targets

| Metric | Target |
|---|---|
| File load (100k rows) | < 3 s |
| Initial render | < 1 s |
| Scroll FPS | 60 fps |
| Memory (100k rows) | < 200 MB |
| App startup | < 2 s |

macOS 11 (Big Sur)+ (`bundle.macOS.minimumSystemVersion` in `tauri.conf.json`; Tauri's own default is 10.13), Universal Binary (x86_64 + arm64), no network calls. WKWebView follows the OS-installed WebKit, and TailwindCSS v4 needs Safari 16.4+ — which reached Big Sur in the March 2023 OS updates, so the macOS 11 floor holds as long as the OS is patched.
