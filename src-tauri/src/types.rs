use crate::csv::quotes::BrokenQuotes;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileMetadata {
    pub filename: String,
    pub file_path: String,
    pub file_size: u64,
    pub total_rows: usize,
    pub total_columns: usize,
    pub encoding: String,
    /// False when encoding detection was uncertain (or fell back to UTF-8
    /// without real evidence); drives the manual-encoding-selector notice
    /// (docs/ARCHITECTURE.md, "Error Handling"). Always true when the encoding was
    /// explicitly chosen by the user via `open_csv_file`'s `encoding` param.
    pub encoding_confident: bool,
    pub delimiter: String,
    pub headers: Vec<String>,
    /// Positions of the headers whose columns hold only numbers.
    pub numeric_columns: Vec<usize>,
    /// Rows DuckDB could not fit into the table (e.g. too many or too few
    /// columns). They are missing from the grid, so the user must be told.
    pub skipped_rows: usize,
    /// Line numbers in the file of the first few skipped rows.
    pub skipped_lines: Vec<usize>,
    /// Kept in the tab's session for `diagnose`, which reports them.
    #[serde(skip)]
    pub broken_quotes: BrokenQuotes,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum FindingKind {
    BrokenQuotes,
    Unreadable,
    Formula,
    LeadingZeros,
    LongNumber,
    PlusSign,
    Exponent,
    Date,
    MonthName,
}

/// One problem in one column, or the broken quotes of the whole file.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    pub kind: FindingKind,
    pub column: Option<usize>,
    /// How many values have it.
    pub count: usize,
    /// Line numbers of the first few; only for broken quotes, whose rows may
    /// be missing.
    pub lines: Vec<usize>,
    /// Row (from 0) of the first one in `csv_data`, if it is there.
    pub row: Option<usize>,
    /// The first one.
    pub example: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnosis {
    pub findings: Vec<Finding>,
    /// False when it took too long and some columns weren't looked at.
    pub complete: bool,
}

/// How to read a file, where the user doesn't want the defaults.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ReadOptions {
    /// A WHATWG label; detected when missing.
    pub encoding: Option<String>,
    /// Detected when missing.
    pub delimiter: Option<char>,
    /// Whether the first line read has the column names.
    pub header: bool,
    /// Counted from 1. The lines above are left out.
    pub first_line: usize,
}

