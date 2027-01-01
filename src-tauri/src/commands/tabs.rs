//! The tabs of the last run, to open them again.

use std::path::Path;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::menu;
use crate::settings::SettingsStore;

/// Paths only, in the order of the tabs.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct OpenTabs {
    pub files: Vec<String>,
    /// The file of the tab in front.
    pub active: Option<String>,
}

#[derive(Debug, Default, PartialEq, Serialize)]
pub struct LastTabs {
    #[serde(flatten)]
    tabs: OpenTabs,
    /// Files that are gone.
    missing: Vec<String>,
}

/// What was open when the app was last quit, until the page has asked for it.
/// Read at the start, because the page soon saves its own tabs.
pub struct TabsToReopen(Mutex<OpenTabs>);

impl TabsToReopen {
    pub fn new(settings: &SettingsStore) -> Self {
        let settings = settings.get();
        TabsToReopen(Mutex::new(if settings.start_empty {
            OpenTabs::default()
        } else {
            settings.open_tabs
        }))
    }

    fn take(&self) -> LastTabs {
        let mut tabs = std::mem::take(&mut *self.0.lock().unwrap());
        let (files, missing) = tabs
            .files
            .into_iter()
            .partition(|path| Path::new(path).exists());
        tabs.files = files;
        LastTabs { tabs, missing }
    }
}

/// Off the main thread: looking for a file on a network drive can take long.
#[tauri::command(async)]
pub fn take_last_tabs(tabs: tauri::State<'_, TabsToReopen>) -> LastTabs {
    tabs.take()
}

#[tauri::command]
pub fn set_open_tabs(tabs: OpenTabs, settings: tauri::State<'_, SettingsStore>) {
    settings.update(|s| s.open_tabs = tabs);
}

pub fn toggle_reopening(app: &AppHandle) {
    app.state::<SettingsStore>()
        .update(|s| s.start_empty = !s.start_empty);
    menu::refresh(app);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store(start_empty: bool, files: &[&str]) -> SettingsStore {
        let file = std::env::temp_dir().join(format!("csv-viewer-tabs-{}", uuid::Uuid::new_v4()));
        let json = serde_json::json!({
            "startEmpty": start_empty,
            "openTabs": { "files": files, "active": files[0] },
        });
        std::fs::write(&file, json.to_string()).unwrap();
        let store = SettingsStore::load(file.clone());
        std::fs::remove_file(file).unwrap();
        store
    }

    #[test]
    fn hands_over_the_last_tabs_once_and_tells_which_are_gone() {
        let here = concat!(env!("CARGO_MANIFEST_DIR"), "/Cargo.toml");
        let tabs = TabsToReopen::new(&store(false, &[here, "/gone.csv"]));
        let last = tabs.take();
        assert_eq!(last.tabs.files, [here]);
        assert_eq!(last.tabs.active.as_deref(), Some(here));
        assert_eq!(last.missing, ["/gone.csv"]);
        assert_eq!(tabs.take(), LastTabs::default());
    }

    #[test]
    fn starts_empty_when_reopening_is_turned_off() {
        let tabs = TabsToReopen::new(&store(true, &["/gone.csv"]));
        assert_eq!(tabs.take(), LastTabs::default());
    }
}
