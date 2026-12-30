use std::time::{Duration, Instant};

use duckdb::Connection;

use crate::{
    commands::{query::Watchdog, view},
    state::{DuckDBState, TabSession},
    types::{CsvError, Diagnosis, Finding, FindingKind},
};

const TIMEOUT_MS: u64 = 10_000;

/// Which problem a value has, as a regular expression for all of it; the first
/// that matches counts.
/// Apart from the first, these are values that Excel changes on opening a CSV
/// file, whether they are quoted or not, as tried with Excel for Mac 16.118 in
/// Japanese. It asks before converting `LeadingZeros` (without a sign),
/// `LongNumber`, `Exponent` and `MonthName`; the others change whatever the answer is.
///
/// Left out, because they would be reported for many ordinary files: full
/// dates, which only look different (`2026-12-31`), and zeros at the end of
/// decimals (`1.50`).
const RULES: [(FindingKind, &str); 8] = [
    (FindingKind::Unreadable, r".*\x{FFFD}.*"),
    (
        // Also `+1+1`, `-abc` and `@SUM(1)`, but not `-5`, `@abc` or `- abc`.
        // A letter is anything but ASCII signs and digits: `\pL` takes 50 ms to
        // compile, for every column.
        FindingKind::Formula,
        r"=.+|[+-][0-9.]+([-+*/^][0-9.]+)+|[+-][^\x00-@\[-`{-\x7f][^\x00-\-/:-@\[-^`{-\x7f]*|[-+@][A-Za-z.]+\(.*\)",
    ),
    (FindingKind::LeadingZeros, r"[+-]?0[0-9]+(\.[0-9]+)?"),
    (FindingKind::LongNumber, r"[+-]?[0-9]{16,}(\.[0-9]+)?"),
    (FindingKind::PlusSign, r"\+[0-9]+(\.[0-9]+)?"),
    (
        FindingKind::Exponent,
        r"[+-]?[0-9]+(\.[0-9]+)?[eE][+-]?[0-9]{1,3}",
    ),
    (
        // Month and day, day and month if it can only be that, year and month,
        // or a date with a two-digit year; and month names.
        FindingKind::Date,
        "(0?[1-9]|1[0-2])[-/](0?[1-9]|[12][0-9]|3[01])\
         |(1[3-9]|2[0-9]|3[01])[-/](0?[1-9]|1[0-2])\
         |[0-9]{4}[-/](0?[1-9]|1[0-2])\
         |[0-9]{1,2}[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12][0-9]|3[01])\
         |(?i:(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[- ][0-9]{1,4}|[0-9]{1,2}[- ](jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec))",
    ),
    (
        // `MAR1`, which also is the name of a gene.
        FindingKind::MonthName,
        "(?i:(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[0-9]{1,4}|[0-9]{1,2}(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec))",
    ),
];

/// Days that the month doesn't have, which stay text.
const NO_DATE: &str = "0?2[-/]3[01]|3[01][-/]0?2|(0?[469]|11)[-/]31|31[-/](0?[469]|11)";

/// Looks through the whole file, whatever view the tab shows, for values that
/// are damaged or that Excel would change. Meant to run after the file is
/// shown, since it reads every value.
#[tauri::command]
pub async fn diagnose(
    tab_id: String,
    state: tauri::State<'_, DuckDBState>,
) -> Result<Diagnosis, String> {
    let session = state.session(&tab_id)?;
    tauri::async_runtime::spawn_blocking(move || run(&session, TIMEOUT_MS))
        .await
        .map_err(|e| format!("internal task error: {e}"))?
        .map_err(String::from)
}

fn run(session: &TabSession, timeout_ms: u64) -> Result<Diagnosis, CsvError> {
    // A connection of its own, so that scrolling and queries don't wait.
    let conn = session.conn.lock().unwrap().try_clone()?;
    let watchdog = Watchdog::start(conn.interrupt_handle(), timeout_ms);
    let mut findings = vec![];
    let deadline = Instant::now() + Duration::from_millis(timeout_ms);
    let result = find(&conn, session, deadline, &mut findings);
    let timed_out = watchdog.stop() || Instant::now() >= deadline;
    match result {
        Err(e) if !timed_out => Err(e),
        result => Ok(Diagnosis {
            findings,
            complete: result.is_ok(),
        }),
    }
}

