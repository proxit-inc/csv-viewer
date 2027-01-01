//! Whether the grid marks the characters that can't be seen, such as a space
//! at the end of a value.

use tauri::{AppHandle, Emitter, Manager};

use crate::menu;
use crate::settings::SettingsStore;

pub fn toggle(app: &AppHandle) {
    let shown = app.state::<SettingsStore>().get().show_invisibles;
    set_show_invisibles(!shown, app.clone());
}

#[tauri::command]
pub fn get_show_invisibles(settings: tauri::State<'_, SettingsStore>) -> bool {
    settings.get().show_invisibles
}

#[tauri::command]
pub fn set_show_invisibles(show: bool, app: AppHandle) {
    app.state::<SettingsStore>()
        .update(|s| s.show_invisibles = show);
    let _ = app.emit("show-invisibles", show);
    menu::refresh(&app);
}
