use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use encoding_rs::{EncoderResult, SHIFT_JIS};
use tauri::ipc::Channel;

use crate::{
    commands::view,
    state::{DuckDBState, TabSession},
    types::{
        CommandError, CsvError, ExportEncoding, ExportFormat, ExportOutcome, ExportRequest,
        Unmappable,
    },
};

/// Read at once. The connection is free between pages, so the grid (whose
/// paging runs on the main thread) never waits for the whole export.
const PAGE_ROWS: usize = 10_000;

/// Splitting a large file by a mistyped small number would flood the folder.
const MAX_FILES: usize = 1_000;

/// Set by `cancel_export`. The export dialog is modal, so there is only ever
/// one export to cancel.
#[derive(Default)]
pub struct ExportCancel(Arc<AtomicBool>);

/// Writes the current view to a new file. Never to one that is open in a tab:
/// the app promises not to change the files it shows.
#[tauri::command]
pub async fn export_csv(
    tab_id: String,
    request: ExportRequest,
    on_progress: Channel<usize>,
    state: tauri::State<'_, DuckDBState>,
    cancel: tauri::State<'_, ExportCancel>,
) -> Result<ExportOutcome, CommandError> {
    let session: Arc<TabSession> = state.session(&tab_id)?;
    let open_files = state.source_paths();
    let cancelled = Arc::clone(&cancel.0);
    cancelled.store(false, Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move || {
        export(&session, &request, &open_files, &cancelled, &|rows| {
            // Only fails when the window is gone.
            let _ = on_progress.send(rows);
        })
    })
    .await
    .map_err(CsvError::from)?
    .map_err(CommandError::from)
}

#[tauri::command]
pub fn cancel_export(cancel: tauri::State<'_, ExportCancel>) {
    cancel.0.store(true, Ordering::SeqCst);
}

fn export(
    session: &TabSession,
    request: &ExportRequest,
    open_files: &[PathBuf],
    cancelled: &AtomicBool,
    on_progress: &dyn Fn(usize),
) -> Result<ExportOutcome, CsvError> {
    let (columns, total_rows) = {
        let conn = session.conn.lock().unwrap();
        let table = current_table(session, request.generation)?;
        let total_rows = match session.result.lock().unwrap().as_ref() {
            Some(view) => view.total_rows,
            None => conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))?,
        };
        (view::display_columns(&conn, &table)?, total_rows)
    };
    let columns = match &request.columns {
        Some(range) => columns
            .get(range.start..range.end)
            .filter(|c| !c.is_empty())
            .ok_or_else(|| {
                CsvError::invalid_request("the selected columns are not in the table")
            })?,
        None => &columns,
    };

    let rows_per_file = match request.rows_per_file {
        Some(0) => return Err(CsvError::invalid_request("a file needs at least 1 row")),
        Some(rows) => rows,
        None => usize::MAX,
    };
    // Follows a link, so that the file it points to is replaced, not the link.
    let path = fs::canonicalize(&request.path).unwrap_or_else(|_| PathBuf::from(&request.path));
    let targets = target_paths(&path, total_rows.div_ceil(rows_per_file).max(1))?;
    check_targets(&targets, open_files)?;

    let mut encoder = CellEncoder::new(request);
    let mut files = PendingFiles::default();
    let mut done = 0;
    for target in targets {
        let mut out = files.create(target)?;
        if request.encoding == ExportEncoding::Utf8Bom {
            write(&mut out, b"\xEF\xBB\xBF")?;
        }
        let mut line = Vec::new();
        encoder.push_row(&mut line, columns, None);
        write(&mut out, &line)?;

        let file_end = done + rows_per_file.min(total_rows - done);
        while done < file_end {
            if cancelled.load(Ordering::SeqCst) {
                return Ok(ExportOutcome::Cancelled);
            }
            let page_end = file_end.min(done + PAGE_ROWS);
            let page = read_page(session, request.generation, columns, done, page_end)?;
            if page.len() != page_end - done {
                return Err(CsvError::ExportRowsMissing);
            }
            line.clear();
            for (number, values) in &page {
                encoder.push_row(&mut line, values, Some(*number));
            }
            // After an unmappable character the file is thrown away; reading on
            // only counts how many there are.
            if encoder.unmappable.is_none() || request.replace_unmappable {
                write(&mut out, &line)?;
            }
            done = page_end;
            on_progress(done);
        }
        out.flush().map_err(write_error)?;
    }

    if let Some(unmappable) = encoder.unmappable.filter(|_| !request.replace_unmappable) {
        return Ok(ExportOutcome::Unmappable(unmappable));
    }
    if cancelled.load(Ordering::SeqCst) {
        return Ok(ExportOutcome::Cancelled);
    }
    Ok(ExportOutcome::Done {
        rows: total_rows,
        files: files.finish()?,
    })
}

