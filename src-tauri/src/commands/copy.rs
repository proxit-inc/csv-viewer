use std::ops::Range;
use std::sync::Arc;

use crate::{
    commands::view,
    state::{DuckDBState, TabSession},
    types::{CommandError, CopyFormat, CopyRequest, CsvError},
};

/// The clipboard holds the whole text in memory, so a copy has to stop
/// somewhere. One column of the largest result (`sql::MAX_RESULT_ROWS`) fits.
const MAX_COPY_CELLS: usize = 1_000_000;

/// The selected cells as text for the clipboard. The grid only holds the rows
/// around the viewport, so the text has to be built here.
#[tauri::command]
pub async fn copy_cells(
    tab_id: String,
    request: CopyRequest,
    state: tauri::State<'_, DuckDBState>,
) -> Result<String, CommandError> {
    let session: Arc<TabSession> = state.session(&tab_id)?;
    tauri::async_runtime::spawn_blocking(move || copy(&session, &request))
        .await
        .map_err(CsvError::from)?
        .map_err(CommandError::from)
}

fn copy(session: &TabSession, request: &CopyRequest) -> Result<String, CsvError> {
    let conn = session.conn.lock().unwrap();
    let (table, generation, _) = session.current_view();
    // Row and column numbers mean something else in another view, so unlike
    // paging this can't answer from whatever is current.
    if generation != request.generation {
        return Err(CsvError::CopyViewChanged);
    }

    let Range { start, end } = request.start_row..request.end_row;
    let columns = view::display_columns(&conn, &table)?;
    let columns = view::pick_columns(&columns, &request.columns)
        .filter(|_| start < end)
        .ok_or_else(|| CsvError::invalid_request("the selection is outside the table"))?;

    let cells = (end - start).saturating_mul(columns.len());
    if cells > MAX_COPY_CELLS {
        return Err(CsvError::CopyTooManyCells {
            cells,
            max: MAX_COPY_CELLS,
        });
    }

    let select = columns
        .iter()
        .map(|c| format!("\"{}\"::VARCHAR", view::quote_ident(c)))
        .collect::<Vec<_>>()
        .join(", ");
    let sql = format!(
        "SELECT {select} FROM {table} ORDER BY {} LIMIT {} OFFSET {start}",
        view::ordinal_col(&table),
        end - start,
    );

    let mut text = String::new();
    match request.format {
        CopyFormat::Tsv => {}
        CopyFormat::TsvWithHeaders => push_tsv_row(&mut text, &columns),
        CopyFormat::Markdown => {
            push_markdown_row(&mut text, &columns);
            text.push('|');
            text.push_str(&" --- |".repeat(columns.len()));
            text.push('\n');
        }
    }

    let mut stmt = conn.prepare(&sql)?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let values = (0..columns.len())
            .map(|i| Ok(row.get::<_, Option<String>>(i)?.unwrap_or_default()))
            .collect::<Result<Vec<String>, duckdb::Error>>()?;
        match request.format {
            CopyFormat::Tsv | CopyFormat::TsvWithHeaders => push_tsv_row(&mut text, &values),
            CopyFormat::Markdown => push_markdown_row(&mut text, &values),
        }
    }
    // No trailing line break: a single copied cell pastes as just its value.
    text.pop();
    Ok(text)
}

/// Quoted the way Excel and Numbers read pasted text: a tab or line break
/// would otherwise start a new cell, and a leading quote would be taken as the
/// start of a quoted value.
fn push_tsv_row(out: &mut String, values: &[String]) {
    for (i, value) in values.iter().enumerate() {
        if i > 0 {
            out.push('\t');
        }
        if value.contains(['\t', '\n', '\r']) || value.starts_with('"') {
            out.push('"');
            out.push_str(&value.replace('"', "\"\""));
            out.push('"');
        } else {
            out.push_str(value);
        }
    }
    out.push('\n');
}

fn push_markdown_row(out: &mut String, values: &[String]) {
    out.push('|');
    for value in values {
        let value = value
            .replace('|', "\\|")
            .replace("\r\n", "<br>")
            .replace(['\n', '\r'], "<br>");
        out.push(' ');
        out.push_str(&value);
        out.push_str(" |");
    }
    out.push('\n');
}

#[cfg(test)]
mod tests {
    use duckdb::Connection;

