use duckdb::Connection;

#[cfg(test)]
use crate::commands::view::{BASE_TABLE, ROW_ID};
use crate::{
    commands::view,
    state::{DuckDBState, TabSession},
    types::{CommandError, CsvError, DataRange},
};

const MAX_ROWS_PER_FETCH: usize = 500;

/// Reading the rows is fast, but it waits for a running query, so it is off the
/// main thread, which would freeze the window meanwhile.
#[tauri::command]
pub async fn get_csv_data_range(
    tab_id: String,
    start_row: usize,
    end_row: usize,
    generation: u64,
    state: tauri::State<'_, DuckDBState>,
) -> Result<DataRange, CommandError> {
    let session = state.session(&tab_id)?;
    // Silent-discard design (docs/SEARCH_ARCHITECTURE.md §2-3): a stale
    // `generation` in the request is not an error — the response always
    // reflects the tab's current view, and the frontend is responsible for
    // discarding a response whose echoed generation doesn't match what it
    // asked for. Returning a hard error here would trigger AG-Grid's
    // failCallback retry path and spurious SET_ERROR dispatches for what is
    // just an ordinary race between scrolling and applying a query.
    let _ = generation;

    tauri::async_runtime::spawn_blocking(move || {
        get_range_for_session(&session, start_row, end_row)
    })
    .await
    .map_err(CsvError::from)?
    .map_err(CommandError::from)
}

/// The command body, taking a `TabSession` directly so tests can exercise it
/// without going through `tauri::State`.
pub(crate) fn get_range_for_session(
    session: &TabSession,
    start_row: usize,
    end_row: usize,
) -> Result<DataRange, CsvError> {
    let conn = session.conn.lock().unwrap();
    let (table, generation, src_row_id_col) = session.current_view();

    let total_rows = match session.result.lock().unwrap().as_ref() {
        Some(view) => view.total_rows,
        None => conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))?,
    };

    get_data_range_in(
        &conn,
        &table,
        src_row_id_col.as_deref(),
        total_rows,
        generation,
        start_row,
        end_row,
    )
}

/// Searches/fetches `table`, ordered by its own stable ordinal column
/// (`view::ordinal_col`). `src_row_id_col`, when present, is read alongside
/// the display columns to populate `row_ids` — the original file row number
/// to show in the `#` column, which otherwise falls back to the in-view
/// ordinal.
fn get_data_range_in(
    conn: &Connection,
    table: &str,
    src_row_id_col: Option<&str>,
    total_rows: usize,
    generation: u64,
    start_row: usize,
    end_row: usize,
) -> Result<DataRange, CsvError> {
    let limit = end_row.saturating_sub(start_row).min(MAX_ROWS_PER_FETCH);
    let offset = start_row;
    let ordinal = view::ordinal_col(table);

    let columns = view::display_columns(conn, table)?;
    let col_count = columns.len();

    // Each column by name, so that no internal one gets in between: the
    // original row number is read by its position, after the last of them.
    //
    // The cast to text is needed because a `sql`-mode result can carry
    // non-VARCHAR columns (e.g. `count(*)` is BIGINT), and
    // `row.get::<_, Option<String>>` below only succeeds for columns DuckDB
    // already reports as text (verified against duckdb-rs's `impl FromSql for
    // String`, which does not stringify other types).
    let select = columns
        .iter()
        .map(|c| format!("\"{}\"::VARCHAR", view::quote_ident(c)))
        .chain(src_row_id_col.map(|c| format!("\"{}\"", view::quote_ident(c))))
        .collect::<Vec<_>>()
        .join(", ");
    let sql =
        format!("SELECT {select} FROM {table} ORDER BY {ordinal} LIMIT {limit} OFFSET {offset}");

    let mut stmt = conn.prepare(&sql)?;
    let mut row_ids: Vec<usize> = Vec::new();
    let rows: Vec<Vec<String>> = stmt
        .query_map([], |row| {
            let cells: Vec<String> = (0..col_count)
                .map(|i| {
                    row.get::<_, Option<String>>(i)
                        .ok()
                        .flatten()
                        .unwrap_or_default()
                })
                .collect();
            if src_row_id_col.is_some() {
                let rid: i64 = row.get(col_count)?;
                Ok((cells, Some(rid as usize)))
            } else {
                Ok((cells, None))
            }
        })?
        .collect::<Result<Vec<_>, _>>()?
        .into_iter()
        .map(|(cells, rid)| {
            if let Some(rid) = rid {
                row_ids.push(rid);
            }
            cells
        })
        .collect();

    Ok(DataRange {
        rows,
        total_rows,
        generation,
        row_ids: src_row_id_col.map(|_| row_ids),
    })
}

