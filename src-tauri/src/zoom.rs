//! The size of everything in the window, in the steps browsers have.

use serde::Deserialize;
use tauri::{AppHandle, Manager, WebviewWindow};

use crate::settings::SettingsStore;

/// Percent. Beyond 200 the toolbar no longer fits into the smallest window.
const STEPS: [u16; 8] = [75, 90, 100, 110, 125, 150, 175, 200];
const NORMAL: u16 = 100;

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Zoom {
    In,
    Out,
    Reset,
}

fn next(current: u16, zoom: Zoom) -> u16 {
    match zoom {
        Zoom::In => STEPS.into_iter().find(|s| *s > current),
        Zoom::Out => STEPS.into_iter().rev().find(|s| *s < current),
        Zoom::Reset => Some(NORMAL),
    }
    .unwrap_or(current)
}

pub fn apply(window: &WebviewWindow) -> tauri::Result<()> {
    let percent = window.state::<SettingsStore>().get().zoom;
    // The file can have been edited.
    let percent = percent
        .unwrap_or(NORMAL)
        .clamp(STEPS[0], STEPS[STEPS.len() - 1]);
    window.set_zoom(f64::from(percent) / 100.0)
}

pub fn change(app: &AppHandle, zoom: Zoom) {
    app.state::<SettingsStore>().update(|s| {
        let percent = next(s.zoom.unwrap_or(NORMAL), zoom);
        s.zoom = (percent != NORMAL).then_some(percent);
    });
    if let Some(window) = app.get_webview_window("main") {
        if let Err(e) = apply(&window) {
            eprintln!("Cannot zoom: {e}");
        }
    }
}

#[tauri::command]
pub fn set_zoom(zoom: Zoom, app: AppHandle) {
    change(&app, zoom);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn goes_through_the_steps_and_stops_at_the_ends() {
        assert_eq!(next(100, Zoom::In), 110);
        assert_eq!(next(100, Zoom::Out), 90);
        assert_eq!(next(200, Zoom::In), 200);
        assert_eq!(next(75, Zoom::Out), 75);
        assert_eq!(next(175, Zoom::Reset), 100);
        // Not one of the steps.
        assert_eq!(next(120, Zoom::In), 125);
        assert_eq!(next(120, Zoom::Out), 110);
    }
}
