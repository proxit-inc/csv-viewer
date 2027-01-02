import type { Finding } from "../types";
import type { BackendErrorTexts } from "./backendError";

const n = (count: number) => count.toLocaleString("en-US");
const plural = (count: number, noun: string) => `${n(count)} ${noun}${count === 1 ? "" : "s"}`;

function atLines(count: number, lines: number[]) {
  if (!lines.length) return "";
  const more = count - lines.length;
  return (
    ` (line${count === 1 ? "" : "s"} ${lines.join(", ")}` +
    (more > 0 ? ` and ${n(more)} more)` : ")")
  );
}

const PROBLEMS: Record<Exclude<Finding["kind"], "brokenQuotes">, string> = {
  unreadable: "with characters that could not be read",
  leadingZeros: "could lose the leading zeros in Excel",
  longNumber: "with more than 15 digits, which Excel rounds",
  plusSign: "would lose the plus sign in Excel",
  exponent: "could become a number in Excel",
  date: "would become a date in Excel",
  monthName: "could become a date in Excel",
  formula: "would be run as a formula in Excel",
};

/** Every text of the window. `ja.ts` must have the same keys. */
export const en = {
  cancel: "Cancel",
  dismiss: "Dismiss",
  copy: "Copy",
  copied: "Copied",
  copyError: "Copy error",
  reload: "Reload",
  emptyValue: "(empty)",
  rows: (count: number) => `${n(count)} rows`,

  toolbar: {
    open: "Open",
    openHint: "Open file (⌘O)",
    search: "Search",
    searchHint: "Search (⌘F)",
    sort: "Sort",
    sortHint: "Sort — click a column header",
    clearSortHint: "Clear sort",
    filter: "Filter",
    details: "Details",
    detailsHint: "Show the selected row's values in full (⌘I)",
    export: "Export",
    exportHint: "Save the rows shown to a new file (⌘E)",
  },

  tabs: {
    close: "Close tab",
    open: "Open new file",
    connectionError: "Connection error",
    showInFinder: "Show in Finder",
    copyPath: "Copy path",
  },

  emptyState: {
    title: "No file open",
    hint: "Drag & drop a CSV file here, or click Open",
    recentFiles: "Recent files",
  },

  errors: {
    title: "An error occurred",
    open: (reason: string) => `Failed to open file: ${reason}`,
    filesGone: (names: string[]) =>
      `Not opened again, because the file is gone: ${names.join(", ")}`,
    showInFinder: (reason: string) => `Can't show the file in Finder: ${reason}`,
    reload: (reason: string) => `Failed to reload file: ${reason}`,
    applyAgain: (reason: string) =>
      `The file was reloaded, but the filter, the sort or the query could not be applied again: ${reason}`,
    search: (reason: string) => `Search failed: ${reason}`,
    sort: (reason: string) => `Failed to sort: ${reason}`,
    clear: (reason: string) => `Clear failed: ${reason}`,
    copy: (reason: string) => `Can't copy: ${reason}`,
    row: (reason: string) => `Can't show this row: ${reason}`,
  },

  /** Empty, because the backend's own messages are in English. */
  backendErrors: {} as Partial<BackendErrorTexts>,

  status: {
    loadingFile: (filename: string) => `Loading ${filename}…`,
    loading: "Loading...",
    ready: "Ready",
    running: "Running…",
    noFile: "No file",
    totalRows: (count: number) => `${n(count)} rows total`,
    tabs: (count: number) => plural(count, "tab"),
    selected: (cells: number) => `${plural(cells, "cell")} selected`,
    withValue: (count: number) => `Count: ${n(count)}`,
    sum: (sum: string) => `Sum: ${sum}`,
    average: (average: string) => `Average: ${average}`,
    onlyNumbers: (count: number) => `(${plural(count, "number")})`,
  },

  stats: {
    title: "Column statistics",
    titleFor: (column: string) => `Statistics of ${column}`,
    rows: "Rows",
    empty: "Empty",
    distinct: "Different values",
    min: "Smallest",
    max: "Largest",
    sum: "Sum",
    average: "Average",
    top: "Most frequent values",
    close: "Close",
  },

  goTo: {
    title: "Go to a row or column",
    row: "Row number",
    column: "Column",
    columnHint: "Part of the name",
    columns: "Columns",
    go: "Go",
    noSuchRow: (row: number) => `Row ${n(row)} isn't among the rows shown.`,
  },

  fileInfo: {
    columns: (count: number) => `${count} columns`,
    noHeader: "No header",
    options: "Reading options…",
    optionsHint: "Encoding, delimiter, header and first line of this file",
  },

  delimiters: {
    ",": "Comma (,)",
    "\t": "Tab",
    ";": "Semicolon (;)",
    "|": "Pipe (|)",
  } as Record<string, string>,

  encodings: {
    "utf-8": "UTF-8",
    shift_jis: "Shift_JIS (CP932)",
    "x-mac-japanese": "Shift_JIS (Mac)",
    "euc-jp": "EUC-JP",
    "iso-2022-jp": "ISO-2022-JP",
    "utf-16le": "UTF-16 LE",
    "utf-16be": "UTF-16 BE",
    "windows-1252": "Windows-1252 (Latin-1)",
    gbk: "GBK (Simplified Chinese)",
    big5: "Big5 (Traditional Chinese)",
    "euc-kr": "EUC-KR (Korean)",
  },

  notices: {
    encodingChosen: (encoding: string) =>
      `⚠ Reading this file as ${encoding} (manually selected) — if this still looks wrong, try another encoding below.`,
    encodingUncertain: (encoding: string) =>
      `⚠ Encoding detection was uncertain — reading this file as ${encoding}.`,
    reopenAs: "Reopen as",
    largeFile: (rows: number) => `⚠ ${n(rows)} rows — large files may scroll and query slowly.`,
    closeFile: "Close file",
    linesLeftOut: (last: number) =>
      last === 1
        ? "Line 1 is left out, as set in the reading options."
        : `Lines 1 to ${n(last)} are left out, as set in the reading options.`,
  },

  diagnosis: {
    skippedRows: (count: number, lines: number[]) =>
      `${plural(count, "row")} could not be read and ${count === 1 ? "is" : "are"} not shown${atLines(count, lines)}`,
    brokenQuotes: (count: number) =>
      `${plural(count, "quote")} ${count === 1 ? "is" : "are"} not closed`,
    unreadable: (count: number) => `${plural(count, "value")} with unreadable characters`,
    excelColumn: (name: string) => `Excel could change values in “${name}”`,
    excelColumns: (count: number) => `Excel could change values in ${count} columns`,
    show: "Show details",
    hide: "Hide details",
    list: "Problems in the data",
    quoteFinding: (count: number, lines: number[]) =>
      `${plural(count, "value")} with a quote that is not closed${atLines(count, lines)}. It is shown as in the file.`,
    finding: (kind: keyof typeof PROBLEMS, count: number, example: string) =>
      `${plural(count, "value")} ${PROBLEMS[kind]}, such as ${example}`,
    goToRow: (row: number) => `Go to row ${n(row)}`,
    excelAsks:
      "Excel may ask whether to convert data. “Don’t Convert” keeps the values listed here with “could” or “rounds”, but not those with “would”.",
    incomplete: "The file is too large to check every column.",
    clearsView: "Going to a row clears the filter, the sort and the query result.",
  },

  search: {
    modes: { text: "Text", where: "Where", sql: "SQL" },
    placeholder: "Search...",
    noResults: "0 results",
    running: "Searching…",
    regex: "Regex",
    regexTitle: "Search by a regular expression, such as ^\\d{3}-\\d{4}$",
    loose: "Kana & width",
    looseTitle: "Ignore the difference between full and half width, and hiragana and katakana",
    applying: "Applying…",
    applyHint: "⌘Enter to apply",
    previous: "Previous (Shift+Enter)",
    next: "Next (Enter)",
    close: "Close (Esc)",
    loadingEditor: "Loading editor…",
  },

  preview: {
    busy: "Busy…",
    noRows: "No rows",
    rows: (count: number) => `${count} rows (preview)`,
    copy: "Copy as TSV",
  },

  hiddenColumns: {
    count: (count: number) => `${plural(count, "hidden column")}`,
    title: "Show hidden columns",
    showAll: "Show all",
  },

  result: {
    kinds: { csv_data: "csv_data", filtered: "filtered", sql: "sql" },
    truncated: (rows: number) => `truncated at ${n(rows)} rows`,
    reset: "Reset",
  },

  menu: {
    copyWithHeaders: "Copy with headers",
    copyAsMarkdown: "Copy as Markdown table",
    rowDetails: "Show row details",
    filterByValue: "Filter by value…",
    statistics: "Column statistics…",
    pin: "Pin to the left",
    unpin: "Unpin",
    hide: "Hide column",
    /** `value` is "" for empty and missing cells. */
    filterBy: (value: string) => `Filter by ${value === "" ? "empty" : `"${value}"`}`,
    exclude: (value: string) => `Exclude ${value === "" ? "empty" : `"${value}"`}`,
    counting: "Counting…",
    topValues: (shown: number, all: number) => `Top ${shown} of ${n(all)} values`,
  },

  detail: {
    title: "Row details",
    row: (row: number) => `Row ${n(row)}`,
    close: "Close row details (⌘I)",
    hint: "Click a row to see its values here.",
    jsonHint: "Indented for reading. Copy gives the original.",
  },

  options: {
    title: "Reading options",
    titleFor: (filename: string) => `Reading options: ${filename}`,
    encoding: "Encoding",
    delimiter: "Delimiter",
    detect: "Detect",
    detected: (value: string) => `Detect (${value})`,
    other: "Other",
    otherDelimiter: "Other delimiter",
    oneCharacter: "One character",
    firstLine: "Start at line",
    header: "Header",
    headerHint: "The first line read has the column names",
    losesView: "Reloading clears the filter, the sort and the query result.",
    defaultHint: "For any file opened from now on, when its encoding is unclear:",
    defaultEncoding: "Read it as",
  },

  export: {
    label: "Export",
    title: (rows: number) => `Export ${plural(rows, "row")}`,
    excelSettings: "Use Excel settings",
    resultCutOff: (rows: number) =>
      `The result was cut off at ${n(rows)} rows. The rest won't be exported.`,
    rowsSkipped: (rows: number) =>
      `The file has ${n(rows)} more that don't fit the columns. They won't be exported.`,
    format: "Format",
    formats: { csv: "CSV (comma)", tsv: "TSV (tab)" },
    encoding: "Encoding",
    encodings: { utf8: "UTF-8", utf8Bom: "UTF-8 with BOM", shiftJis: "Shift_JIS (CP932)" },
    quotes: "Quotes",
    quoteChoices: { needed: "Only where needed", all: "Around every value" },
    lineEndings: "Line endings",
    columns: "Columns",
    shownColumns: (shown: number, hidden: number) => `Shown (${shown}), without ${hidden} hidden`,
    allColumns: (count: number) => `All (${count})`,
    selectedColumns: (names: string[]) => `Selected (${names.length}): ${names.join(", ")}`,
    split: "Several files",
    rowsPerFile: "Rows per file",
    rowsPerFileUnit: "rows per file",
    run: "Export…",
    progress: (rows: number, total: number) => `${n(rows)} of ${plural(total, "row")}`,
    unmappable: (count: number) =>
      `Shift_JIS doesn't have ${plural(count, "character")} of this data`,
    firstUnmappable: (character: string, column: string, row: number | null) =>
      `The first is “${character}” in ${
        row === null ? `the column name “${column}”` : `row ${n(row)}, column “${column}”`
      }. Nothing has been exported yet.`,
    unmappableHint:
      "Go back to choose UTF-8, which has every character, or export with “?” or a character that looks alike in their place, such as “～” for “〜” and “\\” for “¥”.",
    back: "Back",
    replace: "Replace and export",
    done: (rows: number, files: string[]) =>
      `Exported ${plural(rows, "row")} to ${
        files.length === 1
          ? files[0]
          : `${files.length} files, ${files[0]} to ${files[files.length - 1]}`
      }.`,
    close: "Done",
  },
};

export type Text = typeof en;
