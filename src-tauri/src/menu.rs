//! The menu bar: what Tauri has by default, plus File > Open Recent, Reload File,
//! Show in Finder and Reopen Tabs at Launch, View > Go to Row
//! or Column, and View > Language.

use std::path::Path;

use tauri::menu::{
    AboutMetadata, CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu,
    HELP_SUBMENU_ID, WINDOW_SUBMENU_ID,
};
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::commands::{open, tabs};
use crate::language::{self, Language};
use crate::settings::SettingsStore;

const RECENT_ITEM_PREFIX: &str = "open-recent:";
const CLEAR_RECENT_ID: &str = "clear-recent";
const RELOAD_ID: &str = "reload-file";
const SHOW_IN_FINDER_ID: &str = "show-in-finder";
const REOPEN_TABS_ID: &str = "reopen-tabs";
const GO_TO_ID: &str = "go-to";
const LANGUAGE_ITEMS: [(&str, Option<Language>); 3] = [
    ("language:system", None),
    ("language:en", Some(Language::En)),
    ("language:ja", Some(Language::Ja)),
];

/// Puts up the menu bar for the current settings, replacing the one there is.
pub fn refresh(app: &AppHandle) {
    if let Err(e) = build(app).and_then(|menu| app.set_menu(menu)) {
        eprintln!("Cannot update the menu bar: {e}");
    }
}

fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let store = app.state::<SettingsStore>();
    let is_japanese = language::current(&store) == Language::Ja;
    let pick = |en: &'static str, ja: &'static str| if is_japanese { ja } else { en };
    // Without a text, a predefined item has its English one.
    let ja = |text: &'static str| is_japanese.then_some(text);
    let separator = || PredefinedMenuItem::separator(app);

    let package = app.package_info();
    let name = &package.name;
    let ja_name = |text: &str| is_japanese.then(|| format!("{name}{text}"));
    let about = AboutMetadata {
        name: Some(name.clone()),
        version: Some(package.version.to_string()),
        copyright: app.config().bundle.copyright.clone(),
        authors: app.config().bundle.publisher.clone().map(|p| vec![p]),
        ..Default::default()
    };

    let settings = store.get();
    let recent = Submenu::new(app, pick("Open Recent", "最近使ったファイルを開く"), true)?;
    for path in &settings.recent_files {
        recent.append(&MenuItem::with_id(
            app,
            format!("{RECENT_ITEM_PREFIX}{path}"),
            recent_label(path),
            true,
            None::<&str>,
        )?)?;
    }
    if !settings.recent_files.is_empty() {
        recent.append(&separator()?)?;
    }
    recent.append(&MenuItem::with_id(
        app,
        CLEAR_RECENT_ID,
        pick("Clear Menu", "メニューを消去"),
        !settings.recent_files.is_empty(),
        None::<&str>,
    )?)?;

    // Each language in its own words, to be found from the other one.
    let languages = Submenu::new(app, pick("Language", "言語（Language）"), true)?;
    for (id, language) in LANGUAGE_ITEMS {
        let text = match language {
            None => pick("Same as macOS", "macOS に合わせる"),
            Some(Language::En) => "English",
            Some(Language::Ja) => "日本語",
        };
        let is_chosen = settings.language == language;
        languages.append(&CheckMenuItem::with_id(
            app,
            id,
            text,
            true,
            is_chosen,
            None::<&str>,
        )?)?;
    }

    Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                name,
                true,
                &[
                    &PredefinedMenuItem::about(app, ja_name(" について").as_deref(), Some(about))?,
                    &separator()?,
                    &PredefinedMenuItem::services(app, ja("サービス"))?,
                    &separator()?,
                    &PredefinedMenuItem::hide(app, ja_name(" を隠す").as_deref())?,
                    &PredefinedMenuItem::hide_others(app, ja("ほかを隠す"))?,
                    &separator()?,
                    &PredefinedMenuItem::quit(app, ja_name(" を終了").as_deref())?,
                ],
            )?,
            &Submenu::with_items(
                app,
                pick("File", "ファイル"),
                true,
                &[
                    &recent,
                    &MenuItem::with_id(
                        app,
                        RELOAD_ID,
                        pick("Reload File", "ファイルを読み込み直す"),
                        true,
                        Some("CmdOrCtrl+R"),
                    )?,
                    &MenuItem::with_id(
                        app,
                        SHOW_IN_FINDER_ID,
                        pick("Show in Finder", "Finder で表示"),
                        true,
                        None::<&str>,
                    )?,
                    &separator()?,
                    &CheckMenuItem::with_id(
                        app,
                        REOPEN_TABS_ID,
                        pick("Reopen Tabs at Launch", "起動時に前回のタブを開く"),
                        true,
                        !settings.start_empty,
                        None::<&str>,
                    )?,
                    &separator()?,
                    &PredefinedMenuItem::close_window(app, ja("ウインドウを閉じる"))?,
                ],
            )?,
            &Submenu::with_items(
                app,
                pick("Edit", "編集"),
                true,
                &[
                    &PredefinedMenuItem::undo(app, ja("取り消す"))?,
                    &PredefinedMenuItem::redo(app, ja("やり直す"))?,
                    &separator()?,
                    &PredefinedMenuItem::cut(app, ja("カット"))?,
                    &PredefinedMenuItem::copy(app, ja("コピー"))?,
                    &PredefinedMenuItem::paste(app, ja("ペースト"))?,
                    &PredefinedMenuItem::select_all(app, ja("すべてを選択"))?,
                ],
            )?,
            &Submenu::with_items(
                app,
                pick("View", "表示"),
                true,
                &[
                    &MenuItem::with_id(
                        app,
                        GO_TO_ID,
                        pick("Go to Row or Column…", "行・列へ移動…"),
                        true,
                        Some("CmdOrCtrl+L"),
                    )?,
                    &separator()?,
                    &languages,
                    &separator()?,
                    &PredefinedMenuItem::fullscreen(app, ja("フルスクリーンにする"))?,
                ],
            )?,
            // macOS adds its own items to these two, by their IDs.
            &Submenu::with_id_and_items(
                app,
                WINDOW_SUBMENU_ID,
                pick("Window", "ウインドウ"),
                true,
                &[
                    &PredefinedMenuItem::minimize(app, ja("しまう"))?,
                    &PredefinedMenuItem::maximize(app, ja("拡大／縮小"))?,
                    &separator()?,
                    &PredefinedMenuItem::close_window(app, ja("ウインドウを閉じる"))?,
                ],
            )?,
            &Submenu::with_id_and_items(app, HELP_SUBMENU_ID, pick("Help", "ヘルプ"), true, &[])?,
        ],
    )
}

/// "name — folder", so files of the same name can be told apart.
fn recent_label(path: &str) -> String {
    let path = Path::new(path);
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let folder = path.parent().unwrap_or(path).to_string_lossy();
    // A single & marks a keyboard shortcut in menu text.
    format!("{name} — {folder}").replace('&', "&&")
}

pub fn on_event(app: &AppHandle, event: MenuEvent) {
    let id = event.id().as_ref();
    if let Some(path) = id.strip_prefix(RECENT_ITEM_PREFIX) {
        open::request_open(app, vec![path.to_string()]);
    } else if id == CLEAR_RECENT_ID {
        open::clear_recent_files(app);
    } else if [RELOAD_ID, SHOW_IN_FINDER_ID, GO_TO_ID].contains(&id) {
        // The page knows which tab is in front.
        let _ = app.emit(id, ());
    } else if id == REOPEN_TABS_ID {
        tabs::toggle_reopening(app);
    } else if let Some((_, language)) = LANGUAGE_ITEMS.iter().find(|(item, _)| *item == id) {
        language::choose(app, *language);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recent_label_shows_the_folder_and_keeps_ampersands() {
        assert_eq!(recent_label("/tmp/R&D/売上.csv"), "売上.csv — /tmp/R&&D");
    }
}
