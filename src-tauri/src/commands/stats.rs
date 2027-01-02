//! Statistics of a column and of the selected cells, over the current view.

use std::sync::Arc;

use crate::{
    commands::{kind, values, view},
    state::{DuckDBState, TabSession},
    types::{ColumnStats, CommandError, CsvError, SelectionRequest, SelectionStats},
};

const TIMEOUT_MS: u64 = 5_000;
const TOP_VALUES: usize = 10;

#[tauri::command]
pub async fn column_stats(
    tab_id: String,
    column: String,
    state: tauri::State<'_, DuckDBState>,
) -> Result<ColumnStats, CommandError> {
    let session: Arc<TabSession> = state.session(&tab_id)?;
    tauri::async_runtime::spawn_blocking(move || of_column(&session, &column))
        .await
        .map_err(CsvError::from)?
        .map_err(CommandError::from)
}

/// Like copying, this needs the view that the row and column numbers are from.
#[tauri::command]
pub async fn selection_stats(
    tab_id: String,
    request: SelectionRequest,
    state: tauri::State<'_, DuckDBState>,
) -> Result<SelectionStats, CommandError> {
    let session: Arc<TabSession> = state.session(&tab_id)?;
    tauri::async_runtime::spawn_blocking(move || of_selection(&session, &request))
        .await
        .map_err(CsvError::from)?
        .map_err(CommandError::from)
}

/// A cell's text, NULL when it is empty.
fn text_of(column: &str) -> String {
    format!("nullif(\"{}\"::VARCHAR, '')", view::quote_ident(column))
}

fn of_column(session: &TabSession, column: &str) -> Result<ColumnStats, CsvError> {
    values::with_timeout(session, TIMEOUT_MS, |conn, table, _| {
        // Checks the name, too.
        let counted = values::count_in(conn, table, column)?;
        let sql = format!(
            "SELECT count(*), count(v), {}, min(v), max(v), arg_min(v, n), arg_max(v, n), \
             fsum(n), favg(n) \
             FROM (SELECT v, {} AS n FROM (SELECT {} AS v FROM {table}))",
            kind::all_numbers("v"),
            kind::as_finite("v"),
            text_of(column),
        );
        conn.query_row(&sql, [], |r| {
            let (rows, filled, is_numeric): (usize, usize, bool) =
                (r.get(0)?, r.get(1)?, r.get(2)?);
            // By size when all are numbers: as text, 100 comes before 9.
            let (min, max) = if is_numeric { (5, 6) } else { (3, 4) };
            Ok(ColumnStats {
                rows,
                empty: rows - filled,
                distinct: counted.distinct_count - usize::from(filled < rows),
                min: r.get(min)?,
                max: r.get(max)?,
                sum: if is_numeric { r.get(7)? } else { None },
                average: if is_numeric { r.get(8)? } else { None },
                top: counted.values.into_iter().take(TOP_VALUES).collect(),
            })
        })
        .map_err(CsvError::from)
    })
}

fn of_selection(
    session: &TabSession,
    request: &SelectionRequest,
) -> Result<SelectionStats, CsvError> {
    values::with_timeout(session, TIMEOUT_MS, |conn, table, generation| {
        if generation != request.generation {
            return Err(CsvError::invalid_request("the rows changed meanwhile"));
        }
        let columns = view::display_columns(conn, table)?;
        let columns = view::pick_columns(&columns, &request.columns)
            .filter(|_| request.start_row < request.end_row)
            .ok_or_else(|| CsvError::invalid_request("the selection is outside the table"))?;
        let select = columns
            .iter()
            .map(|column| {
                let text = text_of(column);
                let number = kind::as_finite(&text);
                format!("count({text}), count({number}), fsum({number})")
            })
            .collect::<Vec<_>>()
            .join(", ");
        let ordinal = view::ordinal_col(table);
        let sql = format!(
            "SELECT count(*), {select} FROM {table} WHERE {ordinal} >= {} AND {ordinal} < {}",
            request.start_row, request.end_row,
        );
        conn.query_row(&sql, [], |r| {
            let mut stats = SelectionStats {
                cells: r.get::<_, usize>(0)? * columns.len(),
                filled: 0,
                numbers: 0,
                sum: 0.0,
            };
            for i in 0..columns.len() {
                stats.filled += r.get::<_, usize>(1 + i * 3)?;
                stats.numbers += r.get::<_, usize>(2 + i * 3)?;
                stats.sum += r.get::<_, Option<f64>>(3 + i * 3)?.unwrap_or_default();
            }
            Ok(stats)
        })
        .map_err(CsvError::from)
    })
}

#[cfg(test)]
mod tests {
    use duckdb::Connection;

    use super::*;

    fn session(setup: &str) -> TabSession {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(setup).unwrap();
        TabSession::new(conn, 0, vec![])
    }

