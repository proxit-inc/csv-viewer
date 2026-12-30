//! Files opened from outside the window: Finder, the Dock icon, and the
//! "Open Recent" menu.

use std::path::Path;
use std::sync::Mutex;

use tauri::menu::{Menu, MenuEvent, MenuItem, MenuItemKind, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::settings::SettingsStore;

const RECENT_ITEM_PREFIX: &str = "open-recent:";
const CLEAR_RECENT_ID: &str = "clear-recent";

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

pub struct RecentMenu(Submenu<Wry>);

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
    if let Some(menu) = app.try_state::<RecentMenu>() {
        if let Err(e) = fill_recent_menu(app, &menu.0, &recent) {
            eprintln!("Cannot update the Open Recent menu: {e}");
        }
    }
}

/// Tauri's default menu bar, plus File > Open Recent.
pub fn set_up_menu(app: &AppHandle) -> tauri::Result<()> {
    let menu = Menu::default(app)?;
    let recent_menu = Submenu::new(app, "Open Recent", true)?;
    fill_recent_menu(
        app,
        &recent_menu,
        &app.state::<SettingsStore>().get().recent_files,
    )?;
    for item in menu.items()? {
        if let MenuItemKind::Submenu(submenu) = item {
            if submenu.text()? == "File" {
                submenu.insert_items(&[&recent_menu, &PredefinedMenuItem::separator(app)?], 0)?;
            }
        }
    }
    app.set_menu(menu)?;
    app.manage(RecentMenu(recent_menu));
    Ok(())
}

fn fill_recent_menu(
    app: &AppHandle,
    menu: &Submenu<Wry>,
    recent_files: &[String],
) -> tauri::Result<()> {
    while menu.remove_at(0)?.is_some() {}
    for path in recent_files {
        let id = format!("{RECENT_ITEM_PREFIX}{path}");
        menu.append(&MenuItem::with_id(
            app,
            id,
            menu_label(path),
            true,
            None::<&str>,
        )?)?;
    }
    if !recent_files.is_empty() {
        menu.append(&PredefinedMenuItem::separator(app)?)?;
    }
    menu.append(&MenuItem::with_id(
        app,
        CLEAR_RECENT_ID,
        "Clear Menu",
        !recent_files.is_empty(),
        None::<&str>,
    )?)
}

/// "name — folder", so files of the same name can be told apart.
fn menu_label(path: &str) -> String {
    let path = Path::new(path);
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let folder = path.parent().unwrap_or(path).to_string_lossy();
    // A single & marks a keyboard shortcut in menu text.
    format!("{name} — {folder}").replace('&', "&&")
}

pub fn on_menu_event(app: &AppHandle, event: MenuEvent) {
    let id = event.id().as_ref();
    if let Some(path) = id.strip_prefix(RECENT_ITEM_PREFIX) {
        request_open(app, vec![path.to_string()]);
    } else if id == CLEAR_RECENT_ID
        && app
            .state::<SettingsStore>()
            .update(|s| s.recent_files.clear())
    {
        recent_files_changed(app);
    }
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

    #[test]
    fn menu_label_shows_the_folder_and_keeps_ampersands() {
        assert_eq!(menu_label("/tmp/R&D/売上.csv"), "売上.csv — /tmp/R&&D");
    }
}