impl Default for ReadOptions {
    fn default() -> Self {
        ReadOptions {
            encoding: None,
            delimiter: None,
            header: true,
            first_line: 1,
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DataRange {
    pub rows: Vec<Vec<String>>,
    pub total_rows: usize,
    /// The generation of the view these rows came from. The frontend discards
    /// the response when it isn't the one it asked for, instead of treating a
    /// stale request as an error (see docs/SEARCH_ARCHITECTURE.md §2-3).
    pub generation: u64,
    /// The original file row number for each returned row, when the current
    /// view still carries one (`#` column display); `None` when viewing an
    /// aggregation or other query that doesn't preserve row identity.
    pub row_ids: Option<Vec<usize>>,
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub row: usize,
    pub column: usize,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResponse {
    pub hits: Vec<SearchHit>,
    pub total_count: usize,
    pub truncated: bool,
    /// The view that was searched; the hits mean nothing in another one.
    pub generation: u64,
}

impl SearchResponse {
    pub fn new(mut hits: Vec<SearchHit>, max_hits: usize, generation: u64) -> Self {
        let truncated = hits.len() > max_hits;
        hits.truncate(max_hits);
        SearchResponse {
            total_count: hits.len(),
            hits,
            truncated,
            generation,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, Deserialize)]
pub struct SearchOptions {
    pub regex: bool,
    /// Full-width and half-width, hiragana and katakana are the same.
    pub loose: bool,
}

/// The selected cells, as half-open ranges in the view of `generation`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyRequest {
    pub generation: u64,
    pub start_row: usize,
    pub end_row: usize,
    /// Indexes of display columns, from left to right on screen.
    pub columns: Vec<usize>,
    pub format: CopyFormat,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CopyFormat {
    Tsv,
    TsvWithHeaders,
    /// Always has the column names: a Markdown table can't do without them.
    Markdown,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportRequest {
    pub generation: u64,
    pub path: String,
    /// Indexes of display columns; all of them when missing.
    pub columns: Option<Vec<usize>>,
    pub format: ExportFormat,
    pub encoding: ExportEncoding,
    pub quote_all: bool,
    pub crlf: bool,
    pub rows_per_file: Option<usize>,
    /// False on the first try: characters the encoding doesn't have are then
    /// reported instead of written as something else.
    pub replace_unmappable: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ExportFormat {
    Csv,
    Tsv,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ExportEncoding {
    Utf8,
    Utf8Bom,
    ShiftJis,
}

#[derive(Debug, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum ExportOutcome {
    Done {
        rows: usize,
        /// Names of the files written, without their folder.
        files: Vec<String>,
    },
    /// Nothing was written.
    Unmappable(Unmappable),
    /// Nothing was written.
    Cancelled,
}

/// Characters that the chosen encoding doesn't have.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Unmappable {
    pub count: usize,
    /// The first one, and where it is.
    pub character: String,
    /// As shown in the "#" column; `None` for a column name.
    pub row: Option<usize>,
    /// Among the exported columns.
    pub column: usize,
}

/// The most frequent values of one column, most frequent first.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ColumnValues {
    pub values: Vec<ValueCount>,
    /// How many different values there are, including the ones left out.
    pub distinct_count: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ColumnStats {
    pub rows: usize,
    pub empty: usize,
    /// Different values, without the empty one.
    pub distinct: usize,
    /// As in the file. None when every cell is empty.
    pub min: Option<String>,
    pub max: Option<String>,
    /// Only when every cell with a value is a number.
    pub sum: Option<f64>,
    pub average: Option<f64>,
    /// Most frequent first, the empty one included.
    pub top: Vec<ValueCount>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectionRequest {
    pub generation: u64,
    pub start_row: usize,
    pub end_row: usize,
    /// Indexes of display columns, from left to right on screen.
    pub columns: Vec<usize>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectionStats {
    pub cells: usize,
    /// Cells with a value.
    pub filled: usize,
    /// Cells with a number, and their sum.
    pub numbers: usize,
    pub sum: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ValueCount {
    pub value: String,
    pub count: usize,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "mode", rename_all = "camelCase")]
pub enum QueryRequest {
    Where {
        predicate: String,
        sort: Vec<SortSpec>,
    },
    Sql {
        sql: String,
    },
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SortSpec {
    pub column: String,
    pub descending: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryOutcome {
    pub generation: u64,
    pub columns: Vec<String>,
    pub numeric_columns: Vec<usize>,
    pub total_rows: usize,
    pub truncated: bool,
    pub has_source_row_id: bool,
    pub elapsed_ms: u64,
    pub description: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryPreview {
    pub request_id: u64,
    pub columns: Vec<String>,
    pub rows: Vec<Vec<String>>,
    pub elapsed_ms: u64,
    /// True when the tab's connection was busy (e.g. an `apply_query` in
    /// flight) and this preview attempt was skipped rather than queued —
    /// the frontend should keep showing its last successful preview.
    pub busy: bool,
}

/// Everything a command can fail with. The window gets the variant's name as
/// `code` with its fields, to say it in the user's language (`src/i18n/ja.ts`),
/// and the English text as `message`. A `detail` is text from DuckDB or the
/// system, or about something that the window never sends; it stays as it is.
#[derive(Debug, PartialEq, thiserror::Error, Serialize)]
#[serde(
    tag = "code",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum CsvError {
    #[error("Tab not found: {tab_id}")]
    TabNotFound { tab_id: String },
    #[error("DuckDB error: {detail}")]
    DuckDb { detail: String },
    #[error("Internal error: {detail}")]
    Internal { detail: String },
    #[error("Invalid request: {detail}")]
    InvalidRequest { detail: String },

    #[error("Cannot read file: {detail}")]
    FileUnreadable {
        reason: UnreadableReason,
        detail: String,
    },
    #[error("DuckDB load error: {detail}")]
    LoadFailed { detail: String },
    #[error("Cannot write temp file: {detail}")]
    TempFile { detail: String },
    #[error("Can't start at line {line}: the file has {lines} line{}", if *lines == 1 { "" } else { "s" })]
    NoSuchLine { line: usize, lines: usize },

    #[error("Invalid query: {detail}")]
    InvalidQuery { detail: String },
    #[error("Invalid query: only one SQL statement is allowed (found {count} — check for a stray semicolon)")]
    SeveralStatements { count: usize },
    #[error("Invalid query: \"{name}\" is being read as a column name, not text — for a text value, use single quotes: '{name}'")]
    TextInDoubleQuotes { name: String },
    // DOUBLE rather than INT, which would round 1000.4 to 1000.
    #[error("Invalid query: every column is read as text — to use one as a number, write ::DOUBLE after its name, for example: amount::DOUBLE > 1000")]
    TextAsNumber,
    #[error("Query timed out after {ms} ms")]
    QueryTimeout { ms: u64 },

    #[error("Invalid regular expression: {detail}")]
    InvalidRegex { detail: String },

    #[error("Can't copy: the rows changed while copying — select the cells again")]
    CopyViewChanged,
    #[error("Can't copy: {cells} cells are selected, but at most {max} can be copied at once — select fewer cells, or filter the rows first")]
    CopyTooManyCells { cells: usize, max: usize },

    #[error("Can't export: the rows changed meanwhile — export again")]
    ExportViewChanged,
    #[error("Can't export: some rows could not be read")]
    ExportRowsMissing,
    #[error("Can't export: the file could not be written ({detail})")]
    ExportNotWritten { detail: String },
    #[error("Can't export: this would make {count} files, but at most {max} are allowed — put more rows in each file")]
    ExportTooManyFiles { count: usize, max: usize },
    #[error("Can't export: {name} is open in a tab — choose another name")]
    ExportFileOpen { name: String },
    #[error("Can't export: {name} already exists — choose another name")]
    ExportFileExists { name: String },
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum UnreadableReason {
    NotFound,
    PermissionDenied,
    Other,
}

impl CsvError {
    pub fn invalid_request(detail: impl Into<String>) -> Self {
        CsvError::InvalidRequest {
            detail: detail.into(),
        }
    }

    pub fn unreadable(e: std::io::Error) -> Self {
        CsvError::FileUnreadable {
            reason: match e.kind() {
                std::io::ErrorKind::NotFound => UnreadableReason::NotFound,
                std::io::ErrorKind::PermissionDenied => UnreadableReason::PermissionDenied,
                _ => UnreadableReason::Other,
            },
            detail: e.to_string(),
        }
    }
}

/// A `CsvError` on its way to the window.
#[derive(Debug, Serialize)]
pub struct CommandError {
    #[serde(flatten)]
    error: CsvError,
    message: String,
}

impl From<CsvError> for CommandError {
    fn from(error: CsvError) -> Self {
        CommandError {
            message: error.to_string(),
            error,
        }
    }
}

/// A command's thread that ended early.
impl From<tauri::Error> for CsvError {
    fn from(e: tauri::Error) -> Self {
        CsvError::Internal {
            detail: e.to_string(),
        }
    }
}

impl From<duckdb::Error> for CsvError {
    fn from(e: duckdb::Error) -> Self {
        CsvError::DuckDb {
            detail: strip_location_trailer(&e.to_string()),
        }
    }
}

/// DuckDB error messages echo a snippet of the exact SQL that was executed
/// in two different places, both of which this app strips: a
/// `\n\nLINE N: <snippet>\n<caret>` trailer, and — specifically for parser
/// errors — an inline `... at or near "<snippet>"` clause inside the
/// summary line itself (DuckDB's/Postgres's standard parser-error phrasing).
/// For any query this app runs, either snippet is a fragment of the fully
/// wrapped, internal-column-name-laden statement (`__row_id`, `csv_result`,
/// the CTAS's own `LIMIT 1000001`, ...) — useful when debugging this app's
/// own code, but meaningless noise to someone who only typed a WHERE
/// predicate or a `SELECT`. This is most visible on an *unterminated*
/// quote/identifier: the snippet swallows everything from the unclosed
/// quote to the end of the wrapped string, which is mostly our own wrapper
/// text, not the user's.
///
/// Used by both this `From` impl and
/// `sql::validate::extract_statements`'s parse-failure path, so the same
/// trimming rule applies to every DuckDB-originated message a user can see,
/// however it reached us. Binder/Catalog errors (e.g. "column not found")
/// don't use either phrasing and pass through unchanged — DuckDB's own
/// category-plus-description text for those is already specific and
/// accurate, so it's kept as-is rather than replaced with a hand-written
/// template that would need to anticipate every error DuckDB can raise.
pub(crate) fn strip_location_trailer(message: &str) -> String {
    let without_line = match message.split_once("\n\nLINE ") {
        Some((summary, _)) => summary,
        None => message,
    };
    let without_near = match without_line.split_once(" at or near ") {
        Some((summary, _)) => summary,
        None => without_line,
    };
    without_near.trim_end().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strip_location_trailer_drops_the_line_and_caret_snippet() {
        let raw = "Binder Error: Referenced column \"“Sapporo\" not found in FROM clause!\n\
                    Candidate bindings: \"category\"\n\
                    \n\
                    LINE 1: ...FROM csv_data WHERE (city = “Sapporo)) LIMIT 1000001\n                                                                        ^";
        assert_eq!(
            strip_location_trailer(raw),
            "Binder Error: Referenced column \"“Sapporo\" not found in FROM clause!\n\
             Candidate bindings: \"category\""
        );
    }

    #[test]
    fn strip_location_trailer_drops_an_inline_at_or_near_snippet() {
        // The exact shape reported by a user: an unterminated quoted
        // identifier swallows everything to the end of the wrapped CTAS
        // string, so the "at or near" snippet is mostly our own internal
        // wrapper syntax (`)) LIMIT 1000001`), not anything they typed.
        let raw = "Parser Error: unterminated quoted identifier at or near \
                    \"\"Sapporo)) LIMIT 1000001\"\n\n\
                    LINE 1: ...WHERE (city = \"Sapporo)) LIMIT 1000001\n                     ^";
        assert_eq!(
            strip_location_trailer(raw),
            "Parser Error: unterminated quoted identifier"
        );
    }

    #[test]
    fn strip_location_trailer_leaves_a_binder_error_unchanged() {
        // Binder/Catalog errors don't use "at or near" phrasing (that's
        // specific to the parser), so this must NOT strip anything here —
        // "Referenced column ... not found" and the candidate list are both
        // exactly what a user needs to see.
        let raw = "Binder Error: Referenced column \"Sapporo\" not found in FROM clause!\n\
                    Candidate bindings: \"category\"";
        assert_eq!(strip_location_trailer(raw), raw);
    }

    #[test]
    fn strip_location_trailer_leaves_a_message_without_one_unchanged() {
        assert_eq!(
            strip_location_trailer("Tab not found: abc"),
            "Tab not found: abc"
        );
    }

    #[test]
    fn a_command_error_has_a_code_its_fields_and_an_english_message() {
        let json = |err| serde_json::to_value(CommandError::from(err)).unwrap();
        assert_eq!(
            json(CsvError::TabNotFound {
                tab_id: "abc".into()
            }),
            serde_json::json!({
                "code": "tabNotFound", "tabId": "abc", "message": "Tab not found: abc"
            })
        );
        assert_eq!(
            json(CsvError::unreadable(std::io::ErrorKind::NotFound.into())),
            serde_json::json!({
                "code": "fileUnreadable", "reason": "notFound", "detail": "entity not found",
                "message": "Cannot read file: entity not found"
            })
        );
        assert_eq!(
            json(CsvError::TextAsNumber)["code"],
            serde_json::json!("textAsNumber")
        );
    }
}
