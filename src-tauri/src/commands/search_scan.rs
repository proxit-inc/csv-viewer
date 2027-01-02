//! Searches that `LIKE` can't do, comparing the cells in Rust: by a regular
//! expression, and without telling full-width from half-width characters or
//! hiragana from katakana.

use std::borrow::Cow;

use duckdb::types::ValueRef;
use icu_normalizer::ComposingNormalizerBorrowed;
use regex::{Regex, RegexBuilder};

use crate::{
    commands::{search::searched_columns, view},
    state::TabSession,
    types::{CsvError, SearchHit, SearchOptions, SearchResponse},
};

/// The connection is free for the grid between two pages.
const PAGE_ROWS: usize = 10_000;

/// Searches page by page, until there are more than `max_hits`, or the tab
/// got another search or view: the window ignores the response then.
pub(super) fn scan(
    session: &TabSession,
    search_id: u64,
    query: &str,
    options: SearchOptions,
    hidden: &[usize],
    max_hits: usize,
) -> Result<SearchResponse, CsvError> {
    let matcher = Matcher::new(query, options)?;
    let generation = session.generation();
    let mut hits = vec![];
    let mut start = 0;
    while hits.len() <= max_hits && session.is_latest_search(search_id) {
        let conn = session.conn.lock().unwrap();
        let (table, current, _) = session.current_view();
        if current != generation {
            break;
        }
        let rows = scan_page(&conn, &table, hidden, start, &matcher, &mut hits)?;
        if rows < PAGE_ROWS {
            break;
        }
        start += PAGE_ROWS;
    }
    Ok(SearchResponse::new(hits, max_hits, generation))
}

/// Adds the hits of one page, and returns how many rows it has.
fn scan_page(
    conn: &duckdb::Connection,
    table: &str,
    hidden: &[usize],
    start: usize,
    matcher: &Matcher,
    hits: &mut Vec<SearchHit>,
) -> Result<usize, CsvError> {
    let columns = searched_columns(conn, table, hidden)?;
    let ordinal = view::ordinal_col(table);
    let select = columns
        .iter()
        .map(|(_, c)| format!(", \"{}\"::VARCHAR", view::quote_ident(c)))
        .collect::<String>();
    // The ordinals have no gaps.
    let mut stmt = conn.prepare(&format!(
        "SELECT {ordinal}{select} FROM {table} \
         WHERE {ordinal} >= {start} AND {ordinal} < {} ORDER BY {ordinal}",
        start + PAGE_ROWS
    ))?;
    let mut rows = stmt.query([])?;
    let mut count = 0;
    while let Some(row) = rows.next()? {
        for (i, (column, _)) in columns.iter().enumerate() {
            // A missing value looks like an empty one in the grid.
            let value = match row.get_ref(i + 1)? {
                ValueRef::Null => "",
                value => value.as_str().map_err(duckdb::Error::from)?,
            };
            if matcher.matches(value) {
                hits.push(SearchHit {
                    row: row.get(0)?,
                    column: *column,
                });
            }
        }
        count += 1;
    }
    Ok(count)
}

struct Matcher {
    regex: Regex,
    loose: bool,
}

impl Matcher {
    fn new(query: &str, options: SearchOptions) -> Result<Self, CsvError> {
        let pattern = match (options.regex, options.loose) {
            (true, true) => fold_pattern(query),
            (true, false) => query.to_string(),
            (false, true) => regex::escape(&fold(query)),
            (false, false) => regex::escape(query),
        };
        let regex = RegexBuilder::new(&pattern)
            .build()
            .map_err(|e| CsvError::InvalidRegex {
                detail: last_line(&e.to_string()),
            })?;
        Ok(Matcher {
            regex,
            loose: options.loose,
        })
    }

    fn matches(&self, value: &str) -> bool {
        if self.loose {
            self.regex.is_match(&fold(value))
        } else {
            self.regex.is_match(value)
        }
    }
}

/// The error comes with the pattern and a mark below it, which needs a
/// monospaced font; its last line says what is wrong.
fn last_line(message: &str) -> String {
    let line = message.lines().last().unwrap_or_default();
    line.trim_start_matches("error: ").to_string()
}

