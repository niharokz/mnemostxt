//! Portable mode (Windows): with portable.txt next to the exe, everything this
//! device keeps (bootstrap.json, window state, WebView2 data) goes in data\
//! next to the exe, and the installed app's folders are never touched.

use std::fs;
use std::path::{Path, PathBuf};
use tauri::utils::config::{AppDirectoriesOverride, Config};

pub const MARKER: &str = "portable.txt";
const DATA: &str = "data";

#[derive(Debug, PartialEq)]
pub struct Portable {
    pub data: PathBuf,
    /// Names the single-instance lock: one per folder, never the installed app's.
    id: String,
}

/// Portable mode of the running exe; None for the installed app.
pub fn find() -> Option<Portable> {
    if !cfg!(windows) {
        return None;
    }
    let exe = std::env::current_exe().ok()?;
    in_dir(exe.parent()?)
}

fn in_dir(dir: &Path) -> Option<Portable> {
    if !dir.join(MARKER).is_file() {
        return None;
    }
    let dir = crate::util::canonical_or_self(dir);
    let key = crate::util::show(&dir).to_lowercase();
    Some(Portable { data: dir.join(DATA), id: format!("mnemostxt-portable-{:016x}", fnv(&key)) })
}

/// FNV-1a: the same folder gives the same id in every version.
fn fnv(s: &str) -> u64 {
    s.bytes().fold(0xcbf2_9ce4_8422_2325, |h, b| (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3))
}

impl Portable {
    /// Points every app folder at data\ and gives this copy its own instance.
    pub fn apply(&self, config: &mut Config) {
        config.identifier = self.id.clone();
        config.app.app_directories_override = Some(AppDirectoriesOverride::Root(self.data.clone()));
    }

    /// Makes data\ and checks that files can be written in it.
    pub fn prepare(&self) -> Result<(), String> {
        let probe = self.data.join(format!(".write-test-{}", std::process::id()));
        fs::create_dir_all(&self.data).and_then(|_| fs::write(&probe, b"ok")).and_then(|_| fs::remove_file(&probe)).map_err(|e| {
            format!(
                "MnemoTXT cannot write to its data folder:\n{}\n\n{e}\n\nMove the MnemoTXT folder to a place you can write to, such as Documents or a USB stick, and start it again.",
                self.data.display()
            )
        })
    }
}

/// The message when Windows has no WebView2; None when it is there.
pub fn webview_missing() -> Option<String> {
    tauri::webview_version().err().map(|_| {
        "MnemoTXT needs Microsoft Edge WebView2, which is not installed on this computer.\n\nGet the Evergreen Runtime from Microsoft, then start MnemoTXT again:\nhttps://developer.microsoft.com/microsoft-edge/webview2/".to_string()
    })
}

/// Shows an error before any window exists.
#[cfg(windows)]
pub fn alert(text: &str) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK, MB_SETFOREGROUND};
    let wide = |s: &str| s.encode_utf16().chain(Some(0)).collect::<Vec<u16>>();
    let (text, title) = (wide(text), wide("MnemoTXT"));
    // SAFETY: both strings end in NUL and outlive the call
    unsafe { MessageBoxW(std::ptr::null_mut(), text.as_ptr(), title.as_ptr(), MB_OK | MB_ICONERROR | MB_SETFOREGROUND) };
}
#[cfg(not(windows))]
pub fn alert(text: &str) {
    eprintln!("{text}");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config() -> Config {
        let ctx: tauri::Context<tauri::Wry> = tauri::generate_context!();
        ctx.config().clone()
    }

    #[test]
    fn without_the_marker_it_is_the_installed_app() {
        let d = tempfile::tempdir().unwrap();
        fs::create_dir(d.path().join(DATA)).unwrap(); // a data folder alone means nothing
        assert_eq!(in_dir(d.path()), None);
        fs::create_dir(d.path().join(MARKER)).unwrap(); // nor does a folder of that name
        assert_eq!(in_dir(d.path()), None);
        assert!(config().app.app_directories_override.is_none());
    }

    #[test]
    fn with_the_marker_every_folder_is_data_next_to_the_exe() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join(MARKER), "").unwrap();
        let p = in_dir(d.path()).unwrap();
        assert_eq!(p.data, dunce::canonicalize(d.path()).unwrap().join("data"));
        let mut c = config();
        let installed = c.identifier.clone();
        p.apply(&mut c);
        assert_ne!(c.identifier, installed);
        assert_eq!(c.app.app_directories_override, Some(AppDirectoriesOverride::Root(p.data.clone())));
    }

    #[test]
    fn each_folder_has_its_own_instance() {
        let (a, b) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        for d in [&a, &b] {
            fs::write(d.path().join(MARKER), "").unwrap();
        }
        assert_eq!(in_dir(a.path()), in_dir(a.path()));
        assert_ne!(in_dir(a.path()).unwrap().id, in_dir(b.path()).unwrap().id);
    }

    #[test]
    fn prepare_makes_data_or_says_why_not() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join(MARKER), "").unwrap();
        let p = in_dir(d.path()).unwrap();
        p.prepare().unwrap();
        assert_eq!(fs::read_dir(&p.data).unwrap().count(), 0, "the write test leaves nothing behind");
        fs::remove_dir(&p.data).unwrap();
        fs::write(&p.data, "a file in the way").unwrap();
        assert!(p.prepare().unwrap_err().contains("cannot write to its data folder"));
    }
}
