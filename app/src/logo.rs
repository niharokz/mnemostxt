//! The app's icon on this device, light (default, built in) or dark
//! (Preferences → This device → Logo). The window and tray icons change at
//! once; on Linux the menu icon too, through copies in
//! ~/.local/share/icons/hicolor (removed again for light). The .exe and the
//! installed menu entries keep the light icon they were built with.

use crate::util::{err, Res};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use tauri::{image::Image, AppHandle, Manager};

/// Sets the window and tray icons from `rgba` (size × size pixels, base64).
pub fn set(app: &AppHandle, dark: bool, rgba: &str, size: u32) -> Res<()> {
    let px = B64.decode(rgba).map_err(|e| err("INVALID", e))?;
    if size == 0 || size > 1024 || px.len() != (size * size * 4) as usize {
        return Err(err("INVALID", "the icon has the wrong size"));
    }
    let icon = Image::new_owned(px, size, size);
    for w in app.webview_windows().values() {
        let _ = w.set_icon(icon.clone());
    }
    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_icon(Some(icon));
    }
    #[cfg(target_os = "linux")]
    menu_icon(dark)?;
    #[cfg(not(target_os = "linux"))]
    let _ = dark;
    Ok(())
}

#[cfg(target_os = "linux")]
const DARK: [(&str, &[u8]); 4] = [
    ("32x32", include_bytes!("../icons/dark/32x32.png")),
    ("64x64", include_bytes!("../icons/dark/64x64.png")),
    ("128x128", include_bytes!("../icons/dark/128x128.png")),
    ("256x256", include_bytes!("../icons/dark/256x256.png")),
];

/// Linux: the dark icon goes into the user's icon theme folder, which menus
/// read before the system one; for light only our own copies are removed.
#[cfg(target_os = "linux")]
fn menu_icon(dark: bool) -> Res<()> {
    let Some(base) = icons_dir() else { return Ok(()) };
    menu_icon_in(&base, dark)
}

#[cfg(target_os = "linux")]
fn icons_dir() -> Option<std::path::PathBuf> {
    let data = std::env::var_os("XDG_DATA_HOME").map(std::path::PathBuf::from).filter(|p| p.is_absolute());
    let data = data.or_else(|| std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(".local/share")))?;
    Some(data.join("icons").join("hicolor"))
}

#[cfg(target_os = "linux")]
fn menu_icon_in(base: &std::path::Path, dark: bool) -> Res<()> {
    let mut changed = false;
    for (size, bytes) in DARK {
        let p = base.join(size).join("apps").join("mnemostxt.png");
        if dark {
            if std::fs::read(&p).ok().as_deref() != Some(bytes) {
                std::fs::create_dir_all(p.parent().unwrap()).map_err(|e| crate::util::io_err(e, &p))?;
                std::fs::write(&p, bytes).map_err(|e| crate::util::io_err(e, &p))?;
                changed = true;
            }
        } else if std::fs::read(&p).ok().as_deref() == Some(bytes) {
            // only a file we wrote (same bytes) is removed
            let _ = std::fs::remove_file(&p);
            changed = true;
        }
    }
    if changed {
        // menus notice a newer folder time
        let _ = filetime_now(base);
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn filetime_now(dir: &std::path::Path) -> std::io::Result<()> {
    // a file made and removed again updates the folder's modification time
    let probe = dir.join(".mnemostxt-touch");
    std::fs::write(&probe, b"")?;
    std::fs::remove_file(probe)
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;

    #[test]
    fn dark_menu_icon_is_added_and_removed_again() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().join("icons/hicolor");
        menu_icon_in(&base, true).unwrap();
        let p = base.join("128x128/apps/mnemostxt.png");
        assert!(p.exists());
        menu_icon_in(&base, false).unwrap();
        assert!(!p.exists());
        // someone else's icon of that name stays
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, b"theirs").unwrap();
        menu_icon_in(&base, false).unwrap();
        assert_eq!(std::fs::read(&p).unwrap(), b"theirs");
    }
}