/// The form that all ways to write a text have in common: NFKC makes
/// full-width letters and half-width katakana the usual ones, and katakana
/// becomes hiragana.
fn fold(text: &str) -> Cow<'_, str> {
    if text.is_ascii() {
        return Cow::Borrowed(text);
    }
    let text = ComposingNormalizerBorrowed::new_nfkc().normalize(text);
    if !text.contains(is_katakana) {
        return text;
    }
    let hiragana = |c| {
        if is_katakana(c) {
            char::from_u32(c as u32 - 0x60).unwrap_or(c)
        } else {
            c
        }
    };
    Cow::Owned(text.chars().map(hiragana).collect())
}

/// The katakana that have a hiragana, which is 0x60 before.
fn is_katakana(c: char) -> bool {
    matches!(c, 'ァ'..='ヶ' | 'ヽ' | 'ヾ')
}

/// `fold` for a regular expression. What it makes of full-width signs is
/// escaped: `（` is the character, not the start of a group.
fn fold_pattern(pattern: &str) -> String {
    let mut folded = String::new();
    let mut rest = pattern;
    while let Some(first) = rest.chars().next() {
        let end = rest
            .find(|c: char| c.is_ascii() != first.is_ascii())
            .unwrap_or(rest.len());
        let (run, after) = rest.split_at(end);
        if first.is_ascii() {
            folded.push_str(run);
        } else {
            folded.push_str(&regex::escape(&fold(run)));
        }
        rest = after;
    }
    folded
}

#[cfg(test)]
mod tests {
    use duckdb::Connection;

    use super::*;
    use crate::state::ResultView;

    const REGEX: SearchOptions = SearchOptions {
        regex: true,
        loose: false,
    };
    const LOOSE: SearchOptions = SearchOptions {
        regex: false,
        loose: true,
    };
    const BOTH: SearchOptions = SearchOptions {
        regex: true,
        loose: true,
    };

    fn session(setup: &str) -> TabSession {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(setup).unwrap();
        TabSession::new(conn, 0, vec![])
    }

    fn matches(query: &str, options: SearchOptions, value: &str) -> bool {
        Matcher::new(query, options).unwrap().matches(value)
    }

    #[test]
    fn loose_ignores_the_width_and_the_kind_of_kana() {
        for (query, value) in [
            ("ｱｲｳ", "アイウ"),
            ("アイウ", "ｱｲｳ"),
            ("あいう", "ｱｲｳ"),
            ("ガパ", "ｶﾞﾊﾟ"),
            ("か\u{3099}", "ガ"),
            ("ABC", "ＡＢＣ"),
            ("１２３", "0123"),
            ("サーバー", "ｻｰﾊﾞｰ"),
            ("ヴ", "ゔ"),
            ("(株)", "（株）サンプル"),
            ("a.c", "ａ．ｃ"),
        ] {
            assert!(matches(query, LOOSE, value), "{query} in {value}");
        }
        for (query, value) in [("か", "ガ"), ("abc", "ABC"), ("a.c", "abc"), ("ア", "亜")] {
            assert!(!matches(query, LOOSE, value), "{query} in {value}");
        }
    }

    #[test]
    fn a_regex_tells_the_ways_of_writing_apart_unless_loose() {
        assert!(matches(r"^\d{3}-\d{4}$", REGEX, "060-0001"));
        assert!(!matches(r"^\d{3}-\d{4}$", REGEX, "0060-0001"));
        assert!(!matches("^ｱ", REGEX, "アイウ"));
        assert!(matches("^ｱ.ウ$", BOTH, "あいう"));
        assert!(matches("^[ァ-ン]+$", BOTH, "ｱｲｳ"));
        assert!(matches(r"^[0-9]{3}-", BOTH, "０６０－０００１"));
        // A full-width sign stands for itself.
        assert!(matches("^（株）", BOTH, "(株)サンプル"));
        assert!(!matches("^（株）", BOTH, "株"));
        assert!(matches("(?i)abc", BOTH, "ＡＢＣ"));
    }

    #[test]
    fn an_invalid_regex_says_what_is_wrong() {
        assert_eq!(
            Matcher::new("(a", REGEX).err(),
            Some(CsvError::InvalidRegex {
                detail: "unclosed group".into()
            })
        );
    }