fn find(
    conn: &Connection,
    session: &TabSession,
    deadline: Instant,
    findings: &mut Vec<Finding>,
) -> Result<(), CsvError> {
    let columns = view::display_columns(conn, view::BASE_TABLE)?;
    let quotes = &session.broken_quotes;
    if let Some(first) = &quotes.first {
        let mut finding = Finding {
            kind: FindingKind::BrokenQuotes,
            column: None,
            count: quotes.count,
            lines: quotes.lines.clone(),
            row: None,
            example: first.clone(),
        };
        // There is no such value if the row was left out.
        for (i, column) in columns.iter().enumerate() {
            let row: Option<usize> = conn.query_row(
                &format!(
                    "SELECT min({}) FROM {} WHERE \"{}\" = ?",
                    view::ROW_ID,
                    view::BASE_TABLE,
                    view::quote_ident(column)
                ),
                [first],
                |r| r.get(0),
            )?;
            if row.is_some() && (finding.row.is_none() || row < finding.row) {
                finding.row = row;
                finding.column = Some(i);
            }
        }
        findings.push(finding);
    }

    let matches = |pattern: &str| format!("regexp_full_match(v, '{pattern}', 's')");
    let cases: String = RULES
        .iter()
        .enumerate()
        .map(|(i, (_, pattern))| format!("WHEN {} THEN {i} ", matches(pattern)))
        .collect();
    // Most values have no problem; one pass over all rules at once is much
    // faster for them than one per rule.
    let any = matches(&RULES.map(|(_, pattern)| pattern).join("|"));
    let no_date = matches(NO_DATE);
    for (i, column) in columns.iter().enumerate() {
        // The interrupt has no effect if it comes between two queries.
        if Instant::now() >= deadline {
            return Err(CsvError::QueryTimeout(TIMEOUT_MS));
        }
        let mut stmt = conn.prepare(&format!(
            "SELECT rule, count(*), min(id), arg_min(v, id) FROM \
             (SELECT id, v, CASE WHEN {no_date} THEN NULL {cases} END AS rule FROM \
             (SELECT {} AS id, \"{}\" AS v FROM {}) WHERE {any}) \
             GROUP BY rule ORDER BY rule",
            view::ROW_ID,
            view::quote_ident(column),
            view::BASE_TABLE
        ))?;
        let mut rows = stmt.query([])?;
        while let Some(row) = rows.next()? {
            // Not left out with a WHERE, which DuckDB would check for every
            // value along with the other one, taking three times as long.
            let Some(rule) = row.get::<_, Option<usize>>(0)? else {
                continue;
            };
            findings.push(Finding {
                kind: RULES[rule].0,
                column: Some(i),
                count: row.get(1)?,
                lines: vec![],
                row: Some(row.get(2)?),
                example: row.get(3)?,
            });
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::file::load_csv;

    fn session(content: &str) -> TabSession {
        let path =
            std::env::temp_dir().join(format!("csv-viewer-test-{}.csv", uuid::Uuid::new_v4()));
        std::fs::write(&path, content).unwrap();
        let loaded = load_csv(path.to_str().unwrap(), None);
        std::fs::remove_file(&path).unwrap();
        let (conn, metadata) = loaded.unwrap();
        let mut session = TabSession::new(conn, metadata.total_rows, vec![]);
        session.broken_quotes = metadata.broken_quotes;
        session
    }

    fn findings(content: &str) -> Vec<Finding> {
        let diagnosis = run(&session(content), TIMEOUT_MS).unwrap();
        assert!(diagnosis.complete);
        diagnosis.findings
    }

    fn kind_of(value: &str) -> Option<FindingKind> {
        let quoted = value.replace('"', "\"\"");
        let found = findings(&format!("id,v\nx,\"{quoted}\"\n"));
        found.first().map(|f| f.kind)
    }

    #[test]
    fn finds_nothing_in_an_ordinary_file() {
        let content = "id,name,date,phone,price\n\
                       1,\"a, b\",2026-01-02,090-1234-5678,0.5\n\
                       0,,2026/1/2,03-1234-5678,-1200\n";
        assert_eq!(findings(content), []);
    }

    #[test]
    fn counts_each_problem_of_each_column() {
        let found = findings("zip,\"a \"\"b\"\"\"\n1,x\n0012,1-2\n0600001,=1+1\n");
        let summary: Vec<_> = found
            .iter()
            .map(|f| (f.kind, f.column, f.count, f.row, f.example.as_str()))
            .collect();
        assert_eq!(
            summary,
            [
                (FindingKind::LeadingZeros, Some(0), 2, Some(1), "0012"),
                (FindingKind::Formula, Some(1), 1, Some(2), "=1+1"),
                (FindingKind::Date, Some(1), 1, Some(1), "1-2"),
            ]
        );
    }

    #[test]
    fn knows_which_values_excel_changes() {
        let cases = [
            ("007", Some(FindingKind::LeadingZeros)),
            ("007.5", Some(FindingKind::LeadingZeros)),
            ("-012", Some(FindingKind::LeadingZeros)),
            ("0", None),
            ("-5", None),
            ("+81", Some(FindingKind::PlusSign)),
            ("+819012345678", Some(FindingKind::PlusSign)),
            ("0.7", None),
            ("123456789012345", None),
            ("1234567890123456", Some(FindingKind::LongNumber)),
            ("1E5", Some(FindingKind::Exponent)),
            ("1E", None),
            ("12-31", Some(FindingKind::Date)),
            ("1/2", Some(FindingKind::Date)),
            ("13-1", Some(FindingKind::Date)),
            ("2026-1", Some(FindingKind::Date)),
            ("1/2/3", Some(FindingKind::Date)),
            ("2-30", None),
            ("1-32", None),
            ("13-32", None),
            ("2026/13", None),
            ("03-1234", None),
            ("MAR1", Some(FindingKind::MonthName)),
            ("1mar", Some(FindingKind::MonthName)),
            ("SEPT2", Some(FindingKind::MonthName)),
            ("Mar-1", Some(FindingKind::Date)),
            ("DEC", None),
            ("10:30", None),
            ("1.2.3", None),
            ("1-2-3-4", None),
            ("1-Mar", Some(FindingKind::Date)),
            ("MARCH", None),
            ("2026-12-31", None),
            ("=A1", Some(FindingKind::Formula)),
            ("+1+1", Some(FindingKind::Formula)),
            ("-1-1", Some(FindingKind::Formula)),
            ("-abc", Some(FindingKind::Formula)),
            ("@SUM(1)", Some(FindingKind::Formula)),
            ("-東京", Some(FindingKind::Formula)),
            ("- abc", None),
            ("@abc", None),
            ("-", None),
            ("=", None),
            ("a=1", None),
            ("文\u{fffd}", Some(FindingKind::Unreadable)),
        ];
        for (value, kind) in cases {
            assert_eq!(kind_of(value), kind, "{value}");
        }
    }

    #[test]
    fn finds_the_row_of_a_broken_quote() {
        let found = findings("id,name\n1,a\n2,\"b\n3,c\n");
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].kind, FindingKind::BrokenQuotes);
        assert_eq!((found[0].row, found[0].column), (Some(1), Some(1)));
        assert_eq!(found[0].lines, [3]);
    }

    #[test]
    fn has_no_row_for_a_broken_quote_that_was_left_out() {
        let good = "1,\"a, b\"\n".repeat(50_000);
        let found = findings(&format!("id,name\n{good}2,\"b\n{}", "3,c\n".repeat(9)));
        assert_eq!(found[0].kind, FindingKind::BrokenQuotes);
        assert_eq!(found[0].row, None);
        assert_eq!(found[0].lines, [50_002]);
    }

    #[test]
    fn says_when_it_ran_out_of_time() {
        let s = session("a\n1\n");
        s.conn
            .lock()
            .unwrap()
            .execute_batch(
                "CREATE OR REPLACE TABLE csv_data AS SELECT i AS __row_id, \
                 repeat(i::VARCHAR, 20) AS a FROM range(3000000) t(i);",
            )
            .unwrap();
        // Before the first column, and in the middle of it.
        assert!(!run(&s, 0).unwrap().complete);
        assert!(!run(&s, 100).unwrap().complete);
        assert!(s.conn.lock().unwrap().execute_batch("SELECT 1").is_ok());
    }

    #[test]
    #[ignore]
    fn diagnoses_100k_rows_quickly() {
        let (conn, _) = load_csv("../test-data/utf8_100k.csv", None).unwrap();
        let s = TabSession::new(conn, 0, vec![]);
        let start = std::time::Instant::now();
        let diagnosis = run(&s, TIMEOUT_MS).unwrap();
        let elapsed = start.elapsed();
        println!(
            "diagnose utf8_100k.csv: {elapsed:?}, {:?}",
            diagnosis.findings
        );
        assert!(diagnosis.complete && elapsed.as_secs_f64() < 1.0);
    }
}
