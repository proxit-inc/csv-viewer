use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::appearance::Appearance;
use crate::commands::tabs::OpenTabs;
use crate::language::Language;
use crate::window::WindowPlace;

const MAX_RECENT_FILES: usize = 10;

/// What the app remembers between runs, as one JSON file in the app's config
/// folder. `default` lets an older or newer version's file still load.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Paths only, most recent first. Never any file content.
    pub recent_files: Vec<String>,
    /// Label of the encoding to read a file with when the detection is in
    /// doubt. UTF-8 when missing.
    pub default_encoding: Option<String>,
    /// Follows the system when missing.
    pub language: Option<Language>,
    /// Follows the system when missing.
    pub appearance: Option<Appearance>,
    /// Percent; 100 when missing.
    pub zoom: Option<u16>,
    pub show_invisibles: bool,
    pub open_tabs: OpenTabs,
    /// Don't open the last tabs again.
    pub start_empty: bool,
    /// The app's usual size, placed by macOS, when missing.
    pub window: Option<WindowPlace>,
}

impl Settings {
    pub fn add_recent_file(&mut self, path: &str) {
        self.remove_recent_file(path);
        self.recent_files.insert(0, path.to_string());
        self.recent_files.truncate(MAX_RECENT_FILES);
    }

    pub fn remove_recent_file(&mut self, path: &str) {
        self.recent_files.retain(|p| p != path);
    }
}

pub struct SettingsStore {
    file: PathBuf,
    settings: Mutex<Settings>,
}

impl SettingsStore {
    /// Starts from the defaults when the file is missing or unreadable:
    /// losing the settings must never keep the app from starting.
    pub fn load(file: PathBuf) -> Self {
        let settings = std::fs::read(&file)
            .ok()
            .and_then(|json| serde_json::from_slice(&json).ok())
            .unwrap_or_default();
        SettingsStore {
            file,
            settings: Mutex::new(settings),
        }
    }

    pub fn get(&self) -> Settings {
        self.settings.lock().unwrap().clone()
    }

    /// Applies `change` and saves. Returns whether anything changed.
    pub fn update(&self, change: impl FnOnce(&mut Settings)) -> bool {
        let mut settings = self.settings.lock().unwrap();
        let before = settings.clone();
        change(&mut settings);
        if *settings == before {
            return false;
        }
        if let Err(e) = self.save(&settings) {
            eprintln!("Cannot save settings to {}: {e}", self.file.display());
        }
        true
    }

    /// Written next to the real file and renamed, so quitting halfway can't
    /// leave a broken one.
    fn save(&self, settings: &Settings) -> std::io::Result<()> {
        if let Some(dir) = self.file.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let temp = self.file.with_extension("json.tmp");
        std::fs::write(&temp, serde_json::to_vec_pretty(settings)?)?;
        std::fs::rename(temp, &self.file)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            TempDir(
                std::env::temp_dir().join(format!("csv-viewer-settings-{}", uuid::Uuid::new_v4())),
            )
        }
        fn file(&self) -> PathBuf {
            self.0.join("settings.json")
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn keeps_the_ten_most_recent_files_without_repeats() {
        let mut settings = Settings::default();
        for i in 0..12 {
            settings.add_recent_file(&format!("/{i}.csv"));
        }
        settings.add_recent_file("/5.csv");
        assert_eq!(settings.recent_files.len(), 10);
        assert_eq!(settings.recent_files[..3], ["/5.csv", "/11.csv", "/10.csv"]);
        assert_eq!(settings.recent_files.last().unwrap(), "/2.csv");
    }

    #[test]
    fn survives_a_restart() {
        let dir = TempDir::new();
        let store = SettingsStore::load(dir.file());
        assert!(store.update(|s| s.add_recent_file("/tmp/売上.csv")));
        assert!(!store.update(|s| s.remove_recent_file("/other.csv")));
        store.update(|s| s.default_encoding = Some("shift_jis".into()));
        store.update(|s| s.language = Some(Language::Ja));
        let settings = SettingsStore::load(dir.file()).get();
        assert_eq!(settings.language, Some(Language::Ja));
        assert_eq!(settings.recent_files, ["/tmp/売上.csv"]);
        assert_eq!(settings.default_encoding.as_deref(), Some("shift_jis"));
    }

    #[test]
    fn starts_fresh_from_a_broken_file_and_ignores_unknown_settings() {
        let dir = TempDir::new();
        std::fs::create_dir_all(&dir.0).unwrap();
        std::fs::write(dir.file(), "{ not json").unwrap();
        assert_eq!(SettingsStore::load(dir.file()).get(), Settings::default());
        std::fs::write(dir.file(), r#"{"fromTheFuture": 1}"#).unwrap();
        assert_eq!(SettingsStore::load(dir.file()).get(), Settings::default());
    }
}
