use std::sync::Arc;

use crate::{
    commands::{query::Watchdog, view},
    state::{DuckDBState, TabSession},
    types::{ColumnValues, CommandError, CsvError, ValueCount},
};

/// Enough to choose from in a menu; an ID column would list every row.
const MAX_VALUES: usize = 200;

const TIMEOUT_MS: u64 = 5_000;

/// The most frequent values of `column` in the current view, with how many
/// rows have each. Empty and missing cells look the same in the grid, so they
/// are counted together.
#[tauri::command]
pub async fn count_values(
    tab_id: String,
    column: String,
    state: tauri::State<'_, DuckDBState>,
) -> Result<ColumnValues, CommandError> {
    let session: Arc<TabSession> = state.session(&tab_id)?;
    tauri::async_runtime::spawn_blocking(move || count(&session, &column, TIMEOUT_MS))
        .await
        .map_err(CsvError::from)?
        .map_err(CommandError::from)
}

fn count(session: &TabSession, column: &str, timeout_ms: u64) -> Result<ColumnValues, CsvError> {
    with_timeout(session, timeout_ms, |conn, table, _| {
        count_in(conn, table, column)
    })
}

/// Runs `read` with the connection, the table and the generation of the
/// current view, and stops it after `timeout_ms`.
pub(super) fn with_timeout<T>(
    session: &TabSession,
    timeout_ms: u64,
    read: impl FnOnce(&duckdb::Connection, &str, u64) -> Result<T, CsvError>,
) -> Result<T, CsvError> {
    let conn = session.conn.lock().unwrap();
    // Started only once the connection is ours: while waiting for it, the
    // interrupt would stop someone else's query.
    let watchdog = Watchdog::start(Arc::clone(&session.interrupt_handle), timeout_ms);
    let (table, generation, _) = session.current_view();
    let result = read(&conn, &table, generation);
    let timed_out = watchdog.stop();
    match result {
        Err(_) if timed_out => Err(CsvError::QueryTimeout { ms: timeout_ms }),
        other => other,
    }
}

pub(super) fn count_in(
    conn: &duckdb::Connection,
    table: &str,
    column: &str,
) -> Result<ColumnValues, CsvError> {
    if !view::display_columns(conn, table)?
        .iter()
        .any(|c| c == column)
    {
        return Err(CsvError::invalid_request(format!(
            "unknown column: {column}"
        )));
    }
    // Positions rather than aliases, which a CSV column could share.
    let mut stmt = conn.prepare(&format!(
        "SELECT coalesce(\"{}\"::VARCHAR, ''), count(*), count(*) OVER () \
         FROM {table} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT {MAX_VALUES}",
        view::quote_ident(column)
    ))?;
    let mut rows = stmt.query([])?;
    let mut result = ColumnValues {
        values: vec![],
        distinct_count: 0,
    };
    while let Some(row) = rows.next()? {
        result.values.push(ValueCount {
            value: row.get(0)?,
            count: row.get(1)?,
        });
        result.distinct_count = row.get(2)?;
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use duckdb::Connection;

    use super::*;
    use crate::state::ResultView;

    fn session(setup: &str) -> TabSession {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(setup).unwrap();
        TabSession::new(conn, 0, vec![])
    }

    fn pairs(values: &ColumnValues) -> Vec<(&str, usize)> {
        values
            .values
            .iter()
            .map(|v| (v.value.as_str(), v.count))
            .collect()
    }

    #[test]
    fn lists_the_most_frequent_first_and_counts_empty_and_missing_together() {
        let s = session(
            "CREATE TABLE csv_data (__row_id INTEGER, \"ci\"\"ty\" VARCHAR);
             INSERT INTO csv_data VALUES
             (0, 'b'), (1, NULL), (2, 'a'), (3, ''), (4, 'O''Brien'), (5, NULL), (6, 'a');",
        );
        let values = count(&s, "ci\"ty", TIMEOUT_MS).unwrap();
        assert_eq!(
            pairs(&values),
            [("", 3), ("a", 2), ("O'Brien", 1), ("b", 1)]
        );
        assert_eq!(values.distinct_count, 4);
    }

    #[test]
    fn stops_at_the_limit_but_reports_how_many_there_are() {
        let s = session(
            "CREATE TABLE csv_data AS
             SELECT range AS __row_id, range::VARCHAR AS id FROM range(1000);",
        );
        let values = count(&s, "id", TIMEOUT_MS).unwrap();
        assert_eq!(values.values.len(), MAX_VALUES);
        assert_eq!(values.distinct_count, 1000);
    }

    #[test]
    fn counts_the_applied_result_including_non_text_columns() {
        let s = session(
            "CREATE TABLE csv_data (__row_id INTEGER, n VARCHAR);
             CREATE TABLE csv_result AS
             SELECT range AS __view_row_id, (range // 2)::BIGINT AS n FROM range(3);",
        );
        *s.result.lock().unwrap() = Some(ResultView {
            table: view::RESULT_TABLE.to_string(),
            total_rows: 3,
            src_row_id_col: None,
        });
        assert_eq!(
            pairs(&count(&s, "n", TIMEOUT_MS).unwrap()),
            [("0", 2), ("1", 1)]
        );
    }

    #[test]
    fn refuses_unknown_and_internal_columns() {
        let s = session("CREATE TABLE csv_data (__row_id INTEGER, n VARCHAR);");
        assert!(count(&s, "nope", TIMEOUT_MS).is_err());
        assert!(count(&s, "__row_id", TIMEOUT_MS).is_err());
    }

    #[test]
    fn gives_up_after_the_timeout_and_leaves_the_connection_usable() {
        let s = session(
            "CREATE TABLE csv_data AS
             SELECT range AS __row_id, md5(range::VARCHAR) AS id FROM range(3000000);",
        );
        let err = count(&s, "id", 20).unwrap_err();
        assert!(matches!(err, CsvError::QueryTimeout { ms: 20 }), "{err}");
        let one: i64 = s
            .conn
            .lock()
            .unwrap()
            .query_row("SELECT 1", [], |r| r.get(0))
            .unwrap();
        assert_eq!(one, 1);
    }

    /// Run with `cargo test counts_100k -- --ignored --nocapture`. The worst
    /// case: every value is different.
    #[test]
    #[ignore]
    fn counts_100k_rows_within_a_second() {
        let s = session(
            "CREATE TABLE csv_data AS
             SELECT range AS __row_id, md5(range::VARCHAR) AS id FROM range(100000);",
        );
        let start = std::time::Instant::now();
        assert_eq!(count(&s, "id", TIMEOUT_MS).unwrap().distinct_count, 100_000);
        let elapsed = start.elapsed();
        println!("100k different values: {elapsed:?}");
        assert!(elapsed.as_secs_f64() < 1.0, "{elapsed:?}");
    }
}
