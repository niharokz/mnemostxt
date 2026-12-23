//! Hotkeys that work while another app has the focus (desktop; Linux needs
//! X11: Wayland gives no global hotkeys):
//!  - quick capture (Preferences → This device, default Ctrl+Alt+N) opens a
//!    small window on top of everything; what is typed there becomes a new note
//!    in the inbox (frontend/src/ui/capture.js);
//!  - show / hide (default Ctrl+Alt+M, 0.1.2) brings the main window to the
//!    front, or hides it when it is already there.
//!
//! The main window may stay hidden in the tray.

use crate::util::{err, Res};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

pub const LABEL: &str = "capture";

/// Which shortcut does what (set by set_keys).
#[derive(Default)]
pub struct Keys {
    capture: Option<Shortcut>,
    toggle: Option<Shortcut>,
}

/// The plugin, with what a press of each hotkey does.
pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, shortcut, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            let (capture, toggle) = app
                .try_state::<Mutex<Keys>>()
                .map(|k| {
                    let k = k.lock().unwrap();
                    (k.capture.as_ref() == Some(shortcut), k.toggle.as_ref() == Some(shortcut))
                })
                .unwrap_or((true, false));
            if toggle {
                toggle_main(app);
            } else if capture {
                open(app);
            }
        })
        .build()
}

/// Shows the main window, or hides it when it is in front already.
pub fn toggle_main(app: &AppHandle) {
    let Some(w) = app.get_webview_window("main") else { return };
    let front = w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false) && w.is_focused().unwrap_or(false);
    if front {
        let _ = w.hide();
    } else {
        crate::tray::show_main(app);
    }
}

/// "Ctrl+Alt+N" (the app's own notation) as the plugin's shortcut.
pub fn parse(key: &str) -> Res<Shortcut> {
    key.trim().parse::<Shortcut>().map_err(|e| err("INVALID", format!("\"{key}\" is not a key the system understands ({e})")))
}

/// Replaces both hotkeys; an empty key turns that one off. Each key that
/// cannot be registered is named in the error; the others still work.
pub fn set_keys(app: &AppHandle, capture: &str, toggle: &str) -> Res<()> {
    let gs = app.global_shortcut();
    gs.unregister_all().map_err(|e| err("IO", e))?;
    let mut keys = Keys::default();
    let mut failed = Vec::new();
    for (key, slot) in [(capture, &mut keys.capture), (toggle, &mut keys.toggle)] {
        if key.trim().is_empty() {
            continue;
        }
        match parse(key).and_then(|s| gs.register(s).map(|_| s).map_err(|e| err("IO", e))) {
            Ok(s) => *slot = Some(s),
            Err(e) => failed.push(format!("{key}: {e}")),
        }
    }
    if keys.capture.is_some() && keys.capture == keys.toggle {
        failed.push(format!("{capture}: the same key twice"));
    }
    match app.try_state::<Mutex<Keys>>() {
        Some(k) => *k.lock().unwrap() = keys,
        None => {
            app.manage(Mutex::new(keys));
        }
    }
    if failed.is_empty() {
        Ok(())
    } else {
        Err(err("IO", format!("taken by another program, or this system has no global keys — {}", failed.join("; "))))
    }
}

/// Shows the capture window (made the first time).
pub fn open(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        return;
    }
    let built = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html?capture=1".into()))
        .title("Quick capture — MnemoTXT")
        .inner_size(520.0, 300.0)
        .min_inner_size(320.0, 180.0)
        .center()
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(true)
        .build();
    if let Err(e) = built {
        eprintln!("quick capture window: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_app_notation_parses() {
        assert!(parse("Ctrl+Alt+N").is_ok());
        assert!(parse("Ctrl+Shift+Space").is_ok());
        assert!(parse("Ctrl+").is_err());
    }
}
