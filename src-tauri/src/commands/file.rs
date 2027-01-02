use std::borrow::Cow;

use duckdb::Connection;
use tauri::Manager;

use crate::{
    commands::{kind, view},
    csv::{
        delimiter::detect_delimiter,
        encoding::{detect_encoding, TextEncoding},
        mac_japanese,
        quotes::escape_broken_quotes,
    },
    settings::SettingsStore,
    state::{DuckDBState, TabSession},
    types::{CommandError, CsvError, FileMetadata, ReadOptions},
};

struct Decoded<'a> {
    text: Cow<'a, str>,
    encoding: TextEncoding,
    /// False when the text may be garbled; drives the encoding notice.
    confident: bool,
    had_errors: bool,
}

/// Decodes with the encoding the user chose, or else the detected one. Where
/// the detection is in doubt, `fallback` (the user's default) is used instead.
/// `Err` for a label that `TextEncoding` doesn't know.
fn decode<'a>(
    raw: &'a [u8],
    chosen: Option<&str>,
    fallback: Option<TextEncoding>,
) -> Result<Decoded<'a>, CsvError> {
    if let Some(label) = chosen {
        let encoding = TextEncoding::for_label(label)
            .ok_or_else(|| CsvError::invalid_request(format!("unknown encoding {label}")))?;
        let (text, had_errors) = encoding.decode(raw);
        // Errors here mean that the file isn't in that encoding, but the user
        // asked to see it that way.
        return Ok(Decoded {
            text,
            encoding,
            confident: true,
            had_errors,
        });
    }

    let detection = detect_encoding(raw);
    let encoding = match fallback {
        Some(fallback) if !detection.confident => fallback,
        _ => TextEncoding::Web(detection.encoding),
    };
    let (text, had_errors) = encoding.decode(raw);
    let decoded = Decoded {
        text,
        encoding,
        confident: detection.confident && !had_errors,
        had_errors,
    };
    if decoded.confident {
        return Ok(decoded);
    }

    if let Some(mac) = decode_mac_japanese(raw) {
        // The detector only knows the Shift_JIS of Windows and rules it out for
        // the characters of the Mac, so it is asked again without them.
        let as_windows = encoding_rs::SHIFT_JIS.encode(&mac.text).0;
        let detection = detect_encoding(&as_windows);
        if detection.encoding == encoding_rs::SHIFT_JIS {
            return Ok(Decoded {
                confident: detection.confident,
                ..mac
            });
        }
    }
    // Detection only samples the start of the file. Errors further on prove a
    // confident guess wrong, typically when the start is plain ASCII.
    if let Some(fallback) = fallback.filter(|_| had_errors) {
        let (text, had_errors) = fallback.decode(raw);
        if !had_errors {
            return Ok(Decoded {
                text,
                encoding: fallback,
                confident: false,
                had_errors,
            });
        }
        if fallback == TextEncoding::Web(encoding_rs::SHIFT_JIS) {
            if let Some(mac) = decode_mac_japanese(raw) {
                return Ok(mac);
            }
        }
    }
    Ok(decoded)
}

/// The file as the Shift_JIS of the Mac, if all of it can be read that way and
/// it has characters that Windows doesn't, whose Shift_JIS is far more common.
fn decode_mac_japanese(raw: &[u8]) -> Option<Decoded<'_>> {
    if !mac_japanese::is_used_in(raw) {
        return None;
    }
    let encoding = TextEncoding::MacJapanese;
    let (text, had_errors) = encoding.decode(raw);
    (!had_errors).then_some(Decoded {
        text,
        encoding,
        confident: false,
        had_errors,
    })
}

/// `text` from its `first_line`th line on (from 1), counting the lines as a
/// text editor does, not as records.
fn from_line(text: &str, first_line: usize) -> Result<&str, CsvError> {
    let bytes = text.as_bytes();
    let mut line = 1;
    let mut start = 0;
    while line < first_line {
        let Some(end) = bytes[start..]
            .iter()
            .position(|b| matches!(b, b'\n' | b'\r'))
        else {
            break;
        };
        start += end + 1;
        if bytes[start - 1] == b'\r' && bytes.get(start) == Some(&b'\n') {
            start += 1;
        }
        line += 1;
    }
    if start == bytes.len() && line > 1 {
        line -= 1;
    }
    if line < first_line {
        return Err(CsvError::NoSuchLine {
            line: first_line,
            lines: line,
        });
    }
    Ok(&text[start..])
}

/// DuckDB numbers the columns of a file without a header from 0, padded to
/// the same length: `column00`. Counting from 1 matches the "#" column.
fn number_columns_from_one(conn: &Connection) -> Result<(), CsvError> {
    let names = view::display_columns(conn, view::BASE_TABLE)?;
    // Backwards, so that a new name is never still taken.
    for (i, name) in names.iter().enumerate().rev() {
        conn.execute_batch(&format!(
            "ALTER TABLE csv_data RENAME COLUMN \"{}\" TO \"column{}\"",
            view::quote_ident(name),
            i + 1
        ))?;
    }
    Ok(())
}

