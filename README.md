# CSV Viewer

English | [日本語](README_ja.md)

[![Version](https://img.shields.io/github/v/release/proxit-inc/csv-viewer?label=version&color=orange)](https://github.com/proxit-inc/csv-viewer/releases)
[![Platform](https://img.shields.io/badge/platform-macOS%2011%2B-lightgrey)](https://github.com/proxit-inc/csv-viewer/releases)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Open CSV files on your Mac exactly as they are: leading zeros stay, dates stay text, and Shift_JIS is readable. Search, filter and sort 100,000 rows and more — no data ever leaves your machine.

**[Download for macOS](https://github.com/proxit-inc/csv-viewer/releases/latest/download/CSV-Viewer-macOS.dmg)** — free, for Intel and Apple Silicon. macOS blocks the first launch, so see [First launch](#first-launch).

Built with **Tauri 2** + **React 19** + **TypeScript** + **DuckDB**.

![Opening a Shift_JIS CSV file: the Japanese text is readable and the codes keep their leading zeros](docs/assets/open.gif)

### Compared with opening the file in Excel

| In the CSV file | Excel, with its default settings | CSV Viewer |
|---|---|---|
| `00123` | `123` | `00123` |
| `1234567890123456` (16 digits) | `1234567890123450` | `1234567890123456` |
| `1-2` | A date | `1-2` |
| Japanese text in UTF-8 without a BOM | Can be garbled | Readable |
| More than 1,048,576 rows | The rest is left out | All rows |

Newer versions of Excel can turn off some of these conversions. See what Microsoft says about [zeros and large numbers](https://support.microsoft.com/en-us/office/keeping-leading-zeros-and-large-numbers-1bf7b935-36e1-4985-842f-5dfa51f85fe7), [UTF-8](https://support.microsoft.com/en-us/office/opening-csv-utf-8-files-correctly-in-excel-8a935af5-3416-4edd-ba7e-3dfd2bc4a032) and [the row limit](https://support.microsoft.com/en-us/office/excel-specifications-and-limits-1672b34d-7043-467e-8e27-269d656771c3).

---

## Features

- **Multi-tab viewing** — open or drag and drop multiple CSV/TSV files, each with its own independent in-memory DuckDB connection
- **Opens from Finder** — choose CSV Viewer in **Open With**, or drop files on its Dock icon; recent files are listed on the start screen and in **File → Open Recent**
- **Opens from the terminal** — `open -a "CSV Viewer" a.csv b.csv` opens each file in a tab ([more](#opening-from-the-terminal))
- **Large file support** — 100,000 rows load in under 3 seconds; virtual scrolling keeps memory under 200 MB
- **Picks up where you left off** — the window comes back in its last size and place with the files you had open; turn the files off in **File → Reopen Tabs at Launch**
- **Auto-detection** — delimiter (`,` / `\t` / `;`) and encoding (UTF-8, Shift_JIS of Windows and of the Mac, EUC-JP) detected automatically; if the encoding is uncertain, a notice lets you reopen the file with the right one
- **Reading options** — set the encoding, the delimiter (any character), whether there is a header, and the line to start at, for files with title lines above the table
- **Where the file is** — its folder is shown above the table: click it for Finder, or right-click a tab to copy the path
- **Reload** — `⌘R` reads the file again after another app has changed it, and applies the same filter, sort or query to the new rows
- **No silent data loss** — rows that don't fit the columns can't be shown, so a notice tells you how many there are and the line numbers of the first few
- **Data check** — after a file opens, a notice names the columns whose values Excel could change (leading zeros, numbers over 15 digits, values that look like dates or formulas), quotes that aren't closed, and unreadable characters, and takes you to them
- **Go to a row or column** — `⌘L` takes you to a row by its number in the file, filtered or sorted rows included, and to a column by part of its name; `⌘` with an arrow key goes to the first or last row or column
- **Full-text search** — `⌘F` opens an inline search bar with result count, keyboard navigation, and matching cells highlighted directly in the grid; optionally by a regular expression, or whatever the width and the kind of kana
- **Filter with SQL `WHERE`** — type a predicate like `amount::DOUBLE > 1000 AND city LIKE '%Tokyo%'` to narrow the grid to matching rows, with a live preview as you type
- **Filter without SQL** — right-click a cell to keep or exclude the rows with its value, or a column header to pick from its values, listed with how many rows have each
- **Query with SQL** — run any `SELECT` against the loaded file (`SELECT city, count(*) AS n FROM csv_data GROUP BY city`) in a built-in editor with column autocomplete
- **Statistics** — right-click a column header for its smallest and largest value, sum, average, empty cells and most frequent values; select cells to see their count, sum and average at the bottom
- **Pin and hide columns** — right-click a column header to keep the column in view on the left, or to hide it; hidden columns come back from **hidden columns** above the table
- **Row details** — `⌘I` opens a pane with the selected row's values one under the other, in full: long text wraps, line breaks are kept, and JSON is indented
- **Copy cells** — select cells by dragging, whole rows from the row numbers, or a column by right-clicking its header, then `⌘C`; right-click to copy with headers or as a Markdown table
- **Export** — save what the grid shows to a new CSV or TSV file, as UTF-8, UTF-8 with BOM (for Excel) or Shift_JIS, in one file or several
- **Sortable columns** — click a header to sort; numbers sort by size and dates (`2026/1/2`, `2026-01-02`, `2026年1月2日`) by day, not alphabetically; the toolbar's **Sort** button clears the sort and restores the previous order
- **Column resizing** — drag headers to resize, double-click to auto-fit
- **English and Japanese** — follows the language of macOS; change it in **View → Language**
- **Offline & private** — no network calls, no telemetry, no cloud; queries are read-only and cannot modify your CSV or reach any other file; an export always goes to a new file
- **Dark mode and text size** — follows macOS, or choose in **View → Appearance**; `⌘+` and `⌘−` change the size of the text
- **Invisible characters** — **View → Show Invisible Characters** marks spaces at the start and end of values (`·`), full-width spaces (`□`), tabs (`→`) and zero-width characters (`U+200B`); copying still gives the value as it is

---

## Opening from the terminal

```bash
open -a "CSV Viewer" sales.csv
open -a "CSV Viewer" *.csv      # each file in a tab
```

It works whether or not the app is running, and with any file extension. For a shorter command, add an alias to `~/.zshrc`:

```bash
alias csvv='open -a "CSV Viewer"'
```

In a new terminal window, `csvv sales.csv` then does the same.

## Reading options

If a file looks wrong, click **Reading options…** on the right of the line with the file's name and size. You can set the encoding, the delimiter, the line to start at, and whether that line has the column names; without a header, the columns are called `column1`, `column2`, and so on. **Reload** reads the file again and clears its filter and sort. The options belong to the tab and are not remembered when you close it.

At the bottom you can choose the encoding for files whose own can't be told for certain, for example Shift_JIS. That choice is remembered.

---

## Searching, Filtering, Querying & Copying

`⌘F` opens the search bar on the active tab. It has three modes, switched with the **Text / Where / SQL** buttons on its left (or `⌘⇧F` to jump straight to SQL, or the toolbar's **Filter** button for Where).

### Text — find

Type a term; every matching cell is highlighted in the grid and the counter shows `3 / 128`. `Enter` / `Shift+Enter` step through hits. Searches stop after 10,000 hits, marked with a trailing `+` (`3 / 10000+`). Hidden columns are not searched.

Two buttons on the right change how it searches, and work together:

- **Regex** — by a regular expression, such as `^\d{3}-\d{4}$` for a whole cell, or `(?i)abc` for any case
- **Kana & width** — full-width and half-width characters are the same, and so are hiragana and katakana: `ｱｲｳ` finds `アイウ` and `あいう`, `ABC` finds `ＡＢＣ`

![Searching for a word and stepping through the highlighted cells with Enter](docs/assets/search.gif)

### Where — filter rows

Type a SQL `WHERE` fragment. A preview of the first matching rows appears below the input as you type; press `⌘Enter` to apply it to the grid.

```sql
amount::DOUBLE > 1000 AND city LIKE '%Tokyo%'
```

![Filtering 100,000 rows with a WHERE condition: a preview while typing, then the filtered grid](docs/assets/filter.gif)

- Every column is read as text, so values such as `00123` keep their zeros. To compare numbers, convert the column: `amount::DOUBLE > 1000`, or `TRY_CAST(amount AS DOUBLE) > 1000` if some values aren't numbers.
- The bar above the grid reports the result — `100,000 rows → filtered (1,234 rows) · 42ms` — with a **Reset** link back to the full file.
- The `#` column keeps showing each row's **original** row number, counted without the header.
- `↑` / `↓` in the input recall your recent predicates for that tab (last 50, kept in memory only).

#### Without writing a condition

- Right-click a cell and choose **Filter by "Tokyo"** or **Exclude "Tokyo"**.
- Right-click a column header and choose **Filter by value…** to see the column's values with the number of rows for each, most frequent first (up to 200). Click one to filter by it.

Both show the condition they applied in the Where input, so you can adjust it, and stack like any other filter.

### SQL — query

A full editor for arbitrary `SELECT` statements. **The loaded file is the table `csv_data`** — that's the name to write in every query:

```sql
SELECT city, count(*) AS n FROM csv_data GROUP BY city ORDER BY n DESC
```

![Adding up a column per city with a SELECT statement](docs/assets/sql.gif)

- `⌘Enter` applies, same preview / result bar / **Reset** flow as Where mode.
- `Ctrl+Space` autocompletes your file's actual column names.
- Results can have entirely different columns from the file (an aggregation, a projection); when a query doesn't preserve original rows, `#` falls back to numbering the result.

### Chaining and Reset

A Where filter applies to **what's currently on screen**, so filters stack — filter, then filter again to narrow further. Sorting a filtered view keeps the filter, and filtering a sorted view keeps the sort. In SQL mode the current filtered result is available as the table `csv_result`, so you can query on top of a filter with `FROM csv_result`. **Reset** always returns to the full, unfiltered file.

### Copy

Drag over cells to select them, then press `⌘C`, or right-click to copy with headers or as a Markdown table. Select whole rows from the row numbers, and a column by right-clicking its header.

![Selecting cells by dragging and copying them as a Markdown table](docs/assets/copy.gif)

### Row details

The grid keeps every row one line high and marks line breaks with `↵`. To read a row in full, press `⌘I`, click **Details** in the toolbar, or right-click a cell and choose **Show row details**. The pane follows the row you click. The **Copy** button next to a value copies it exactly as it is in the file, even where the pane indents JSON for reading.

### Export

Press `⌘E` or click **Export** to save the rows the grid shows, filtered and sorted as they are, to a new file. You can choose:

- CSV or TSV, and UTF-8, UTF-8 with BOM, or Shift_JIS. **Use Excel settings** picks CSV with BOM and Windows line endings, which Excel opens without garbling the text.
- Quotes only where needed or around every value, and LF or CRLF line endings.
- All columns, or only those with selected cells.
- Several files with a set number of rows each (`name-1.csv`, `name-2.csv`, …), for systems that limit the size of an import.

Values are written exactly as they are in the file, so leading zeros stay. If Shift_JIS doesn't have some of the characters, you are told how many and where the first one is before anything is written.

### Read-only, always

Queries can only read. `INSERT` / `UPDATE` / `DELETE` / `CREATE` are rejected, the CSV on disk is never written to — **Export** refuses any file that is open in a tab — and the query engine cannot open any other file on your machine. Mistyped queries get plain-language errors (with a copy button) rather than raw database jargon.

---

## Requirements

- macOS 11 (Big Sur) or later, kept up to date — the UI needs the WebKit engine from Safari 16.4+, which shipped to Big Sur in the March 2023 OS updates
- Intel or Apple Silicon (Universal Binary)

---

## Download

1. Download [CSV-Viewer-macOS.dmg](https://github.com/proxit-inc/csv-viewer/releases/latest/download/CSV-Viewer-macOS.dmg), always the latest version. The same file works on Intel and Apple Silicon Macs. Older versions are on the [Releases page](https://github.com/proxit-inc/csv-viewer/releases).
2. Open it and drag **CSV Viewer** to your **Applications** folder.

### First launch

The app is not notarized by Apple, so macOS blocks it the first time you open it. To allow it:

1. Open **CSV Viewer** from Applications. macOS says that Apple could not verify that the app is free of malware. Click **Done**, not **Move to Trash**.
2. Open **System Settings** → **Privacy & Security**, scroll down to **Security**, and click **Open Anyway** next to the message about CSV Viewer.
3. Confirm with **Open Anyway** and your password or Touch ID.

You only need to do this once for each version you install. On macOS 12 or earlier, the same button is in **System Preferences** → **Security & Privacy** → **General**.

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `⌘O` | Open file |
| `⌘R` | Read the file again, keeping the filter, the sort or the query |
| `⌘L` | Go to a row by its number, or to a column by its name |
| `⌘↑` `⌘↓` `⌘←` `⌘→` | Go to the first / last row, or the first / last column |
| `⌘F` | Open / focus search bar |
| `⌘⇧F` | Open search bar in SQL mode |
| `ESC` | Close search bar |
| `Enter` | Next search result (Text mode) |
| `Shift+Enter` | Previous search result (Text mode) |
| `⌘Enter` | Apply the query (in the Where input / SQL editor) |
| `↑` / `↓` | Previous / next query history entry (in the Where input) |
| `Ctrl+Space` | Column-name autocomplete (in the SQL editor) |
| `⌘C` | Copy the selected cells |
| `⌘I` | Show / hide the row details |
| `⌘E` | Export the rows shown to a new file |
| `⌘+` `⌘−` `⌘0` | Larger / smaller text, normal size |
| `⌘W` | Close active tab |
| `⌘1`–`⌘9` | Switch to tab N |
| `⌘Q` | Quit |

---

## Build from Source

**Prerequisites**

- [Rust](https://rustup.rs/) 1.94+
- [Node.js](https://nodejs.org/) 24.15+ (CI builds on Node 24)
- [pnpm](https://pnpm.io/) 9+

```bash
git clone https://github.com/proxit-inc/csv-viewer.git
cd csv-viewer
pnpm install
pnpm tauri build
```

This builds for your Mac's own architecture and writes the `.dmg` to `src-tauri/target/release/bundle/dmg/`. The Universal Binary on the Releases page is built by CI when a version tag is pushed.

---

## Development

```bash
pnpm tauri dev          # dev server with hot-module reload

pnpm lint               # JS/TS linter (oxlint)
pnpm lint:fix           # auto-fix lint issues
pnpm fmt                # formatter (oxfmt)
pnpm test               # frontend unit tests (vitest)

# run these in src-tauri/
cargo fmt               # Rust formatter
cargo clippy            # Rust linter
cargo test              # Rust unit tests

# E2E tests that drive the real app (macOS only, Node 24.22.1+ or 26.12.1+)
pnpm e2e:build          # rebuild after any app change
pnpm e2e
```

For what the E2E suite covers see [`e2e/README.md`](e2e/README.md).  
For architecture details see [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).  
For the design of the search and SQL query layer (Japanese) see [`docs/SEARCH_ARCHITECTURE.md`](docs/SEARCH_ARCHITECTURE.md).

---

## License

[MIT](LICENSE) © PROXIT, Inc.
