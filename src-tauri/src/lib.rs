mod appearance;
mod commands;
mod csv;
mod invisibles;
mod language;
mod menu;
mod settings;
mod sql;
mod state;
mod types;
mod window;
mod zoom;

use tauri::Manager;

use commands::export::ExportCancel;
use commands::open::PendingFiles;
use commands::tabs::TabsToReopen;
use settings::SettingsStore;
use state::DuckDBState;
use window::CurrentPlace;

// The e2e feature embeds a WebDriver server that can run arbitrary script in
// the app, so it must never reach a release build.
#[cfg(all(feature = "e2e", not(debug_assertions)))]
compile_error!("the `e2e` feature is for debug builds only");

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    #[cfg(feature = "e2e")]
    let builder = builder
        .plugin(tauri_plugin_wdio::init())
        .plugin(tauri_plugin_wdio_webdriver::init());

    builder
        .manage(DuckDBState::new())
        .manage(PendingFiles::default())
        .manage(ExportCancel::default())
        .manage(CurrentPlace::default())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::file::open_csv_file,
            commands::file::close_tab,
            commands::open::take_pending_files,
            commands::open::get_recent_files,
            commands::open::show_in_finder,
            commands::open::get_default_encoding,
            commands::open::set_default_encoding,
            commands::tabs::take_last_tabs,
            commands::tabs::set_open_tabs,
            language::get_language,
            language::set_language,
            appearance::set_appearance,
            zoom::set_zoom,
            invisibles::get_show_invisibles,
            invisibles::set_show_invisibles,
            commands::data::get_csv_data_range,
            commands::data::find_row,
            commands::copy::copy_cells,
            commands::export::export_csv,
            commands::export::cancel_export,
            commands::search::search_csv,
            commands::values::count_values,
            commands::stats::column_stats,
            commands::stats::selection_stats,
            commands::diagnose::diagnose,
            commands::query::apply_query,
            commands::query::preview_query,
            commands::query::clear_query,
        ])
        .setup(|app| {
            let settings = app.path().app_config_dir()?.join("settings.json");
            let settings = SettingsStore::load(settings);
            app.manage(TabsToReopen::new(&settings));
            app.manage(settings);
            menu::refresh(app.handle());
            if let Some(window) = app.get_webview_window("main") {
                // No reason to keep the app from starting.
                if let Err(e) = window::restore(&window) {
                    eprintln!("Cannot put the window back: {e}");
                }
                if let Err(e) = appearance::apply(&window).and_then(|()| zoom::apply(&window)) {
                    eprintln!("Cannot set the appearance and the zoom: {e}");
                }
            }

            // WebKit stops rendering (and so scrolling) in a covered window, which
            // would make the suite depend on what else is on screen.
            #[cfg(feature = "e2e")]
            for window in app.webview_windows().values() {
                window.set_always_on_top(true)?;
                window.set_visible_on_all_workspaces(true)?;
            }
            Ok(())
        })
        .on_menu_event(menu::on_event)
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::ThemeChanged(theme) = event {
                if let Some(window) = window.get_webview_window(window.label()) {
                    appearance::paint(&window, *theme);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                window::save(app);
            }
            // Finder's "Open With", a double-click, or a drop on the Dock icon.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = event {
                let paths = urls
                    .iter()
                    .filter_map(|url| url.to_file_path().ok())
                    .map(|path| path.to_string_lossy().into_owned())
                    .collect();
                commands::open::request_open(app, paths);
            }
        });
}
