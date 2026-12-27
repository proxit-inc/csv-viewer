mod commands;
mod csv;
mod sql;
mod state;
mod types;

use state::DuckDBState;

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
        .plugin(tauri_plugin_wdio_webdriver::init())
        // WebKit stops rendering (and so scrolling) in a covered window, which
        // would make the suite depend on what else is on screen.
        .setup(|app| {
            use tauri::Manager;
            for window in app.webview_windows().values() {
                window.set_always_on_top(true)?;
                window.set_visible_on_all_workspaces(true)?;
            }
            Ok(())
        });

    builder
        .manage(DuckDBState::new())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::file::open_csv_file,
            commands::file::close_tab,
            commands::data::get_csv_data_range,
            commands::copy::copy_cells,
            commands::search::search_csv,
            commands::query::apply_query,
            commands::query::preview_query,
            commands::query::clear_query,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