    #[test]
    fn finds_hits_in_order_over_several_pages_up_to_the_cap() {
        let session = session(
            "CREATE TABLE csv_data AS SELECT range AS __row_id, \
             range::VARCHAR AS n, NULL::VARCHAR AS empty FROM range(25000)",
        );
        let search = |query, max| {
            let response = scan(&session, session.start_search(), query, REGEX, &[], max).unwrap();
            let hits: Vec<_> = response.hits.iter().map(|h| (h.row, h.column)).collect();
            (hits, response.truncated)
        };
        assert_eq!(
            search("^(9999|10000|24999)$", 10),
            (vec![(9_999, 0), (10_000, 0), (24_999, 0)], false)
        );
        assert_eq!(search("^$", 2), (vec![(0, 1), (1, 1)], true));
        assert_eq!(search("nothing", 2), (vec![], false));
    }

    #[test]
    fn searches_the_current_view_whatever_its_types() {
        let session = session(
            "CREATE TABLE csv_data (__row_id BIGINT, n VARCHAR); \
             CREATE TABLE csv_result AS SELECT 0::BIGINT AS __view_row_id, 1234 AS n",
        );
        *session.result.lock().unwrap() = Some(ResultView {
            table: "csv_result".into(),
            total_rows: 1,
            src_row_id_col: None,
        });
        let generation = session.bump_generation();
        let response = scan(&session, session.start_search(), "^12", REGEX, &[], 10).unwrap();
        assert_eq!(response.total_count, 1);
        assert_eq!(response.generation, generation);
    }

    #[test]
    fn stops_when_there_is_a_newer_search() {
        let session =
            session("CREATE TABLE csv_data AS SELECT 0::BIGINT AS __row_id, 'x' AS value");
        let old = session.start_search();
        session.start_search();
        let response = scan(&session, old, "x", REGEX, &[], 10).unwrap();
        assert_eq!(response.total_count, 0);
    }

    // `cargo test bench_scan -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn bench_scan() {
        for (columns, rows) in [(6, 100_000), (100, 10_000)] {
            let select = (0..columns)
                .map(|i| format!(", 'ｻｯﾎﾟﾛ市中央区' || range AS c{i}"))
                .collect::<String>();
            let session = session(&format!(
                "CREATE TABLE csv_data AS SELECT range AS __row_id{select} FROM range({rows})"
            ));
            let plain = SearchOptions::default();
            for (name, options) in [("plain", plain), ("regex", REGEX), ("loose", LOOSE)] {
                let start = std::time::Instant::now();
                scan(&session, session.start_search(), "ない", options, &[], 10).unwrap();
                println!(
                    "{rows} rows, {columns} columns, {name}: {:?}",
                    start.elapsed()
                );
            }
            let start = std::time::Instant::now();
            crate::commands::search::search(&session.conn.lock().unwrap(), "ない").unwrap();
            println!(
                "{rows} rows, {columns} columns, LIKE: {:?}",
                start.elapsed()
            );
        }
    }

    #[test]
    fn leaves_hidden_columns_out_and_counts_them_in_the_position() {
        let conn = duckdb::Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE csv_data AS SELECT 0 AS __row_id, 'x' AS a, 'x' AS b, 'x' AS c",
        )
        .unwrap();
        let session = TabSession::new(conn, 1, vec![]);
        let found = |options: Option<SearchOptions>, hidden: &[usize]| -> Vec<usize> {
            let hits = match options {
                Some(options) => {
                    scan(&session, session.start_search(), "x", options, hidden, 10)
                        .unwrap()
                        .hits
                }
                None => {
                    let conn = session.conn.lock().unwrap();
                    crate::commands::search::search_in(&conn, "csv_data", "__row_id", "x", hidden)
                        .unwrap()
                }
            };
            hits.iter().map(|hit| hit.column).collect()
        };
        for options in [None, Some(REGEX), Some(LOOSE)] {
            assert_eq!(found(options, &[]), [0, 1, 2]);
            assert_eq!(found(options, &[1]), [0, 2]);
            assert!(found(options, &[0, 1, 2]).is_empty());
        }
    }
}
