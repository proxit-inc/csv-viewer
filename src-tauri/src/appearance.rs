//! Light or dark: as chosen in the settings, otherwise as macOS is. The page
//! follows by itself (`prefers-color-scheme`); the window needs its title bar
//! painted.

use serde::{Deserialize, Serialize};
use tauri::{window::Color, AppHandle, Manager, Theme, WebviewWindow};

use crate::menu;
use crate::settings::SettingsStore;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Appearance {
    Light,
    Dark,
}

impl From<Appearance> for Theme {
    fn from(appearance: Appearance) -> Self {
        match appearance {
            Appearance::Light => Theme::Light,
            Appearance::Dark => Theme::Dark,
        }
    }
}

/// `--col-surface` in index.css: the title bar is see-through, so this joins it
/// to the toolbar.
const fn title_bar(theme: Theme) -> Color {
    match theme {
        Theme::Dark => Color(0x2b, 0x2b, 0x2b, 0xff),
        _ => Color(0xf5, 0xf5, 0xf5, 0xff),
    }
}

pub fn paint(window: &WebviewWindow, theme: Theme) {
    if let Err(e) = window.set_background_color(Some(title_bar(theme))) {
        eprintln!("Cannot paint the title bar: {e}");
    }
}

pub fn apply(window: &WebviewWindow) -> tauri::Result<()> {
    let chosen = window.state::<SettingsStore>().get().appearance;
    window.set_theme(chosen.map(Theme::from))?;
    paint(window, window.theme()?);
    Ok(())
}

/// `None` follows the system.
pub fn choose(app: &AppHandle, appearance: Option<Appearance>) {
    app.state::<SettingsStore>()
        .update(|s| s.appearance = appearance);
    if let Some(window) = app.get_webview_window("main") {
        if let Err(e) = apply(&window) {
            eprintln!("Cannot change the appearance: {e}");
        }
    }
    // Also without a change: a click has moved the check mark.
    menu::refresh(app);
}

#[tauri::command]
pub fn set_appearance(appearance: Option<Appearance>, app: AppHandle) {
    choose(&app, appearance);
}