const DELIMITER_SAMPLE_BYTES: usize = 8_192;

/// How many skipped rows are reported by line number.
const MAX_SKIPPED_LINES: usize = 5;

/// Counts the rows `ignore_errors` left out of `csv_data` and finds the first
/// few in the file, then drops DuckDB's reject tables so that user queries
/// can't see them. `content` is the text DuckDB read: its own `line` counts
/// records, which differs from the file's lines once a quoted value contains a
/// newline, so line numbers are derived from the byte position instead.
fn take_skipped_rows(
    conn: &Connection,
    content: &[u8],
) -> Result<(usize, Vec<usize>), duckdb::Error> {
    let count: usize =
        conn.query_row("SELECT COUNT(DISTINCT line) FROM reject_errors", [], |r| {
            r.get(0)
        })?;
    let positions: Vec<usize> = conn
        .prepare(&format!(
            "SELECT MIN(line_byte_position) FROM reject_errors \
             WHERE line_byte_position IS NOT NULL \
             GROUP BY line ORDER BY line LIMIT {MAX_SKIPPED_LINES}"
        ))?
        .query_map([], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    conn.execute_batch("DROP TABLE reject_errors; DROP TABLE reject_scans;")?;

    let lines = positions
        .into_iter()
        .map(|position| {
            // One-based, and after a CRLF or a blank line it can be that of the
            // preceding `\n` instead of the row itself.
            let mut start = position.saturating_sub(1).min(content.len());
            while matches!(content.get(start), Some(b'\r' | b'\n')) {
                start += 1;
            }
            content[..start].iter().filter(|&&b| b == b'\n').count() + 1
        })
        .collect();
    Ok((count, lines))
}

/// Removes its temp file on drop, regardless of which branch returns early.
struct TempFile(std::path::PathBuf);

impl Drop for TempFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// `load_csv_with` for tests that don't need the other options.
#[cfg(test)]
pub(crate) fn load_csv(
    path: &str,
    encoding: Option<&str>,
) -> Result<(Connection, FileMetadata), CsvError> {
    let options = ReadOptions {
        encoding: encoding.map(str::to_string),
        ..Default::default()
    };
    load_csv_with(path, &options, None)
}

fn load_failed(e: impl std::fmt::Display) -> CsvError {
    CsvError::LoadFailed {
        detail: e.to_string(),
    }
}

fn load_csv_with(
    path: &str,
    options: &ReadOptions,
    fallback: Option<TextEncoding>,
) -> Result<(Connection, FileMetadata), CsvError> {
    let path = path.to_string();
    // Reject paths containing null bytes to prevent injection.
    if path.contains('\0') {
        return Err(CsvError::invalid_request("the path contains a null byte"));
    }
    if let Some(c @ ('"' | '\n' | '\r')) = options.delimiter {
        return Err(CsvError::invalid_request(format!(
            "{c:?} can't be a delimiter"
        )));
    }

    let raw = std::fs::read(&path).map_err(CsvError::unreadable)?;

    let Decoded {
        text,
        encoding,
        confident,
        had_errors,
    } = decode(&raw, options.encoding.as_deref(), fallback)?;
    // Cut off here rather than with DuckDB's `skip`, so that the lines left
    // out don't take part in detecting the delimiter either.
    let decoded = from_line(&text, options.first_line)?;

    // Truncate the delimiter sample at a UTF-8 char boundary. `decoded.len()` is a
    // byte length, so a raw `&decoded[..DELIMITER_SAMPLE_BYTES]` slice panics when
    // the 8_192-byte offset lands in the middle of a multibyte character (e.g. a
    // 3-byte Japanese kanji). Walk back to the largest boundary <= the byte cap.
    // (str::floor_char_boundary is still unstable, so do it by hand.)
    let mut sample_len = DELIMITER_SAMPLE_BYTES.min(decoded.len());
    while !decoded.is_char_boundary(sample_len) {
        sample_len -= 1;
    }
    let delimiter = options
        .delimiter
        .unwrap_or_else(|| detect_delimiter(&decoded[..sample_len]));

    let (decoded, mut broken_quotes) = escape_broken_quotes(decoded, delimiter);
    let has_broken_quotes = broken_quotes.count > 0;

    // DuckDB's read_csv_auto assumes UTF-8. For non-UTF-8 source files, write the
    // already-decoded text to a UTF-8 temp file and load from that instead of the
    // original (raw-encoded) path. Also written when `had_errors` even for a
    // nominally-UTF-8 encoding: this is reachable via an explicit override (e.g.
    // the user manually picks UTF-8 for a file that isn't actually UTF-8) — without
    // this, DuckDB would read the raw, invalid bytes directly and fail with a
    // low-level "Invalid unicode" error instead of loading the lossily-decoded
    // (U+FFFD-substituted) text the user asked to see.
    let is_original = encoding == TextEncoding::Web(encoding_rs::UTF_8)
        && !had_errors
        && options.first_line <= 1
        && !has_broken_quotes;
    let temp_file = if !is_original {
        let temp_path =
            std::env::temp_dir().join(format!("csv-viewer-{}.csv", uuid::Uuid::new_v4()));
        std::fs::write(&temp_path, decoded.as_bytes()).map_err(|e| CsvError::TempFile {
            detail: e.to_string(),
        })?;
        Some(TempFile(temp_path))
    } else {
        None
    };
    let load_path = temp_file
        .as_ref()
        .map(|t| t.0.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.clone());

    let conn = Connection::open_in_memory()?;

    let delim_str = match delimiter {
        '\t' => "\\t".to_string(),
        '\'' => "''".to_string(),
        c => c.to_string(),
    };

    // Otherwise detected, for files that quote with `'` or not at all. Values
    // with broken quotes have just been escaped with `"`.
    let quote_option = if has_broken_quotes {
        "quote='\"', escape='\"', "
    } else {
        ""
    };

    // Escape single quotes in path to prevent SQL injection via the file path.
    let escaped_path = load_path.replace('\'', "''");
    // __row_id is a stable ordinal materialized once at load time, giving
    // get_csv_data_range and search_csv a shared row identity to ORDER BY.
    // Without it, DuckDB doesn't guarantee scan order stays consistent
    // across separate queries on the same table, so a row index from one
    // command could point at a different row when read by the other.
    conn.execute_batch(&format!(
        "CREATE TABLE csv_data AS \
         SELECT (row_number() OVER () - 1) AS __row_id, * \
         FROM read_csv_auto('{}', delim='{}', header={}, {}ignore_errors=true, \
         store_rejects=true, all_varchar=true)",
        escaped_path, delim_str, options.header, quote_option
    ))
    .map_err(load_failed)?;

    if !options.header {
        number_columns_from_one(&conn)?;
    }

    let content = if temp_file.is_some() {
        decoded.as_bytes()
    } else {
        &raw
    };
    let (skipped_rows, mut skipped_lines) =
        take_skipped_rows(&conn, content).map_err(load_failed)?;
    for line in skipped_lines.iter_mut().chain(&mut broken_quotes.lines) {
        *line += options.first_line.saturating_sub(1);
    }

    drop(temp_file);

    // Lock the engine down once loading is complete. `enable_external_access`
    // must be disabled AFTER read_csv_auto has run (disabling it first would
    // break the load itself), and `lock_configuration` must be set LAST:
    // once it's true, every `SET` except `schema`/`search_path` is rejected —
    // including future engine-tuning settings (threads, memory_limit,
    // preserve_insertion_order, ...), so any of those must be added to this
    // batch above the lock line, never after it.
    conn.execute_batch(
        "SET enable_external_access = false; \
         SET lock_configuration = true;",
    )?;

    let total_rows: usize = conn.query_row("SELECT COUNT(*) FROM csv_data", [], |r| r.get(0))?;

    let headers = view::display_columns(&conn, view::BASE_TABLE)?;
    let numeric_columns = kind::numeric_columns(&conn, view::BASE_TABLE, &headers)?;

    let total_columns = headers.len();
    let file_size = std::fs::metadata(&path)
        .map_err(CsvError::unreadable)?
        .len();
    let filename = std::path::Path::new(&path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown.csv")
        .to_string();

    let delimiter_str = match delimiter {
        '\t' => "\t".to_string(),
        c => c.to_string(),
    };

    Ok((
        conn,
        FileMetadata {
            filename,
            file_path: path,
            file_size,
            total_rows,
            total_columns,
            encoding: encoding.name().to_string(),
            encoding_confident: confident,
            delimiter: delimiter_str,
            headers,
            numeric_columns,
            skipped_rows,
            skipped_lines,
            broken_quotes,
        },
    ))
}

/// Loads a file into a tab, off the main thread, which would freeze the window
/// meanwhile. `TabNotFound` when the tab was closed before it was done.
#[tauri::command]
pub async fn open_csv_file(
    path: String,
    tab_id: String,
    options: Option<ReadOptions>,
    app: tauri::AppHandle,
    state: tauri::State<'_, DuckDBState>,
) -> Result<FileMetadata, CommandError> {
    let fallback = app
        .state::<SettingsStore>()
        .get()
        .default_encoding
        .and_then(|label| TextEncoding::for_label(&label));
    let load = state.start_load(&tab_id, &path);
    let _one_at_a_time = state.loading.lock().await;
    if !state.is_awaited(&tab_id, load) {
        return Err(CsvError::TabNotFound { tab_id }.into());
    }

    let app_handle = app.clone();
    let loaded = tauri::async_runtime::spawn_blocking(move || {
        let state = app_handle.state::<DuckDBState>();
        let loaded = load_csv_with(&path, &options.unwrap_or_default(), fallback);
        let (session, result) = match loaded {
            Ok((conn, metadata)) => {
                super::open::file_opened(&app_handle, &path);
                let mut session =
                    TabSession::new(conn, metadata.total_rows, metadata.headers.clone());
                session.source = Some(path.into());
                session.broken_quotes = metadata.broken_quotes.clone();
                (Some(session), Ok(metadata))
            }
            Err(e) => {
                super::open::file_failed(&app_handle, &path);
                (None, Err(e))
            }
        };
        state.finish_load(&tab_id, load, session)?;
        result
    });
    loaded
        .await
        .map_err(CsvError::from)?
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn close_tab(tab_id: String, state: tauri::State<'_, DuckDBState>) {
    close(&state, &tab_id);
}

fn close(state: &DuckDBState, tab_id: &str) {
    if let Some(session) = state.close(tab_id) {
        session.start_search(); // ends one that would keep the data in memory
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::*;

    fn load_bytes(content: &[u8]) -> (Connection, FileMetadata) {
        let file = TempFile(
            std::env::temp_dir().join(format!("csv-viewer-test-{}.csv", uuid::Uuid::new_v4())),
        );
        std::fs::write(&file.0, content).unwrap();
        load_csv(file.0.to_str().unwrap(), None).unwrap()
    }

    #[test]
    fn reports_rows_that_do_not_fit_the_columns() {
        let (conn, metadata) = load_bytes(b"id,name\n1,a\n2,b,EXTRA\n3,c\n4\n5,d\n");
        assert_eq!(metadata.total_rows, 3);
        assert_eq!(metadata.skipped_rows, 2);
        assert_eq!(metadata.skipped_lines, [3, 5]);
        assert!(conn.prepare("SELECT * FROM reject_errors").is_err());
        assert!(conn.prepare("SELECT * FROM reject_scans").is_err());
    }

    #[test]
    fn a_broken_quote_leaves_the_other_rows_alone() {
        let good = "1,\"a, b\"\n";
        for before in [2, 50_000] {
            let text = format!("id,name\n{}2,\"b\n{}", good.repeat(before), good.repeat(3));
            let (conn, metadata) = load_bytes(text.as_bytes());
            assert_eq!(metadata.total_rows, before + 4);
            assert_eq!(metadata.skipped_rows, 0);
            assert_eq!(metadata.broken_quotes.lines, [before + 2]);
            let count = |value: &str| -> usize {
                conn.query_row(
                    "SELECT count(*) FROM csv_data WHERE name = ?",
                    [value],
                    |r| r.get(0),
                )
                .unwrap()
            };
            assert_eq!((count("a, b"), count("\"b")), (before + 3, 1));
        }
    }

    #[test]
    fn reports_the_row_of_a_broken_quote_that_does_not_fit() {
        let (_, metadata) = load_bytes(b"id,name\n1,\"a, b\"\n2,\"b, c\n3,\"d, e\"\n");
        assert_eq!(metadata.total_rows, 2);
        assert_eq!(metadata.skipped_lines, [3]);
        assert_eq!(metadata.broken_quotes.lines, [3]);
    }

    #[test]
    fn reads_quotes_escaped_with_a_backslash() {
        let (conn, metadata) = load_bytes(b"id,note\n1,\"say \\\"hi\\\", ok\"\n2,\"plain, x\"\n");
        assert_eq!((metadata.total_rows, metadata.skipped_rows), (2, 0));
        assert_eq!(metadata.broken_quotes.count, 0);
        let note: String = conn
            .query_row("SELECT note FROM csv_data WHERE id = '1'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(note, "say \"hi\", ok");
    }

    #[test]
    fn quotes_inside_values_stay_as_they_are() {
        let text = "id\tsize\tnote\n1\t5\" pipe\tx\n2\t\"big\" one\ty\n3\t6\"\tz\n";
        let (conn, metadata) = load_bytes(text.as_bytes());
        assert_eq!((metadata.total_rows, metadata.skipped_rows), (3, 0));
        let sizes: String = conn
            .query_row(
                "SELECT string_agg(size, '|' ORDER BY __row_id) FROM csv_data",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(sizes, "5\" pipe|\"big\" one|6\"");
    }

    #[test]
    fn reports_no_skipped_rows_for_a_well_formed_file() {
        let (_, metadata) = load_bytes(b"id,name\n1,a\n2,b\n");
        assert_eq!(metadata.skipped_rows, 0);
        assert!(metadata.skipped_lines.is_empty());
    }

    #[test]
    fn skipped_line_numbers_are_those_of_the_file() {
        let cases: [(&str, Vec<u8>, usize); 8] = [
            (
                "newline in quotes",
                b"id,name\n1,\"a\nb\"\n2,x,EXTRA\n3,y\n".to_vec(),
                4,
            ),
            (
                "CRLF",
                b"id,name\r\n1,a\r\n2,b,EXTRA\r\n3,c\r\n".to_vec(),
                3,
            ),
            ("missing column", b"id,name\n1,a\n2\n3,c\n".to_vec(), 3),
            (
                "missing column, CRLF",
                b"id,name\r\n1,a\r\n2\r\n3,c\r\n".to_vec(),
                3,
            ),
            (
                "blank line",
                b"id,name\n1,a\n\n2,b,EXTRA\n3,c\n".to_vec(),
                4,
            ),
            (
                "BOM",
                b"\xEF\xBB\xBFid,name\n1,a\n2,b,EXTRA\n3,c\n".to_vec(),
                3,
            ),
            (
                "Shift_JIS",
                {
                    let text = "番号,都市\n1,東京都千代田区\n2,大阪府大阪市,余分\n3,福岡県福岡市\n";
                    encoding_rs::SHIFT_JIS.encode(text).0.into_owned()
                },
                3,
            ),
            (
                "far into the file",
                {
                    let mut text = String::from("id,name\n");
                    for i in 1..=300_000 {
                        let extra = if i == 250_000 { ",EXTRA" } else { "" };
                        text.push_str(&format!("{i},name {i}{extra}\n"));
                    }
                    text.into_bytes()
                },
                250_001,
            ),
        ];
        for (name, content, line) in cases {
            let (_, metadata) = load_bytes(&content);
            assert_eq!(metadata.skipped_rows, 1, "{name}");
            assert_eq!(metadata.skipped_lines, [line], "{name}");
        }
    }

    #[test]
    fn lists_only_the_first_skipped_lines() {
        let content = format!("a,b\n1,2\n{}1,2\n", "1,2,3\n".repeat(8));
        let (_, metadata) = load_bytes(content.as_bytes());
        assert_eq!(metadata.skipped_rows, 8);
        assert_eq!(metadata.skipped_lines, [3, 4, 5, 6, 7]);
    }

    #[test]
    fn an_explicit_encoding_override_wins_over_detection() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../test-data/sjis_sample.csv");
        let (conn, metadata) = load_csv(path, Some("shift_jis"))
            .expect("override with the correct encoding should load");

        assert_eq!(metadata.encoding, "Shift_JIS");
        assert!(metadata.encoding_confident);

        let city: String = conn
            .query_row("SELECT city FROM csv_data LIMIT 1", [], |r| r.get(0))
            .expect("should read decoded city column");
        assert!(["東京", "大阪", "名古屋", "福岡", "札幌"].contains(&city.as_str()));
    }

    fn load_with(
        content: &[u8],
        options: ReadOptions,
    ) -> Result<(Connection, FileMetadata), CsvError> {
        let file = TempFile(
            std::env::temp_dir().join(format!("csv-viewer-test-{}.csv", uuid::Uuid::new_v4())),
        );
        std::fs::write(&file.0, content).unwrap();
        load_csv_with(file.0.to_str().unwrap(), &options, None)
    }

    fn first_row(conn: &Connection) -> Vec<String> {
        let columns = view::display_columns(conn, view::BASE_TABLE).unwrap().len();
        conn.query_row(
            "SELECT * EXCLUDE (__row_id) FROM csv_data ORDER BY __row_id",
            [],
            |r| (0..columns).map(|i| r.get(i)).collect(),
        )
        .unwrap()
    }

    #[test]
    fn without_a_header_the_first_line_is_data_and_columns_are_numbered() {
        for columns in [1, 2, 10, 11, 101] {
            let line = |row: usize| {
                let cells: Vec<String> = (1..=columns).map(|c| format!("r{row}c{c}")).collect();
                cells.join(",") + "\n"
            };
            let content = line(1) + &line(2);
            let options = ReadOptions {
                header: false,
                ..Default::default()
            };
            let (conn, metadata) = load_with(content.as_bytes(), options).unwrap();
            assert_eq!(metadata.total_rows, 2);
            let names: Vec<String> = (1..=columns).map(|c| format!("column{c}")).collect();
            assert_eq!(metadata.headers, names);
            let last = first_row(&conn).pop().unwrap();
            assert_eq!(last, format!("r1c{columns}"));
        }
    }

    #[test]
    fn starts_at_the_chosen_line_and_ignores_what_is_above() {
        // The lines above would make both the delimiter and the columns wrong.
        for eol in ["\n", "\r\n"] {
            let content = [
                "売上;2026;年度",
                "\"unclosed",
                "id,name",
                "1,東京",
                "2,x,EXTRA",
                "",
            ];
            for encoding in [encoding_rs::UTF_8, encoding_rs::SHIFT_JIS] {
                let bytes = encoding.encode(&content.join(eol)).0.into_owned();
                let options = ReadOptions {
                    first_line: 3,
                    encoding: Some(encoding.name().to_string()),
                    ..Default::default()
                };
                let (conn, metadata) = load_with(&bytes, options).unwrap();
                assert_eq!(metadata.headers, ["id", "name"]);
                assert_eq!(metadata.delimiter, ",");
                assert_eq!(first_row(&conn), ["1", "東京"]);
                // Numbered as in the file, not as in the part that was read.
                assert_eq!(metadata.skipped_lines, [5]);
            }
        }
    }

    #[test]
    fn from_line_counts_every_kind_of_line_ending() {
        for text in ["a\nb\nc", "a\r\nb\r\nc", "a\rb\rc", "a\r\nb\nc"] {
            assert_eq!(from_line(text, 1), Ok(text));
            assert_eq!(from_line(text, 3), Ok("c"));
        }
        assert_eq!(from_line("a\n\nc", 2), Ok("\nc"));
        for text in ["a\nb", "a\nb\n"] {
            let err = from_line(text, 3).unwrap_err();
            assert_eq!(
                err.to_string(),
                "Can't start at line 3: the file has 2 lines"
            );
        }
        assert_eq!(from_line("", 1), Ok(""));
        assert!(from_line("", 2).is_err());
    }

    #[test]
    fn reads_with_the_chosen_delimiter() {
        for delimiter in ['|', ' ', ':', '\'', '\\', '、', '\t'] {
            let content = format!("a,x{delimiter}b\n1,5{delimiter}2\n");
            let options = ReadOptions {
                delimiter: Some(delimiter),
                ..Default::default()
            };
            let (conn, metadata) = load_with(content.as_bytes(), options).unwrap();
            assert_eq!(metadata.headers, ["a,x", "b"], "{delimiter:?}");
            assert_eq!(first_row(&conn), ["1,5", "2"], "{delimiter:?}");
            assert_eq!(metadata.delimiter, delimiter.to_string());
        }
        for delimiter in ['"', '\n', '\r'] {
            let options = ReadOptions {
                delimiter: Some(delimiter),
                ..Default::default()
            };
            assert!(load_with(b"a,b\n", options).is_err());
        }
    }

    #[test]
    fn the_default_encoding_is_used_only_when_the_detection_is_in_doubt() {
        let web = TextEncoding::Web;
        let sjis = Some(web(encoding_rs::SHIFT_JIS));
        let mut late = b"id,name\n".to_vec();
        late.extend(b"1,ascii only\n".repeat(2_000));
        late.extend_from_slice(&encoding_rs::SHIFT_JIS.encode("2,東京\n").0);
        let decoded = decode(&late, None, sjis).unwrap();
        assert_eq!(decoded.encoding, web(encoding_rs::SHIFT_JIS));
        assert!(decoded.text.ends_with("東京\n") && !decoded.confident);
        assert_eq!(
            decode(&late, None, None).unwrap().encoding,
            web(encoding_rs::UTF_8)
        );

        let unknown = b"caf\xe9,S\xe3o Paulo,Z\xfcrich\n".repeat(200);
        let latin = Some(web(encoding_rs::WINDOWS_1252));
        let decoded = decode(&unknown, None, latin).unwrap();
        assert!(decoded.text.starts_with("café,São Paulo") && !decoded.confident);

        let certain = "id,都市\n1,東京\n".as_bytes();
        let decoded = decode(certain, None, sjis).unwrap();
        assert!(decoded.encoding == web(encoding_rs::UTF_8) && decoded.confident);
        let chosen = decode(&late, Some("euc-jp"), sjis).unwrap();
        assert_eq!(chosen.encoding, web(encoding_rs::EUC_JP));
    }

    #[test]
    fn reads_the_shift_jis_of_the_mac_and_of_windows() {
        let sjis = TextEncoding::for_label("shift_jis");
        // Made by macOS: `㈱` alone would be `⑭` on Windows, without an error.
        let mac = include_bytes!("../../../e2e/fixtures/mac_japanese.csv");
        let decoded = decode(mac, None, None).unwrap();
        assert_eq!(decoded.encoding, TextEncoding::MacJapanese);
        assert!(decoded.confident && !decoded.had_errors);
        assert_eq!(decoded.text.lines().nth(1), Some("001,Ⅱ型 ①番,㈱山田商店"));
        let chosen = decode(mac, Some("shift_jis"), None).unwrap();
        assert!(chosen.had_errors && chosen.text.contains("⑭山田商店"));

        let windows = "型名,時間\nⅡ型 ①番 ㈱髙﨑,10時～12時 －5\n";
        let raw = encoding_rs::SHIFT_JIS.encode(windows).0;
        for chosen in [None, Some("x-mac-japanese")] {
            let decoded = decode(&raw, chosen, None).unwrap();
            assert_eq!(decoded.text == windows, chosen.is_none());
            assert!(!decoded.had_errors);
        }

        // Too short to be certain, but no reason to take it for a Mac's.
        for text in ["①", "㈱a", "a,①\n", "Ⅱ,㍻\n"] {
            let raw = encoding_rs::SHIFT_JIS.encode(text).0;
            let decoded = decode(&raw, None, None).unwrap();
            assert_ne!(decoded.encoding, TextEncoding::MacJapanese, "{text}");
        }

        // Nor is a damaged byte.
        let damaged = [&*raw, b"\xFF\n"].concat();
        for default in [None, sjis] {
            let decoded = decode(&damaged, None, default).unwrap();
            assert_ne!(decoded.encoding, TextEncoding::MacJapanese);
            assert!(decoded.had_errors && !decoded.confident);
        }

        // Both, in one UTF-8 file.
        let utf8 = "時間\n10時〜12時 と 10時～12時\n";
        assert_eq!(decode(utf8.as_bytes(), None, None).unwrap().text, utf8);

        let mut late = b"id,name\n".to_vec();
        late.extend(b"1,ascii only\n".repeat(2_000));
        late.extend_from_slice(b"2,\x93\x8C\x8B\x9E\x85\xA0\n");
        let decoded = decode(&late, None, sjis).unwrap();
        assert_eq!(decoded.encoding, TextEncoding::MacJapanese);
        assert!(decoded.text.ends_with("東京Ⅱ\n") && !decoded.confident);

        // Other encodings that the detector is unsure about stay what they were.
        let gbk = include_bytes!("../../../e2e/fixtures/gbk.csv");
        let long = encoding_rs::GBK
            .encode("城市,名称\n上海,电脑公司\n广州,图书馆\n")
            .0;
        let big5 = encoding_rs::BIG5
            .encode("城市,名稱\n臺北,電腦公司\n高雄,圖書館\n")
            .0;
        let korean = encoding_rs::EUC_KR
            .encode("도시,이름\n서울,전자상가\n부산,도서관\n")
            .0;
        let latin = b"caf\xe9,S\xe3o Paulo,Z\xfcrich\n";
        for raw in [&gbk[..], &long, &big5, &korean, latin] {
            for raw in [raw.to_vec(), raw.repeat(300)] {
                let decoded = decode(&raw, None, None).unwrap();
                assert_ne!(decoded.encoding, TextEncoding::MacJapanese);
            }
        }

        // Unreadable either way.
        let broken = [mac.as_slice(), b"\x85\xFC\n"].concat();
        let decoded = decode(&broken, None, None).unwrap();
        assert!(decoded.had_errors && !decoded.confident);
    }

    #[test]
    fn a_wrong_override_still_loads_instead_of_erroring() {
        // Regression for the had_errors temp-file fix: without it, DuckDB
        // would be handed the raw Shift_JIS bytes directly (no temp file is
        // written for a nominal UTF-8 encoding) and fail with a low-level
        // "Invalid unicode" error instead of loading lossily-decoded text.
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../test-data/sjis_sample.csv");
        let (_conn, metadata) =
            load_csv(path, Some("utf-8")).expect("a wrong override should still load, not error");
        assert_eq!(metadata.encoding, "UTF-8");
    }

    #[test]
    fn an_unknown_encoding_label_is_rejected() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../test-data/small.csv");
        let err = load_csv(path, Some("not-a-real-encoding")).expect_err("should error");
        assert!(
            err.to_string().contains("not-a-real-encoding"),
            "got: {err}"
        );
    }

    #[test]
    fn loads_shift_jis_file_without_corrupting_multibyte_text() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../test-data/sjis_sample.csv");
        let (conn, metadata) = load_csv(path, None).expect("shift_jis file should load");

        assert_eq!(metadata.encoding, "Shift_JIS");
        assert_eq!(metadata.total_rows, 10_000);
        assert!(metadata.encoding_confident);

        let city: String = conn
            .query_row("SELECT city FROM csv_data LIMIT 1", [], |r| r.get(0))
            .expect("should read decoded city column");

        assert!(
            ["東京", "大阪", "名古屋", "福岡", "札幌"].contains(&city.as_str()),
            "expected a decoded Japanese city name, got {:?}",
            city
        );
    }

    #[test]
    fn loads_utf8_file_with_multibyte_char_straddling_delimiter_sample_boundary() {
        // Regression for #6: a raw `&decoded[..DELIMITER_SAMPLE_BYTES]` slice panics
        // when byte 8_192 lands inside a multibyte character. Build a UTF-8 CSV whose
        // second column pads each row with 3-byte kanji so that the byte at offset
        // DELIMITER_SAMPLE_BYTES is not a char boundary, then confirm the load
        // succeeds instead of aborting.
        // Fixed-width rows keep the byte layout deterministic. Header is 8 bytes
        // ("id,text\n"); each row is 18 bytes ("x,あああああ\n" = 2 + 5*3 + 1), which
        // places byte 8_192 inside a 3-byte kanji rather than on a boundary.
        let header = "id,text\n";
        let mut body = String::from(header);
        let mut row = 0;
        while body.len() < DELIMITER_SAMPLE_BYTES + 64 {
            body.push_str("x,あああああ\n");
            row += 1;
        }
        assert!(
            !body.is_char_boundary(DELIMITER_SAMPLE_BYTES),
            "test fixture must straddle the boundary, adjust padding"
        );

        let temp_path =
            std::env::temp_dir().join(format!("csv-viewer-test-{}.csv", uuid::Uuid::new_v4()));
        std::fs::write(&temp_path, &body).expect("write temp fixture");
        let _cleanup = TempFile(temp_path.clone());

        let (_conn, metadata) =
            load_csv(temp_path.to_str().unwrap(), None).expect("should load without panicking");
        assert_eq!(metadata.encoding, "UTF-8");
        assert_eq!(metadata.delimiter, ",");
        assert_eq!(metadata.total_rows, row);
    }

    #[test]
    fn loads_utf8_csv_with_correct_metadata() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../test-data/small.csv");
        let (_conn, metadata) = load_csv(path, None).expect("small.csv should load");

        assert_eq!(metadata.encoding, "UTF-8");
        assert!(metadata.encoding_confident);
        assert_eq!(metadata.delimiter, ",");
        assert_eq!(metadata.total_rows, 100);
        assert_eq!(metadata.total_columns, 6);
        assert_eq!(
            metadata.headers,
            vec!["id", "name", "city", "category", "value", "date"]
        );
    }

    #[test]
    fn loads_tab_delimited_file_and_detects_tab_delimiter() {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../test-data/tab_delimited.tsv"
        );
        let (_conn, metadata) = load_csv(path, None).expect("tab_delimited.tsv should load");

        assert_eq!(metadata.delimiter, "\t");
        assert_eq!(metadata.total_rows, 10_000);
        assert_eq!(metadata.total_columns, 6);
    }

    #[test]
    fn errors_on_missing_file() {
        let err = load_csv("/no/such/path/does-not-exist.csv", None).expect_err("should error");
        assert!(err.to_string().contains("Cannot read file"), "got: {err}");
    }

    #[test]
    fn rejects_path_containing_a_null_byte() {
        let err = load_csv("/tmp/evil\0.csv", None).expect_err("should error");
        assert!(err.to_string().contains("null byte"), "got: {err}");
    }

    #[test]
    fn close_removes_the_tabs_connection() {
        let state = DuckDBState::new();
        let conn = Connection::open_in_memory().unwrap();
        let session = TabSession::new(conn, 0, vec![]);
        state
            .tabs
            .lock()
            .unwrap()
            .insert("tab-1".to_string(), Arc::new(session));
        assert!(state.tabs.lock().unwrap().contains_key("tab-1"));

        close(&state, "tab-1");

        assert!(!state.tabs.lock().unwrap().contains_key("tab-1"));
    }

    /// Regression guard for the "File load (100k rows) < 3 s" target in
    /// CLAUDE.md's performance table.
    ///
    /// Run with `cargo test loads_100k_rows -- --ignored --nocapture`.
    /// `#[ignore]`d like the search micro-benches: wall-clock timing on a
    /// shared CI runner is noisy enough that this would flake as a default
    /// test, so it's an explicit, opt-in check (also run before a release).
    ///
    /// Noise handling: the first load is discarded as a warm-up (it pays for
    /// the OS page cache being cold and for DuckDB's one-time initialization),
    /// then the *fastest* of the measured runs is compared against the budget.
    /// A regression that pushes the load past 3 s shows up in the best run
    /// too, whereas a single unlucky run scheduled off-core does not.
    #[test]
    #[ignore]
    fn loads_100k_rows_within_the_performance_budget() {
        const BUDGET: std::time::Duration = std::time::Duration::from_secs(3);
        const MEASURED_RUNS: usize = 3;

        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../test-data/utf8_100k.csv");

        // Committed fixture, but regenerate-able — point at the script rather
        // than failing with a bare "Cannot read file".
        assert!(
            std::path::Path::new(path).exists(),
            "missing fixture {path} — run `python generate_test_data.py` from the repo root"
        );

        let warmup = {
            let start = std::time::Instant::now();
            let (_conn, metadata) = load_csv(path, None).expect("utf8_100k.csv should load");
            // Guard against the budget being met by a truncated/wrong fixture.
            assert_eq!(
                metadata.total_rows, 100_000,
                "fixture should hold 100k rows — regenerate with `python generate_test_data.py`"
            );
            start.elapsed()
        };

        let mut timings = Vec::with_capacity(MEASURED_RUNS);
        for _ in 0..MEASURED_RUNS {
            let start = std::time::Instant::now();
            let (_conn, _metadata) = load_csv(path, None).expect("utf8_100k.csv should load");
            timings.push(start.elapsed());
        }

        let best = *timings.iter().min().expect("MEASURED_RUNS > 0");
        println!("load utf8_100k.csv — warm-up: {warmup:?}, runs: {timings:?}, best: {best:?}");

        assert!(
            best < BUDGET,
            "load of 100k rows took {best:?} (best of {MEASURED_RUNS} runs, all: {timings:?}), \
             over the {BUDGET:?} budget in CLAUDE.md"
        );
    }

    #[test]
    fn close_on_an_unknown_tab_id_is_a_no_op() {
        let state = DuckDBState::new();
        close(&state, "does-not-exist");
    }

    #[test]
    fn external_access_is_disabled_after_load() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../test-data/small.csv");
        let (conn, _metadata) = load_csv(path, None).expect("small.csv should load");

        let err = conn
            .execute_batch("SELECT * FROM read_csv_auto('/etc/passwd')")
            .expect_err("external file access should be blocked after lockdown");
        assert!(
            err.to_string().to_lowercase().contains("disabled")
                || err.to_string().to_lowercase().contains("external"),
            "expected an external-access error, got: {err}"
        );
    }

    #[test]
    fn configuration_is_locked_after_load() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../test-data/small.csv");
        let (conn, _metadata) = load_csv(path, None).expect("small.csv should load");

        let err = conn
            .execute_batch("SET enable_external_access = true")
            .expect_err("re-enabling a locked setting should be rejected");
        assert!(
            err.to_string().to_lowercase().contains("lock"),
            "expected a configuration-locked error, got: {err}"
        );
    }
}
