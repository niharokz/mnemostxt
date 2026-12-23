//! Quick capture (desktop): a hotkey that works while another app has the
//! focus (Preferences → This device → Quick capture key, default Ctrl+Alt+N)
//! opens a small window on top of everything; what is typed there becomes a
//! new note in the inbox (frontend/src/capture.js). The main window may stay
//! hidden in the tray. Linux needs X11: Wayland gives no global hotkeys.

use crate::util::{err, Res};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

pub const LABEL: &str = "capture";

/// The plugin, with what a press of the hotkey does.
pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                open(app);
            }
        })
        .build()
}

/// "Ctrl+Alt+N" (the app's own notation) as the plugin's shortcut.
pub fn parse(key: &str) -> Res<Shortcut> {
    key.trim().parse::<Shortcut>().map_err(|e| err("INVALID", format!("\"{key}\" is not a key the system understands ({e})")))
}

/// Replaces the hotkey; an empty key turns quick capture off.
pub fn set_key(app: &AppHandle, key: &str) -> Res<()> {
    let gs = app.global_shortcut();
    gs.unregister_all().map_err(|e| err("IO", e))?;
    if key.trim().is_empty() {
        return Ok(());
    }
    gs.register(parse(key)?).map_err(|e| err("IO", format!("{key} is taken by another program, or this system has no global keys ({e})")))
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