    fn sample() -> TabSession {
        session(
            "CREATE TABLE csv_data (__row_id INTEGER, \"a\"\"b\" VARCHAR, v VARCHAR, n VARCHAR);
             INSERT INTO csv_data VALUES
             (0, '9', 'x', '0.1'), (1, '100', 'nan', '0.2'), (2, NULL, 'x', ''),
             (3, '', '7', NULL), (4, '-3', NULL, NULL);",
        )
    }

    fn select(rows: std::ops::Range<usize>, columns: std::ops::Range<usize>) -> SelectionRequest {
        SelectionRequest {
            generation: 0,
            start_row: rows.start,
            end_row: rows.end,
            columns: columns.collect(),
        }
    }

    #[test]
    fn a_number_column_is_compared_by_size_and_added_up() {
        let stats = of_column(&sample(), "a\"b").unwrap();
        assert_eq!((stats.rows, stats.empty, stats.distinct), (5, 2, 3));
        assert_eq!(stats.min.as_deref(), Some("-3"));
        assert_eq!(stats.max.as_deref(), Some("100"));
        assert_eq!(stats.sum, Some(106.0));
        assert_eq!(stats.average, Some(106.0 / 3.0));
        assert_eq!((stats.top[0].value.as_str(), stats.top[0].count), ("", 2));
    }

    #[test]
    fn a_column_with_any_text_is_compared_as_text_without_a_sum() {
        let stats = of_column(&sample(), "v").unwrap();
        assert_eq!((stats.empty, stats.distinct), (1, 3));
        assert_eq!(stats.min.as_deref(), Some("7"));
        assert_eq!(stats.max.as_deref(), Some("x"));
        assert_eq!((stats.sum, stats.average), (None, None));
        assert!(of_column(&sample(), "__row_id").is_err());
    }

    #[test]
    fn nan_and_inf_in_a_number_column_are_left_out_of_the_calculation() {
        let s = session(
            "CREATE TABLE csv_data AS SELECT 0 AS __row_id, \
             unnest(['9', 'nan', '100', 'inf', '']) AS n;",
        );
        let stats = of_column(&s, "n").unwrap();
        assert_eq!((stats.empty, stats.distinct), (1, 4));
        assert_eq!(stats.min.as_deref(), Some("9"));
        assert_eq!(stats.max.as_deref(), Some("100"));
        assert_eq!((stats.sum, stats.average), (Some(109.0), Some(54.5)));
        // Without a number, they may be words.
        let s = session("CREATE TABLE csv_data AS SELECT 0 AS __row_id, 'nan' AS n;");
        let stats = of_column(&s, "n").unwrap();
        assert_eq!((stats.max.as_deref(), stats.sum), (Some("nan"), None));
    }

    #[test]
    fn an_empty_column_and_an_empty_view_have_nothing_to_compare() {
        let s = session("CREATE TABLE csv_data AS SELECT 0 AS __row_id, NULL::VARCHAR AS n;");
        let stats = of_column(&s, "n").unwrap();
        assert_eq!((stats.rows, stats.empty, stats.distinct), (1, 1, 0));
        assert_eq!((stats.min, stats.sum), (None, None));
        let s = session("CREATE TABLE csv_data (__row_id INTEGER, n VARCHAR);");
        let stats = of_column(&s, "n").unwrap();
        assert_eq!((stats.rows, stats.empty, stats.distinct), (0, 0, 0));
    }

    #[test]
    fn adds_up_the_numbers_among_the_selected_cells() {
        let s = sample();
        let of = |rows, columns| {
            let stats = of_selection(&s, &select(rows, columns)).unwrap();
            (stats.cells, stats.filled, stats.numbers, stats.sum)
        };
        assert_eq!(of(0..2, 0..1), (2, 2, 2, 109.0));
        // "nan" and "x" are text.
        assert_eq!(of(1..4, 0..2), (6, 4, 2, 107.0));
        assert_eq!(of(2..5, 2..3), (3, 0, 0, 0.0));
        assert!(of_selection(&s, &select(0..1, 3..4)).is_err());
        let stale = SelectionRequest {
            generation: 1,
            ..select(0..1, 0..1)
        };
        assert!(of_selection(&s, &stale).is_err());
    }

    /// Run with `cargo test stats_of_100k -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn stats_of_100k_rows_within_a_second() {
        let s = session(
            "CREATE TABLE csv_data AS
             SELECT range AS __row_id, (range * 1.5)::VARCHAR AS n, md5(range::VARCHAR) AS id
             FROM range(100000);",
        );
        for column in ["n", "id"] {
            let start = std::time::Instant::now();
            assert_eq!(of_column(&s, column).unwrap().distinct, 100_000);
            let elapsed = start.elapsed();
            println!("statistics of {column}, 100k rows: {elapsed:?}");
            assert!(elapsed.as_secs_f64() < 1.0, "{elapsed:?}");
        }
        let start = std::time::Instant::now();
        of_selection(&s, &select(0..100_000, 0..2)).unwrap();
        let elapsed = start.elapsed();
        println!("200k selected cells: {elapsed:?}");
        assert!(elapsed.as_secs_f64() < 1.0, "{elapsed:?}");
    }
}
