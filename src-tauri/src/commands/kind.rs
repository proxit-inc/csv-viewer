//! Whether a column holds numbers or dates. Every column is loaded as text,
//! and stays text on screen; this is for how it is sorted and aligned.

use duckdb::Connection;

use crate::{commands::view::quote_ident, types::CsvError};

/// A column that isn't of a kind nearly always shows it in its first rows.
const FIRST_ROWS: usize = 10_000;

/// What `column` is ordered by: numbers and dates by their value when all of
/// them can be read as such, otherwise its text.
pub(super) fn sort_expr(conn: &Connection, table: &str, column: &str) -> Result<String, CsvError> {
    let text = format!("\"{}\"::VARCHAR", quote_ident(column));
    for value in [as_number(&text), as_date(&text)] {
        let pair = [(text.as_str(), value.as_str())];
        let in_first_rows = readable(conn, &first_rows(table), &pair)?[0];
        if in_first_rows != Some(false) && readable(conn, table, &pair)?[0] == Some(true) {
            return Ok(value);
        }
    }
    Ok(format!("\"{}\"", quote_ident(column)))
}

/// The positions of the columns in `columns` that hold only numbers in the
/// first rows. That is enough to align them: reading all of a wide file again
/// would be felt when opening it.
pub(super) fn numeric_columns(
    conn: &Connection,
    table: &str,
    columns: &[String],
) -> Result<Vec<usize>, CsvError> {
    let exprs: Vec<_> = columns
        .iter()
        .map(|c| format!("\"{}\"::VARCHAR", quote_ident(c)))
        .map(|text| (as_number(&text), text))
        .collect();
    let pairs: Vec<_> = exprs
        .iter()
        .map(|(n, t)| (t.as_str(), n.as_str()))
        .collect();
    let readable = readable(conn, &first_rows(table), &pairs)?;
    Ok((0..columns.len())
        .filter(|i| readable[*i] == Some(true))
        .collect())
}

fn first_rows(table: &str) -> String {
    format!("(SELECT * FROM {table} LIMIT {FIRST_ROWS})")
}

/// NULL when `text` isn't a number.
fn as_number(text: &str) -> String {
    format!("TRY_CAST({text} AS DOUBLE)")
}

/// NULL when `text` isn't a date with the year first. `1/2/2026` is left out:
/// it can be in January or in February.
fn as_date(text: &str) -> String {
    let formats = ["%Y/%m/%d", "%Y-%m-%d", "%Y.%m.%d", "%Y年%m月%d日"]
        .iter()
        .flat_map(|date| ["", " %H:%M", " %H:%M:%S"].map(|time| format!("'{date}{time}'")))
        .collect::<Vec<_>>()
        .join(", ");
    // `%Y` alone would read 1/2/26 as a day in the year 1.
    format!(
        "CASE WHEN regexp_matches({text}, '^\\d{{4}}\\D') THEN try_strptime({text}, [{formats}]) END"
    )
}

/// For each `(text, value)`, whether all texts have a value; `None` when there
/// is no text. Empty cells don't count.
fn readable(
    conn: &Connection,
    source: &str,
    pairs: &[(&str, &str)],
) -> Result<Vec<Option<bool>>, CsvError> {
    if pairs.is_empty() {
        return Ok(vec![]);
    }
    let select = pairs
        .iter()
        .map(|(text, value)| format!("count(nullif({text}, '')), count({value})"))
        .collect::<Vec<_>>()
        .join(", ");
    Ok(
        conn.query_row(&format!("SELECT {select} FROM {source}"), [], |row| {
            (0..pairs.len())
                .map(|i| {
                    let (filled, values): (usize, usize) = (row.get(i * 2)?, row.get(i * 2 + 1)?);
                    Ok((filled > 0).then_some(filled == values))
                })
                .collect()
        })?,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with_values(values: &[&str]) -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE t (\"a\"\"b\" VARCHAR)")
            .unwrap();
        for value in values {
            conn.execute("INSERT INTO t VALUES (?)", [value]).unwrap();
        }
        conn
    }

    fn sorted(values: &[&str]) -> Vec<String> {
        let conn = with_values(values);
        let expr = sort_expr(&conn, "t", "a\"b").unwrap();
        let mut stmt = conn
            .prepare(&format!("SELECT * FROM t ORDER BY {expr} NULLS LAST"))
            .unwrap();
        let rows = stmt.query_map([], |r| r.get(0)).unwrap();
        rows.collect::<Result<_, _>>().unwrap()
    }

    #[test]
    fn dates_are_sorted_by_day() {
        for dates in [
            ["2026/1/2", "2026/1/10", "2026/10/1", ""],
            ["2026-1-2", "2026-01-10", "2026-10-1", ""],
            ["2025.12.31", "2026.1.2", "2026.1.10", ""],
            ["2026年1月2日", "2026年1月10日", "2026年10月1日", ""],
            ["2026/1/2 9:05", "2026/1/2 10:00", "2026/1/2 10:00:01", ""],
            // Written in different ways.
            ["2026/1/2", "2026-01-03", "2026年1月4日", ""],
        ] {
            let mut shuffled = dates;
            shuffled.reverse();
            assert_eq!(sorted(&shuffled), dates);
        }
    }

    #[test]
    fn a_column_with_anything_else_is_sorted_as_text() {
        for texts in [
            ["2026/1/10", "2026/1/2", "unknown"],
            ["2026/1/10", "2026/1/2", "2026/2/30"],
            // It isn't clear which one is the month, or the year.
            ["1/10/2026", "1/2/2026", "1/3/2026"],
            ["01/10/26", "01/2/26", "01/3/26"],
        ] {
            let mut shuffled = texts;
            shuffled.reverse();
            assert_eq!(sorted(&shuffled), texts);
        }
    }

    #[test]
    fn values_after_the_first_rows_count_for_sorting() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(&format!(
            "CREATE TABLE t AS SELECT if(range < {FIRST_ROWS}, '1', 'x') AS text, \
             if(range < {FIRST_ROWS}, '', '1') AS number FROM range({FIRST_ROWS} + 1)"
        ))
        .unwrap();
        assert_eq!(sort_expr(&conn, "t", "text").unwrap(), "\"text\"");
        assert!(sort_expr(&conn, "t", "number").unwrap().contains("DOUBLE"));
    }

    #[test]
    fn finds_the_columns_with_only_numbers() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE t AS SELECT range::VARCHAR AS n, 'x' AS text, NULL::VARCHAR AS empty, \
             if(range < 9, '-1.5e3', '') AS some, if(range < 9, '1', 'x') AS mixed, \
             range * 1.5 AS typed FROM range(10)",
        )
        .unwrap();
        let columns = ["n", "text", "empty", "some", "mixed", "typed"].map(String::from);
        assert_eq!(numeric_columns(&conn, "t", &columns).unwrap(), [0, 3, 5]);
        assert!(numeric_columns(&conn, "t", &[]).unwrap().is_empty());
    }
}