fn write_error(e: std::io::Error) -> CsvError {
    CsvError::ExportNotWritten {
        detail: e.to_string(),
    }
}

fn write(out: &mut impl Write, bytes: &[u8]) -> Result<(), CsvError> {
    out.write_all(bytes).map_err(write_error)
}

fn current_table(session: &TabSession, generation: u64) -> Result<String, CsvError> {
    let (table, current, _) = session.current_view();
    if current != generation {
        return Err(CsvError::ExportViewChanged);
    }
    Ok(table)
}

/// Rows `start..end` of the view, each with the number shown in its "#".
fn read_page(
    session: &TabSession,
    generation: u64,
    columns: &[String],
    start: usize,
    end: usize,
) -> Result<Vec<(usize, Vec<String>)>, CsvError> {
    let conn = session.conn.lock().unwrap();
    let table = current_table(session, generation)?;
    let ordinal = view::ordinal_col(&table);
    let number = session.current_view().2.unwrap_or(ordinal.to_string());
    let select = columns
        .iter()
        .map(|c| format!(", \"{}\"::VARCHAR", view::quote_ident(c)))
        .collect::<String>();
    // The ordinals have no gaps, and unlike OFFSET a range doesn't get slower
    // towards the end.
    let mut stmt = conn.prepare(&format!(
        "SELECT \"{number}\"::BIGINT{select} FROM {table} \
         WHERE {ordinal} >= {start} AND {ordinal} < {end} ORDER BY {ordinal}"
    ))?;
    let rows = stmt.query_map([], |row| {
        let values = (1..=columns.len())
            .map(|i| Ok(row.get::<_, Option<String>>(i)?.unwrap_or_default()))
            .collect::<Result<Vec<String>, duckdb::Error>>()?;
        Ok((row.get::<_, i64>(0)? as usize + 1, values))
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// `name.csv`, or `name-01.csv`, `name-02.csv`, … when there are several.
fn target_paths(path: &Path, count: usize) -> Result<Vec<PathBuf>, CsvError> {
    if count == 1 {
        return Ok(vec![path.to_path_buf()]);
    }
    if count > MAX_FILES {
        return Err(CsvError::ExportTooManyFiles {
            count,
            max: MAX_FILES,
        });
    }
    let stem = path.file_stem().unwrap_or_default().to_string_lossy();
    let extension = path
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    let width = count.to_string().len();
    Ok((1..=count)
        .map(|n| path.with_file_name(format!("{stem}-{n:0width$}{extension}")))
        .collect())
}

fn check_targets(targets: &[PathBuf], open_files: &[PathBuf]) -> Result<(), CsvError> {
    // By identity, not by name: the same file can be reached through another
    // spelling or a link.
    let id = |path: &Path| fs::metadata(path).ok().map(|m| (m.dev(), m.ino()));
    for target in targets {
        let is_open = open_files
            .iter()
            .any(|open| open == target || (id(open).is_some() && id(open) == id(target)));
        if is_open {
            return Err(CsvError::ExportFileOpen {
                name: file_name(target),
            });
        }
    }
    // The save dialog only asked about the name without a number.
    match targets.iter().find(|t| targets.len() > 1 && t.exists()) {
        Some(existing) => Err(CsvError::ExportFileExists {
            name: file_name(existing),
        }),
        None => Ok(()),
    }
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

/// Files are written under a temporary name in the same folder and renamed at
/// the end, so a failed or cancelled export leaves nothing behind and doesn't
/// damage a file it was going to replace.
#[derive(Default)]
struct PendingFiles(Vec<(PathBuf, PathBuf)>);

impl PendingFiles {
    fn create(&mut self, target: PathBuf) -> Result<BufWriter<File>, CsvError> {
        let temp = target.with_file_name(format!(".csv-viewer-{}.tmp", uuid::Uuid::new_v4()));
        let file = File::create_new(&temp).map_err(write_error)?;
        self.0.push((temp, target));
        Ok(BufWriter::new(file))
    }

    fn finish(&mut self) -> Result<Vec<String>, CsvError> {
        for (temp, target) in &self.0 {
            fs::rename(temp, target).map_err(write_error)?;
        }
        Ok(self.0.drain(..).map(|(_, t)| file_name(&t)).collect())
    }
}

impl Drop for PendingFiles {
    fn drop(&mut self) {
        for (temp, _) in &self.0 {
            let _ = fs::remove_file(temp);
        }
    }
}

struct CellEncoder {
    delimiter: char,
    line_break: &'static [u8],
    quote_all: bool,
    shift_jis: bool,
    unmappable: Option<Unmappable>,
}

impl CellEncoder {
    fn new(request: &ExportRequest) -> Self {
        CellEncoder {
            delimiter: match request.format {
                ExportFormat::Csv => ',',
                ExportFormat::Tsv => '\t',
            },
            line_break: if request.crlf { b"\r\n" } else { b"\n" },
            quote_all: request.quote_all,
            shift_jis: request.encoding == ExportEncoding::ShiftJis,
            unmappable: None,
        }
    }

    /// `row` is the number to report for a character that can't be written;
    /// none for the column names.
    fn push_row(&mut self, out: &mut Vec<u8>, values: &[String], row: Option<usize>) {
        for (i, value) in values.iter().enumerate() {
            if i > 0 {
                out.push(self.delimiter as u8);
            }
            // A lone empty value would be a blank line, which readers skip.
            let quote = self.quote_all
                || value.contains([self.delimiter, '"', '\n', '\r'])
                || (value.is_empty() && values.len() == 1);
            if quote {
                out.push(b'"');
                self.push_text(out, &value.replace('"', "\"\""), row, i);
                out.push(b'"');
            } else {
                self.push_text(out, value, row, i);
            }
        }
        out.extend_from_slice(self.line_break);
    }

    fn push_text(&mut self, out: &mut Vec<u8>, text: &str, row: Option<usize>, column: usize) {
        if !self.shift_jis || text.is_ascii() {
            out.extend_from_slice(text.as_bytes());
            return;
        }
        // The encoder turns these into `\`, `~` and `－` without a word.
        let is_altered = |c| matches!(c, '\u{A5}' | '\u{203E}' | '\u{2212}');
        // It doesn't have these, although Shift_JIS has them as characters that
        // look the same: Windows and the Mac read them differently.
        let look_alike = |c| match c {
            '\u{301C}' => '\u{FF5E}', // 〜 ～
            '\u{2014}' => '\u{2015}', // — ―
            '\u{2016}' => '\u{2225}', // ‖ ∥
            '\u{A2}' => '\u{FFE0}',   // ¢ ￠
            '\u{A3}' => '\u{FFE1}',   // £ ￡
            '\u{AC}' => '\u{FFE2}',   // ¬ ￢
            c => c,
        };
        if !text.contains(is_altered) {
            let start = out.len();
            let mut encoder = SHIFT_JIS.new_encoder();
            // Two bytes at most for every character, which has at least one.
            out.reserve(text.len() * 2);
            let (result, _) = encoder.encode_from_utf8_to_vec_without_replacement(text, out, true);
            if result == EncoderResult::InputEmpty {
                return;
            }
            out.truncate(start);
        }
        // Rare enough to go through one by one.
        let mut buffer = [0; 4];
        for c in text.chars() {
            let mut encoder = SHIFT_JIS.new_encoder();
            let mut utf8 = [0; 4];
            let (result, _, written) = encoder.encode_from_utf8_without_replacement(
                look_alike(c).encode_utf8(&mut utf8),
                &mut buffer,
                true,
            );
            let is_unmappable = matches!(result, EncoderResult::Unmappable(_));
            out.extend_from_slice(if is_unmappable {
                b"?"
            } else {
                &buffer[..written]
            });
            if is_unmappable || is_altered(c) || look_alike(c) != c {
                self.unmappable
                    .get_or_insert_with(|| Unmappable {
                        count: 0,
                        character: c.to_string(),
                        row,
                        column,
                    })
                    .count += 1;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use duckdb::Connection;

    use super::*;
    use crate::commands::file::load_csv;
    use crate::state::ResultView;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("csv-viewer-{}", uuid::Uuid::new_v4()));
            fs::create_dir(&dir).unwrap();
            TempDir(fs::canonicalize(dir).unwrap())
        }
        fn path(&self, name: &str) -> PathBuf {
            self.0.join(name)
        }
        fn names(&self) -> Vec<String> {
            let mut names: Vec<String> = fs::read_dir(&self.0)
                .unwrap()
                .map(|e| e.unwrap().file_name().into_string().unwrap())
                .collect();
            names.sort();
            names
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn session(setup: &str) -> TabSession {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(setup).unwrap();
        TabSession::new(conn, 0, vec![])
    }

    fn table(columns: &str, values: &str) -> TabSession {
        session(&format!(
            "CREATE TABLE csv_data (__row_id INTEGER, {columns});
             INSERT INTO csv_data VALUES {values};"
        ))
    }

    fn numbers(rows: usize) -> TabSession {
        session(&format!(
            "CREATE TABLE csv_data AS
             SELECT range AS __row_id, range::VARCHAR AS n FROM range({rows})"
        ))
    }

    fn request(path: &Path) -> ExportRequest {
        ExportRequest {
            generation: 0,
            path: path.to_string_lossy().into_owned(),
            columns: None,
            format: ExportFormat::Csv,
            encoding: ExportEncoding::Utf8,
            quote_all: false,
            crlf: false,
            rows_per_file: None,
            replace_unmappable: false,
        }
    }

    fn run(s: &TabSession, request: &ExportRequest) -> Result<ExportOutcome, CsvError> {
        export(s, request, &[], &AtomicBool::new(false), &|_| {})
    }

    fn all_rows(conn: &Connection) -> Vec<Vec<Option<String>>> {
        let columns = view::display_columns(conn, view::BASE_TABLE).unwrap().len();
        conn.prepare("SELECT * EXCLUDE (__row_id) FROM csv_data ORDER BY __row_id")
            .unwrap()
            .query_map([], |r| {
                (0..columns)
                    .map(|i| r.get::<_, Option<String>>(i).map(|v| v.or(Some("".into()))))
                    .collect()
            })
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    #[test]
    fn reads_back_the_same_in_every_combination() {
        let dir = TempDir::new();
        let setup = "CREATE TABLE csv_data (__row_id INTEGER, code VARCHAR, \"no\"\"te, 1\" VARCHAR, x VARCHAR);
             INSERT INTO csv_data VALUES
             (0, '007', E'line 1\\nline 2', '東京都千代田区'), (1, '', E'tab\\there', 'a;b'),
             (2, ' spaces ', E'cr\\r\\nlf', '\"quoted\" text'), (3, '1.0', '1,000', NULL),
             (4, '00', 'it''s', '①㈱髙')";
        let s = session(setup);
        let expected = all_rows(&s.conn.lock().unwrap());
        for format in [ExportFormat::Csv, ExportFormat::Tsv] {
            for encoding in [
                ExportEncoding::Utf8,
                ExportEncoding::Utf8Bom,
                ExportEncoding::ShiftJis,
            ] {
                for (quote_all, crlf) in
                    [(false, false), (false, true), (true, false), (true, true)]
                {
                    let path = dir.path("out.csv");
                    let request = ExportRequest {
                        format,
                        encoding,
                        quote_all,
                        crlf,
                        ..request(&path)
                    };
                    let outcome = run(&s, &request).unwrap();
                    assert!(
                        matches!(outcome, ExportOutcome::Done { rows: 5, .. }),
                        "{outcome:?}"
                    );
                    let label = (encoding == ExportEncoding::ShiftJis).then_some("shift_jis");
                    let (conn, metadata) = load_csv(path.to_str().unwrap(), label).unwrap();
                    assert_eq!(metadata.headers, ["code", "no\"te, 1", "x"], "{request:?}");
                    assert_eq!(metadata.skipped_rows, 0, "{request:?}");
                    assert_eq!(all_rows(&conn), expected, "{request:?}");
                }
            }
        }
    }

    #[test]
    fn quotes_only_what_needs_it_unless_asked() {
        let dir = TempDir::new();
        let s = table("a VARCHAR, b VARCHAR", "(0, '01', 'x,y'), (1, '', '5\"')");
        let path = dir.path("out.csv");
        run(&s, &request(&path)).unwrap();
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            "a,b\n01,\"x,y\"\n,\"5\"\"\"\n"
        );
        let excel = ExportRequest {
            quote_all: true,
            crlf: true,
            encoding: ExportEncoding::Utf8Bom,
            ..request(&path)
        };
        run(&s, &excel).unwrap();
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            "\u{FEFF}\"a\",\"b\"\r\n\"01\",\"x,y\"\r\n\"\",\"5\"\"\"\r\n"
        );
    }

    #[test]
    fn keeps_empty_rows_of_a_single_column() {
        let dir = TempDir::new();
        let s = table("a VARCHAR", "(0, 'x'), (1, NULL), (2, 'y')");
        let path = dir.path("out.csv");
        run(&s, &request(&path)).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "a\nx\n\"\"\ny\n");
        let (_, metadata) = load_csv(path.to_str().unwrap(), None).unwrap();
        assert_eq!(metadata.total_rows, 3);
    }

    #[test]
    fn writes_the_selected_columns_of_the_applied_result() {
        let dir = TempDir::new();
        let s = table("a VARCHAR", "(0, 'x')");
        s.conn
            .lock()
            .unwrap()
            .execute_batch(
                "CREATE TABLE csv_result AS SELECT * FROM (VALUES
                 (1, 8, 'Osaka', 2::BIGINT, 'z'), (0, 3, 'Tokyo', 42::BIGINT, 'z'))
                 t(__view_row_id, __src_row_id, city, n, other)",
            )
            .unwrap();
        *s.result.lock().unwrap() = Some(ResultView {
            table: view::RESULT_TABLE.to_string(),
            total_rows: 2,
            src_row_id_col: Some(view::SRC_ROW_ID),
        });
        let path = dir.path("out.csv");
        let selected = ExportRequest {
            columns: Some(0..2),
            ..request(&path)
        };
        run(&s, &selected).unwrap();
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            "city,n\nTokyo,42\nOsaka,2\n"
        );
        let outside = ExportRequest {
            columns: Some(2..4),
            ..request(&path)
        };
        assert!(run(&s, &outside).is_err());
    }

    #[test]
    fn reports_characters_shift_jis_does_not_have_and_replaces_them_only_when_asked() {
        let dir = TempDir::new();
        let s = table(
            "a VARCHAR, b VARCHAR",
            "(0, '東京', 'x'), (1, '😀𠮷', '¥5')",
        );
        let path = dir.path("out.csv");
        let sjis = ExportRequest {
            encoding: ExportEncoding::ShiftJis,
            ..request(&path)
        };
        let ExportOutcome::Unmappable(found) = run(&s, &sjis).unwrap() else {
            panic!("expected unmappable characters");
        };
        assert_eq!(
            (
                found.count,
                found.character.as_str(),
                found.row,
                found.column
            ),
            (3, "😀", Some(2), 0)
        );
        assert!(dir.names().is_empty());

        let replaced = ExportRequest {
            replace_unmappable: true,
            ..sjis
        };
        run(&s, &replaced).unwrap();
        let bytes = fs::read(&path).unwrap();
        let (text, _, had_errors) = SHIFT_JIS.decode(&bytes);
        assert!(!had_errors);
        assert_eq!(text, "a,b\n東京,x\n??,\\5\n");
    }

    #[test]
    fn writes_the_look_alike_that_shift_jis_has_only_when_asked() {
        let dir = TempDir::new();
        let s = table("a VARCHAR", "(0, '10〜12時～'), (1, '—‖¢£¬−')");
        let sjis = ExportRequest {
            encoding: ExportEncoding::ShiftJis,
            ..request(&dir.path("out.csv"))
        };
        let ExportOutcome::Unmappable(found) = run(&s, &sjis).unwrap() else {
            panic!("expected unmappable characters");
        };
        assert_eq!((found.count, found.character.as_str()), (7, "〜"));

        let replaced = ExportRequest {
            replace_unmappable: true,
            ..sjis
        };
        run(&s, &replaced).unwrap();
        let bytes = fs::read(dir.path("out.csv")).unwrap();
        assert_eq!(SHIFT_JIS.decode(&bytes).0, "a\n10～12時～\n―∥￠￡￢－\n");
    }

    #[test]
    fn reports_a_column_name_shift_jis_does_not_have() {
        let dir = TempDir::new();
        let s = table("a VARCHAR, \"é\" VARCHAR", "(0, 'x', 'y')");
        let sjis = ExportRequest {
            encoding: ExportEncoding::ShiftJis,
            ..request(&dir.path("out.csv"))
        };
        let ExportOutcome::Unmappable(found) = run(&s, &sjis).unwrap() else {
            panic!("expected unmappable characters");
        };
        assert_eq!((found.row, found.column), (None, 1));
    }

    #[test]
    fn splits_into_numbered_files_that_each_have_the_column_names() {
        let dir = TempDir::new();
        let s = numbers(25_000);
        let split = ExportRequest {
            rows_per_file: Some(12_000),
            ..request(&dir.path("out.csv"))
        };
        let ExportOutcome::Done { rows, files } = run(&s, &split).unwrap() else {
            panic!("expected the export to finish");
        };
        assert_eq!(rows, 25_000);
        assert_eq!(files, ["out-1.csv", "out-2.csv", "out-3.csv"]);
        assert_eq!(dir.names(), files);
        let lines = |name: &str| -> Vec<String> {
            let text = fs::read_to_string(dir.path(name)).unwrap();
            text.lines().map(str::to_string).collect()
        };
        assert_eq!(lines("out-2.csv").len(), 12_001);
        assert_eq!(lines("out-2.csv")[..2], ["n", "12000"]);
        assert_eq!(lines("out-3.csv").last().unwrap(), "24999");

        let err = run(&s, &split).unwrap_err();
        assert!(
            err.to_string().contains("out-1.csv already exists"),
            "{err}"
        );
        let tiny = ExportRequest {
            rows_per_file: Some(1),
            ..split
        };
        assert!(run(&s, &tiny)
            .unwrap_err()
            .to_string()
            .contains("25000 files"));
    }

    #[test]
    fn writes_the_column_names_when_there_are_no_rows() {
        let dir = TempDir::new();
        let path = dir.path("out.csv");
        let split = ExportRequest {
            rows_per_file: Some(10),
            ..request(&path)
        };
        run(&numbers(0), &split).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "n\n");
    }

    #[test]
    fn never_writes_to_an_open_file() {
        let dir = TempDir::new();
        let open = dir.path("open.csv");
        fs::write(&open, "original").unwrap();
        let link = dir.path("link.csv");
        std::os::unix::fs::symlink(&open, &link).unwrap();
        let hard_link = dir.path("hard.csv");
        fs::hard_link(&open, &hard_link).unwrap();
        for target in [&open, &link, &hard_link] {
            let err = export(
                &numbers(1),
                &request(target),
                std::slice::from_ref(&open),
                &AtomicBool::new(false),
                &|_| {},
            )
            .unwrap_err();
            assert!(err.to_string().contains("is open in a tab"), "{err}");
        }
        assert_eq!(fs::read_to_string(&open).unwrap(), "original");
    }

    #[test]
    fn cancelling_leaves_the_file_it_was_going_to_replace_alone() {
        let dir = TempDir::new();
        let path = dir.path("out.csv");
        fs::write(&path, "old").unwrap();
        let cancelled = AtomicBool::new(false);
        let outcome = export(
            &numbers(30_000),
            &request(&path),
            &[],
            &cancelled,
            &|rows| {
                assert_eq!(rows, PAGE_ROWS);
                cancelled.store(true, Ordering::SeqCst);
            },
        )
        .unwrap();
        assert!(matches!(outcome, ExportOutcome::Cancelled));
        assert_eq!(dir.names(), ["out.csv"]);
        assert_eq!(fs::read_to_string(&path).unwrap(), "old");
    }

    #[test]
    fn refuses_another_view_and_a_folder_that_does_not_exist() {
        let dir = TempDir::new();
        let s = numbers(1);
        assert!(run(&s, &request(&dir.path("no/out.csv"))).is_err());
        s.bump_generation();
        let err = run(&s, &request(&dir.path("out.csv"))).unwrap_err();
        assert!(err.to_string().contains("export again"), "{err}");
        assert!(dir.names().is_empty());
    }

    /// Run with `cargo test exports_a_million -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn exports_a_million_rows_without_holding_the_connection() {
        let dir = TempDir::new();
        let s = session(
            "CREATE TABLE csv_data AS SELECT range AS __row_id, range::VARCHAR AS id,
             '東京都千代田区' AS city, md5(range::VARCHAR) AS hash FROM range(1000000)",
        );
        for encoding in [ExportEncoding::Utf8, ExportEncoding::ShiftJis] {
            let request = ExportRequest {
                encoding,
                ..request(&dir.path("out.csv"))
            };
            let start = std::time::Instant::now();
            let finished = AtomicBool::new(false);
            let longest_wait = std::thread::scope(|scope| {
                let waits = scope.spawn(|| {
                    let mut longest = std::time::Duration::ZERO;
                    while !finished.load(Ordering::SeqCst) {
                        let asked = std::time::Instant::now();
                        drop(s.conn.lock().unwrap());
                        longest = longest.max(asked.elapsed());
                        std::thread::sleep(std::time::Duration::from_millis(5));
                    }
                    longest
                });
                run(&s, &request).unwrap();
                finished.store(true, Ordering::SeqCst);
                waits.join().unwrap()
            });
            println!(
                "{encoding:?}: {:?}, longest wait {longest_wait:?}",
                start.elapsed()
            );
            assert!(longest_wait.as_millis() < 500, "{longest_wait:?}");
        }
    }
}
