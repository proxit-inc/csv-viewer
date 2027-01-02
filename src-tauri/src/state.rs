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
    /// The files that tabs are waiting for. Always locked before `tabs`.
    loads: Mutex<HashMap<String, Load>>,
    next_load: AtomicU64,
    /// Held while a file loads, so that there is one at a time: each needs
    /// several times its size in memory, and "Reopen Tabs" asks for them all
    /// at once.
    pub loading: tauri::async_runtime::Mutex<()>,
}

struct Load {
    id: u64,
    path: PathBuf,
}

impl DuckDBState {
    pub fn new() -> Self {
        DuckDBState {
            tabs: Mutex::new(HashMap::new()),
            loads: Mutex::new(HashMap::new()),
            next_load: AtomicU64::new(0),
            loading: tauri::async_runtime::Mutex::new(()),
        }
    }

    /// Notes that `tab_id` waits for `path`, in place of what it waited for
    /// before, and returns the ID of this load.
    pub fn start_load(&self, tab_id: &str, path: &str) -> u64 {
        let id = self.next_load.fetch_add(1, Ordering::SeqCst);
        let load = Load {
            id,
            path: path.into(),
        };
        self.loads.lock().unwrap().insert(tab_id.to_string(), load);
        id
    }

    /// Whether the tab still waits for this load: it may have been closed, or
    /// reloaded with other options.
    pub fn is_awaited(&self, tab_id: &str, load: u64) -> bool {
        let loads = self.loads.lock().unwrap();
        loads.get(tab_id).is_some_and(|l| l.id == load)
    }

    /// Ends a load, and gives the tab its session unless the load failed. The
    /// session is dropped, with all its data, when the tab doesn't wait for it
    /// any more.
    pub fn finish_load(
        &self,
        tab_id: &str,
        load: u64,
        session: Option<TabSession>,
    ) -> Result<(), CsvError> {
        let mut loads = self.loads.lock().unwrap();
        if loads.get(tab_id).is_none_or(|l| l.id != load) {
            return Err(CsvError::TabNotFound {
                tab_id: tab_id.to_string(),
            });
        }
        loads.remove(tab_id);
        let replaced = session.and_then(|session| {
            let mut tabs = self.tabs.lock().unwrap();
            tabs.insert(tab_id.to_string(), Arc::new(session))
        });
        // Freeing the data of a large file takes a while.
        drop(loads);
        drop(replaced);
        Ok(())
    }

    /// Takes the tab away, also from a load that is still running.
    pub fn close(&self, tab_id: &str) -> Option<Arc<TabSession>> {
        let mut loads = self.loads.lock().unwrap();
        loads.remove(tab_id);
        self.tabs.lock().unwrap().remove(tab_id)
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

    /// The files open or loading in all tabs, which an export must not write
    /// to.
    pub fn source_paths(&self) -> Vec<PathBuf> {
        let loads = self.loads.lock().unwrap();
        let tabs = self.tabs.lock().unwrap();
        let open = tabs.values().filter_map(|t| t.source.clone());
        open.chain(loads.values().map(|l| l.path.clone())).collect()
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

    fn session_with_rows(rows: usize) -> Option<TabSession> {
        let conn = Connection::open_in_memory().unwrap();
        Some(TabSession::new(conn, rows, vec![]))
    }

    #[test]
    fn a_load_gives_the_tab_its_session() {
        let state = DuckDBState::new();
        let load = state.start_load("t", "/a.csv");
        assert!(state.is_awaited("t", load));
        assert_eq!(state.source_paths(), [PathBuf::from("/a.csv")]);
        state
            .finish_load("t", load, session_with_rows(1))
            .expect("the tab waits for it");
        assert!(!state.is_awaited("t", load));
        assert_eq!(state.session("t").unwrap().base_total_rows, 1);
    }

    #[test]
    fn a_tab_closed_while_loading_keeps_no_session() {
        let state = DuckDBState::new();
        let load = state.start_load("t", "/a.csv");
        assert!(state.close("t").is_none());
        assert!(!state.is_awaited("t", load));
        assert!(state.finish_load("t", load, session_with_rows(1)).is_err());
        assert!(state.session("t").is_err());
        assert!(state.source_paths().is_empty());
    }

    #[test]
    fn only_the_latest_load_of_a_tab_counts() {
        let state = DuckDBState::new();
        let first = state.start_load("t", "/a.csv");
        let second = state.start_load("t", "/a.csv");
        state
            .finish_load("t", second, session_with_rows(2))
            .unwrap();
        assert!(state.finish_load("t", first, session_with_rows(1)).is_err());
        assert_eq!(state.session("t").unwrap().base_total_rows, 2);
    }

    #[test]
    fn a_failed_reload_keeps_the_session_there_was() {
        let state = DuckDBState::new();
        let load = state.start_load("t", "/a.csv");
        state.finish_load("t", load, session_with_rows(1)).unwrap();
        let reload = state.start_load("t", "/a.csv");
        state.finish_load("t", reload, None).unwrap();
        assert_eq!(state.session("t").unwrap().base_total_rows, 1);
        assert!(state.source_paths().is_empty());
    }
}