    use super::*;
    use crate::state::ResultView;

    fn session(values: &str) -> TabSession {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(&format!(
            "CREATE TABLE csv_data (__row_id INTEGER, code VARCHAR, \"no\"\"te\" VARCHAR);
             INSERT INTO csv_data VALUES {values};"
        ))
        .unwrap();
        TabSession::new(conn, 0, vec![])
    }

    fn request(rows: Range<usize>, columns: Range<usize>, format: CopyFormat) -> CopyRequest {
        CopyRequest {
            generation: 0,
            start_row: rows.start,
            end_row: rows.end,
            columns: columns.collect(),
            format,
        }
    }

    #[test]
    fn copies_a_range_in_row_order_and_keeps_leading_zeros() {
        let s = session("(2, '003', 'c'), (0, '001', 'a'), (1, '002', NULL)");
        assert_eq!(
            copy(&s, &request(0..3, 0..2, CopyFormat::Tsv)).unwrap(),
            "001\ta\n002\t\n003\tc"
        );
        assert_eq!(
            copy(&s, &request(1..2, 0..1, CopyFormat::Tsv)).unwrap(),
            "002"
        );
    }

    #[test]
    fn copies_columns_in_the_order_they_have_on_screen() {
        let s = session("(0, '001', 'a')");
        let pinned = CopyRequest {
            columns: vec![1, 0],
            ..request(0..1, 0..0, CopyFormat::TsvWithHeaders)
        };
        assert_eq!(copy(&s, &pinned).unwrap(), "no\"te\tcode\na\t001");
    }

    #[test]
    fn puts_the_selected_column_names_first_when_asked() {
        let s = session("(0, '001', 'a')");
        assert_eq!(
            copy(&s, &request(0..1, 1..2, CopyFormat::TsvWithHeaders)).unwrap(),
            "no\"te\na"
        );
    }

    #[test]
    fn quotes_values_that_would_split_into_other_cells() {
        let s = session("(0, E'a\\tb', E'x\\ny \"z\"'), (1, '\"q\"', '5\" disk')");
        assert_eq!(
            copy(&s, &request(0..2, 0..2, CopyFormat::Tsv)).unwrap(),
            "\"a\tb\"\t\"x\ny \"\"z\"\"\"\n\"\"\"q\"\"\"\t5\" disk"
        );
    }

    #[test]
    fn keeps_a_markdown_table_in_one_piece() {
        let s = session("(0, 'a|b', E'x\\r\\ny\\nz')");
        assert_eq!(
            copy(&s, &request(0..1, 0..2, CopyFormat::Markdown)).unwrap(),
            "| code | no\"te |\n| --- | --- |\n| a\\|b | x<br>y<br>z |"
        );
    }

    #[test]
    fn copies_from_the_applied_result_including_non_text_columns() {
        let s = session("(0, 'x', 'y')");
        s.conn
            .lock()
            .unwrap()
            .execute_batch(
                "CREATE TABLE csv_result AS
                 SELECT 0 AS __view_row_id, 'Tokyo' AS city, 42::BIGINT AS n",
            )
            .unwrap();
        *s.result.lock().unwrap() = Some(ResultView {
            table: view::RESULT_TABLE.to_string(),
            total_rows: 1,
            src_row_id_col: None,
        });
        assert_eq!(
            copy(&s, &request(0..1, 0..2, CopyFormat::Tsv)).unwrap(),
            "Tokyo\t42"
        );
    }

    #[test]
    fn refuses_a_selection_made_in_another_view() {
        let s = session("(0, '001', 'a')");
        s.bump_generation();
        let err = copy(&s, &request(0..1, 0..1, CopyFormat::Tsv)).unwrap_err();
        assert!(err.to_string().contains("select the cells again"), "{err}");
    }

    #[test]
    fn refuses_more_cells_than_the_limit_and_columns_that_do_not_exist() {
        let s = session("(0, '001', 'a')");
        let err = copy(&s, &request(0..500_001, 0..2, CopyFormat::Tsv)).unwrap_err();
        assert!(err.to_string().contains("1000002 cells"), "{err}");
        assert!(copy(&s, &request(0..1, 0..3, CopyFormat::Tsv)).is_err());
        assert!(copy(&s, &request(1..1, 0..1, CopyFormat::Tsv)).is_err());
    }
}
