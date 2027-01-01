//! The size and place of the window, kept between runs.
//!
//! In logical pixels, which mean the same on every display. Physical ones are
//! read with the scale of the display that the window is on at that moment, so
//! they bring it back to another place when macOS starts the app on a display
//! with another scale (as tauri-plugin-window-state 2.5 does).

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewWindow, WindowEvent};

use crate::settings::SettingsStore;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct WindowPlace {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// The place as of the last move, to be saved on quitting.
#[derive(Default)]
pub struct CurrentPlace(Mutex<Option<WindowPlace>>);

struct Display {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// Whether enough of the title bar is on a display to drag the window by.
fn is_reachable(place: &WindowPlace, displays: &[Display]) -> bool {
    const ENOUGH: f64 = 100.0;
    displays.iter().any(|d| {
        let visible = (place.x + place.width).min(d.x + d.width) - place.x.max(d.x);
        visible >= ENOUGH && place.y >= d.y && place.y <= d.y + d.height - ENOUGH
    })
}

/// Puts the window where it was in the last run, unless that display is gone,
/// and follows it from there.
pub fn restore(window: &WebviewWindow) -> tauri::Result<()> {
    if let Some(place) = window.state::<SettingsStore>().get().window {
        let displays: Vec<Display> = window
            .available_monitors()?
            .iter()
            .map(|monitor| {
                let scale = monitor.scale_factor();
                let position = monitor.position().to_logical(scale);
                let size = monitor.size().to_logical(scale);
                Display {
                    x: position.x,
                    y: position.y,
                    width: size.width,
                    height: size.height,
                }
            })
            .collect();
        if is_reachable(&place, &displays) {
            window.set_position(LogicalPosition::new(place.x, place.y))?;
            window.set_size(LogicalSize::new(place.width, place.height))?;
        }
    }

    let moved = window.clone();
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_)) {
            if let Ok(Some(place)) = place_of(&moved) {
                *moved.state::<CurrentPlace>().0.lock().unwrap() = Some(place);
            }
        }
    });
    Ok(())
}

/// None in full screen, which the window shouldn't come back as large as.
fn place_of(window: &WebviewWindow) -> tauri::Result<Option<WindowPlace>> {
    if window.is_fullscreen()? || window.is_minimized()? {
        return Ok(None);
    }
    let scale = window.scale_factor()?;
    let position = window.outer_position()?.to_logical(scale);
    let size = window.inner_size()?.to_logical(scale);
    Ok(Some(WindowPlace {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
    }))
}

pub fn save(app: &AppHandle) {
    let place = *app.state::<CurrentPlace>().0.lock().unwrap();
    if place.is_some() {
        app.state::<SettingsStore>().update(|s| s.window = place);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn comes_back_only_to_where_the_title_bar_can_be_grabbed() {
        let laptop = || Display {
            x: 0.0,
            y: 0.0,
            width: 1512.0,
            height: 982.0,
        };
        let right = || Display {
            x: 1512.0,
            y: -419.0,
            width: 1080.0,
            height: 1920.0,
        };
        let at = |x, y| WindowPlace {
            x,
            y,
            width: 1000.0,
            height: 700.0,
        };
        assert!(is_reachable(&at(70.0, 90.0), &[laptop()]));
        // Partly off the left edge, or across two displays.
        assert!(is_reachable(&at(-800.0, 90.0), &[laptop()]));
        assert!(is_reachable(&at(1450.0, 0.0), &[laptop(), right()]));
        // On a display that is there, and the same one unplugged.
        assert!(is_reachable(&at(1600.0, -300.0), &[laptop(), right()]));
        assert!(!is_reachable(&at(1600.0, -300.0), &[laptop()]));
        // Only a sliver left, or the title bar above or below.
        assert!(!is_reachable(&at(-950.0, 90.0), &[laptop()]));
        assert!(!is_reachable(&at(70.0, -20.0), &[laptop()]));
        assert!(!is_reachable(&at(70.0, 960.0), &[laptop()]));
    }
}
