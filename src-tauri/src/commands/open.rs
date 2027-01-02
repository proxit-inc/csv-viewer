//! Files opened from outside the window (Finder, the Dock icon, the "Open
//! Recent" menu), and the list of recent files.

use std::path::Path;
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};

use crate::menu;
use crate::settings::SettingsStore;
use crate::types::{CommandError, CsvError};

/// Paths waiting for the frontend. When a double-click in Finder starts the
/// app, they arrive before the page can listen for events, so the page also
/// collects them once it is ready.
#[derive(Default)]
pub struct PendingFiles(Mutex<Vec<String>>);

impl PendingFiles {
    fn add(&self, paths: impl IntoIterator<Item = String>) {
        let mut pending = self.0.lock().unwrap();
        for path in paths {
            if !pending.contains(&path) {
                pending.push(path);
            }
        }
    }

    fn take(&self) -> Vec<String> {
        std::mem::take(&mut *self.0.lock().unwrap())
    }
}

/// Hands `paths` to the frontend and brings the window forward.
pub fn request_open(app: &AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    app.state::<PendingFiles>().add(paths);
    let _ = app.emit("open-files", ());
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[tauri::command]
pub fn take_pending_files(pending: tauri::State<'_, PendingFiles>) -> Vec<String> {
    pending.take()
}

#[tauri::command]
pub fn get_recent_files(settings: tauri::State<'_, SettingsStore>) -> Vec<String> {
    settings.get().recent_files
}

#[tauri::command]
pub fn get_default_encoding(settings: tauri::State<'_, SettingsStore>) -> Option<String> {
    settings.get().default_encoding
}

#[tauri::command]
pub fn set_default_encoding(encoding: Option<String>, settings: tauri::State<'_, SettingsStore>) {
    settings.update(|s| s.default_encoding = encoding);
}

pub fn file_opened(app: &AppHandle, path: &str) {
    if app
        .state::<SettingsStore>()
        .update(|s| s.add_recent_file(path))
    {
        recent_files_changed(app);
    }
}

/// Drops a file that is gone from the list. One that exists but can't be read
/// stays: it may just be a permission or encoding problem.
pub fn file_failed(app: &AppHandle, path: &str) {
    if !Path::new(path).exists()
        && app
            .state::<SettingsStore>()
            .update(|s| s.remove_recent_file(path))
    {
        recent_files_changed(app);
    }
}

fn recent_files_changed(app: &AppHandle) {
    let recent = app.state::<SettingsStore>().get().recent_files;
    let _ = app.emit("recent-files", &recent);
    // The menu bar belongs to the main thread; files load on another.
    let handle = app.clone();
    if let Err(e) = app.run_on_main_thread(move || menu::refresh(&handle)) {
        eprintln!("Cannot update the menu bar: {e}");
    }
}

pub fn clear_recent_files(app: &AppHandle) {
    if app
        .state::<SettingsStore>()
        .update(|s| s.recent_files.clear())
    {
        recent_files_changed(app);
    }
}

/// Opens the file's folder in Finder with the file selected. Off the main
/// thread, which would freeze the window while a network drive answers.
#[tauri::command(async)]
pub fn show_in_finder(path: String) -> Result<(), CommandError> {
    // `open` only says so on stderr, in English.
    std::fs::metadata(&path).map_err(CsvError::unreadable)?;
    let status = std::process::Command::new("/usr/bin/open")
        .args(["-R", &path])
        .status()
        .map_err(|e| CsvError::Internal {
            detail: e.to_string(),
        })?;
    if !status.success() {
        return Err(CsvError::Internal {
            detail: format!("Finder could not be opened ({status})"),
        }
        .into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pending_files_are_handed_over_once_and_without_repeats() {
        let pending = PendingFiles::default();
        pending.add(["/a.csv".to_string(), "/b.csv".to_string()]);
        pending.add(["/a.csv".to_string()]);
        assert_eq!(pending.take(), ["/a.csv", "/b.csv"]);
        assert!(pending.take().is_empty());
    }
}