/// Where the row that the `#` column numbers `row_number` is in the current
/// view; `None` when it isn't there. Off the main thread, as it waits for a
/// running query.
#[tauri::command(async)]
pub fn find_row(
    tab_id: String,
    row_number: usize,
    state: tauri::State<'_, DuckDBState>,
) -> Result<Option<usize>, CommandError> {
    let session = state.session(&tab_id)?;
    find_row_for_session(&session, row_number).map_err(CommandError::from)
}

pub(crate) fn find_row_for_session(
    session: &TabSession,
    row_number: usize,
) -> Result<Option<usize>, CsvError> {
    let Some(row_id) = row_number.checked_sub(1) else {
        return Ok(None);
    };
    let conn = session.conn.lock().unwrap();
    let (table, _generation, src_row_id_col) = session.current_view();
    let ordinal = view::ordinal_col(&table);
    // Without the original numbers, `#` counts the rows of the view.
    let numbered_by = src_row_id_col.as_deref().unwrap_or(ordinal);
    // A query can repeat a row: the first one.
    let sql = format!("SELECT MIN({ordinal}) FROM {table} WHERE {numbered_by} = ?");
    Ok(conn.query_row(&sql, [row_id as i64], |r| r.get(0))?)
}

/// Fetches from `csv_data` directly — a thin shim over `get_data_range_in`
/// for the tests (generation 0, `csv_data`'s own
/// `__row_id` doubling as the source-row-id column since there's no view
/// pipeline narrowing anything).
#[cfg(test)]
fn get_data_range(
    conn: &Connection,
    start_row: usize,
    end_row: usize,
) -> Result<DataRange, CsvError> {
    let total_rows: usize =
        conn.query_row(&format!("SELECT COUNT(*) FROM {BASE_TABLE}"), [], |r| {
            r.get(0)
        })?;
    get_data_range_in(
        conn,
        BASE_TABLE,
        Some(ROW_ID),
        total_rows,
        0,
        start_row,
        end_row,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::{file::load_csv, search::search};

    #[test]
    fn search_hit_row_is_the_same_row_get_data_range_returns() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../test-data/small.csv");
        let (conn, _metadata) = load_csv(path, None).expect("small.csv should load");

        let response = search(&conn, "Sapporo").expect("search should not error");
        assert!(
            !response.hits.is_empty(),
            "fixture should contain 'Sapporo'"
        );

        for hit in &response.hits {
            let range = get_data_range(&conn, hit.row, hit.row + 1)
                .expect("range fetch for a hit row should not error");
            let cell = &range.rows[0][hit.column];
            assert!(
                cell.contains("Sapporo"),
                "row {} col {} from search_csv should match the same cell via \
                 get_csv_data_range, got {:?} — row indices desynced",
                hit.row,
                hit.column,
                cell
            );
        }
    }

    #[test]
    fn fetches_the_requested_row_range_in_order() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../test-data/small.csv");
        let (conn, metadata) = load_csv(path, None).expect("small.csv should load");

        let range = get_data_range(&conn, 0, 5).expect("range fetch should not error");

        assert_eq!(range.total_rows, 100);
        assert_eq!(range.rows.len(), 5);
        assert_eq!(range.rows[0].len(), metadata.total_columns);
        // small.csv's id column is 1, 2, 3, ... in file order.
        assert_eq!(range.rows[0][0], "1");
        assert_eq!(range.rows[4][0], "5");
    }

    #[test]
    fn caps_the_fetch_at_max_rows_per_fetch() {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../test-data/tab_delimited.tsv"
        );
        let (conn, _metadata) = load_csv(path, None).expect("tab_delimited.tsv should load");

        let range = get_data_range(&conn, 0, 10_000).expect("range fetch should not error");

        assert_eq!(range.rows.len(), MAX_ROWS_PER_FETCH);
        assert_eq!(range.total_rows, 10_000);
    }

    #[test]
    fn returns_fewer_rows_near_the_end_of_the_table() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../test-data/small.csv");
        let (conn, _metadata) = load_csv(path, None).expect("small.csv should load");

        // Only 5 rows remain (indices 95..99) though the requested window asks for 10.
        let range = get_data_range(&conn, 95, 105).expect("range fetch should not error");

        assert_eq!(range.rows.len(), 5);
        assert_eq!(range.rows[4][0], "100");
    }

    #[test]
    fn row_ids_are_populated_from_the_source_row_id_column() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../test-data/small.csv");
        let (conn, _metadata) = load_csv(path, None).expect("small.csv should load");

        let range = get_data_range(&conn, 0, 5).expect("range fetch should not error");
        assert_eq!(range.row_ids, Some(vec![0, 1, 2, 3, 4]));
    }

    #[test]
    fn generation_is_echoed_back_on_the_range() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../test-data/small.csv");
        let (conn, _metadata) = load_csv(path, None).expect("small.csv should load");

        let range = get_data_range_in(&conn, BASE_TABLE, Some(ROW_ID), 100, 7, 0, 5)
            .expect("range fetch should not error");
        assert_eq!(range.generation, 7);
    }
}
