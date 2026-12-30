//! The language of the window and the menu bar: the one chosen in the settings, otherwise the
//! system's.

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::menu;
use crate::settings::SettingsStore;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    En,
    Ja,
}

/// The first of the user's preferred languages that the app has.
fn first_supported(preferred: impl IntoIterator<Item = String>) -> Language {
    preferred
        .into_iter()
        .find_map(|tag| match tag.split(['-', '_']).next() {
            Some("ja") => Some(Language::Ja),
            Some("en") => Some(Language::En),
            _ => None,
        })
        .unwrap_or(Language::En)
}

#[cfg(target_os = "macos")]
fn preferred_languages() -> Vec<String> {
    objc2_foundation::NSLocale::preferredLanguages()
        .iter()
        .map(|tag| tag.to_string())
        .collect()
}

#[cfg(not(target_os = "macos"))]
fn preferred_languages() -> Vec<String> {
    Vec::new()
}

pub fn current(settings: &SettingsStore) -> Language {
    settings
        .get()
        .language
        .unwrap_or_else(|| first_supported(preferred_languages()))
}

#[tauri::command]
pub fn get_language(settings: tauri::State<'_, SettingsStore>) -> Language {
    current(&settings)
}

/// `None` follows the system.
pub fn choose(app: &AppHandle, language: Option<Language>) {
    let settings = app.state::<SettingsStore>();
    if settings.update(|s| s.language = language) {
        let _ = app.emit("language-changed", current(&settings));
    }
    // Also without a change: a click has moved the check mark.
    menu::refresh(app);
}

#[tauri::command]
pub fn set_language(language: Option<Language>, app: AppHandle) {
    choose(&app, language);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_the_first_preferred_language_the_app_has() {
        let pick = |tags: &[&str]| first_supported(tags.iter().map(|t| t.to_string()));
        assert_eq!(pick(&["ja-JP", "en-US"]), Language::Ja);
        assert_eq!(pick(&["en-GB", "ja-JP"]), Language::En);
        assert_eq!(pick(&["fr-FR", "ja"]), Language::Ja);
        assert_eq!(pick(&["fr-FR"]), Language::En);
        assert_eq!(pick(&[]), Language::En);
    }
}
