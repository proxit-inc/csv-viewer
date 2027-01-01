use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use duckdb::{Connection, InterruptHandle};

use crate::commands::view::{BASE_TABLE, ROW_ID};
use crate::csv::quotes::BrokenQuotes;
use crate::types::CsvError;

pub struct DuckDBState {
    pub tabs: Mutex<HashMap<String, Arc<TabSession>>>,
}

impl DuckDBState {
    pub fn new() -> Self {
        DuckDBState {
            tabs: Mutex::new(HashMap::new()),
        }
    }

    /// Looks up a tab's session and clones the `Arc`, dropping the map lock
    /// before returning — every command needs this same lock-get-clone-drop
    /// sequence so it can hold the tab's own connection lock afterward
    /// without also holding the (unrelated) tabs-map lock.
    pub fn session(&self, tab_id: &str) -> Result<Arc<TabSession>, CsvError> {
        self.tabs
            .lock()
            .unwrap()
            .get(tab_id)
            .cloned()
            .ok_or_else(|| CsvError::TabNotFound {
                tab_id: tab_id.to_string(),
            })
    }

    /// The files open in all tabs, which an export must not write to.
    pub fn source_paths(&self) -> Vec<PathBuf> {
        let tabs = self.tabs.lock().unwrap();
        tabs.values().filter_map(|t| t.source.clone()).collect()
    }
}

/// A tab's DuckDB connection plus whatever view (`csv_data`, or a
/// materialized `csv_result`) the grid currently reads. `generation` lives
/// here rather than on `ResultView` so it's meaningful even when `result` is
/// `None` (viewing `csv_data` directly is generation 0).
pub struct TabSession {
    pub conn: Arc<Mutex<Connection>>,
    /// Taken once at load rather than from `conn` when a query starts: that
    /// would wait for the lock, so a preview could never see that an apply is
    /// holding it and report `busy`.
    pub interrupt_handle: Arc<InterruptHandle>,
    pub result: Mutex<Option<ResultView>>,
    generation: AtomicU64,
    searches: AtomicU64,
    /// Row count of `csv_data` captured at load time, used by `apply_query`'s
    /// post-execution catalog check to detect a query that mutated the
    /// source table (see docs/SEARCH_ARCHITECTURE.md §4-2).
    pub base_total_rows: usize,
    pub base_columns: Vec<String>,
    /// The file the tab was loaded from; `None` only in tests.
    pub source: Option<PathBuf>,
    /// Found at load, for `diagnose`.
    pub broken_quotes: BrokenQuotes,
}

/// A materialized `csv_result` — the outcome of the most recently applied
/// `where`/`sql` query. Deliberately minimal: this is the state
/// `get_csv_data_range`/`current_view` need to keep reading the right table
/// on every scroll. The richer snapshot returned to the frontend at apply
/// time (columns, truncated, description, ...) is `QueryOutcome`, which the
/// frontend holds onto itself rather than the backend re-deriving it later.
#[derive(Debug, Clone)]
pub struct ResultView {
    pub table: String,
    pub total_rows: usize,
    /// `Some(ROW_ID)` or `Some(SRC_ROW_ID)` when the view still carries the
    /// original file row number (see `view::source_row_id_col` for which
    /// name means what), `None` for e.g. an aggregation result.
    pub src_row_id_col: Option<&'static str>,
}

impl TabSession {
    pub fn new(conn: Connection, base_total_rows: usize, base_columns: Vec<String>) -> Self {
        TabSession {
            interrupt_handle: conn.interrupt_handle(),
            conn: Arc::new(Mutex::new(conn)),
            result: Mutex::new(None),
            generation: AtomicU64::new(0),
            searches: AtomicU64::new(0),
            base_total_rows,
            base_columns,
            source: None,
            broken_quotes: BrokenQuotes::default(),
        }
    }

    pub fn generation(&self) -> u64 {
        self.generation.load(Ordering::SeqCst)
    }

    pub fn bump_generation(&self) -> u64 {
        self.generation.fetch_add(1, Ordering::SeqCst) + 1
    }

    /// Ends the search that is running, if any, and returns the new one's ID.
    pub fn start_search(&self) -> u64 {
        self.searches.fetch_add(1, Ordering::SeqCst) + 1
    }

    pub fn is_latest_search(&self, id: u64) -> bool {
        self.searches.load(Ordering::SeqCst) == id
    }

    /// `(table, generation, source_row_id_column)` for whatever the grid
    /// should currently read: the materialized `csv_result` if one exists,
    /// else the raw `csv_data` table.
    pub fn current_view(&self) -> (String, u64, Option<String>) {
        let result = self.result.lock().unwrap();
        match result.as_ref() {
            Some(view) => (
                view.table.clone(),
                self.generation(),
                view.src_row_id_col.map(str::to_string),
            ),
            None => (
                BASE_TABLE.to_string(),
                self.generation(),
                Some(ROW_ID.to_string()),
            ),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_returns_tab_not_found_for_an_unknown_tab() {
        let state = DuckDBState::new();
        let result = state.session("does-not-exist");
        match result {
            Err(CsvError::TabNotFound { tab_id }) => assert_eq!(tab_id, "does-not-exist"),
            _ => panic!("expected CsvError::TabNotFound"),
        }
    }
}
