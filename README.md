<p align="center"><img src="assets/logo/mnemostxt.svg" width="96" alt=""></p>

<h1 align="center">MnemoTXT</h1>

<p align="center"><b>Just a notepad.</b> Tabs, a folder sidebar, Notepad++ keys and syntax highlighting for 140+ languages — on Linux, Windows, Android and the web.</p>

<p align="center"><sub>The app is called <b>MnemoTXT</b>; the command, package, repository and folders stay lowercase: <code>mnemostxt</code>.</sub></p>

<p align="center">
  <a href="https://gitlab.com/niharokz/mnemostxt/-/releases"><img src="https://gitlab.com/niharokz/mnemostxt/-/badges/release.svg" alt="release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-3a807a" alt="MIT"></a>
</p>

![MnemoTXT with its folder sidebar and a Markdown note](docs/screenshots/editor.webp)

| Download | |
|---|---|
| Windows | [mnemostxt-setup.exe](https://gitlab.com/niharokz/mnemostxt/-/releases/permalink/latest/downloads/mnemostxt-setup.exe) |
| Windows, portable | [mnemostxt-portable.zip](https://gitlab.com/niharokz/mnemostxt/-/releases/permalink/latest/downloads/mnemostxt-portable.zip): no installation, see [below](#portable-on-windows) |
| Linux (Debian, Ubuntu) | [mnemostxt.deb](https://gitlab.com/niharokz/mnemostxt/-/releases/permalink/latest/downloads/mnemostxt.deb) |
| Android 8+ (arm64) | [mnemostxt.apk](https://gitlab.com/niharokz/mnemostxt/-/releases/permalink/latest/downloads/mnemostxt.apk) |
| Web | run your own server — see [Web app](#web-app) |

## What it is

- **A notepad, not an IDE.** No terminal, no plugins, no extensions.
- **Tabs** for open files; **Open editors** list; middle-click closes, drag reorders.
  A new tab is named after the device — `naos-l_01`, `topoko_02` — and is a
  note in your **inbox** (`inbox/naos-l_01.md`) from the first keystroke, so
  nothing typed is ever lost and it shows up on your other devices. The
  lowest free number is used; an empty one is removed when you close it.
  **Split view** (Ctrl+\\) shows two notes side by side (desktop and web).
- **Folder sidebar** with nested folders that collapse and expand. Your **notes
  folder is always there**, pinned; **pin** more folders (right-click → Pin to
  sidebar) and they stay on that device. On the desktop you can open more
  folders for the moment, or open any file on your computer (File → Open,
  "Open with ›" MnemoTXT on Windows, `mnemostxt file.txt` or `m file.txt` in a
  terminal, or drag and drop).
- **Vim mode** (the *Vim* switch in the status bar, per device): vim keys in
  the editor; Ctrl+S, Ctrl+W and Ctrl+Tab stay the app's, `:w` `:q` `:wq` work.
- **Notepad++ key bindings** (see [docs/KEYBINDINGS.md](docs/KEYBINDINGS.md)):
  Ctrl+D duplicates a line, Ctrl+L cuts it, Ctrl+Q comments, F2 bookmarks,
  Alt+drag column selection, Ctrl+click multi-cursor, Ctrl+Shift+F find in
  files. Every key can be remapped (Preferences → Keyboard).
- **140+ languages** highlighted, plus Caddyfile, `.env` and batch files.
- **Themes**: nss dark and light, Solarized, Nord, Gruvbox, Dracula- and
  Monokai-style, Paper, Charcoal, High contrast — or your own colours
  (Preferences → Appearance).
- **Encodings and line endings**: UTF-8, UTF-8 BOM, UTF-16 LE/BE, ANSI; LF, CRLF, CR.
- **View** button for Markdown and CSV/TSV (Ctrl+Shift+V): a clean reading
  view, or a sortable, filterable table. Markdown preview beside the editor
  (Ctrl+Shift+M), and a viewer for images (zoom, pinch, drag), PDFs and Excel
  `.xlsx` sheets (read-only), on the phone too. Large files (over 5 MB) open
  plain and fast.
- **Links between notes**: `[[note]]`, `[[note|text]]`, `[[note#heading]]`
  with completion after `[[`; click in the View or Alt+Enter in the editor
  (a missing note is offered to be created). Notes → *Notes that link here*,
  *Find tag* (`#tag`), *Go to file* (Ctrl+Shift+O, fuzzy), *Go to heading*
  (Ctrl+Shift+G) and *Today's note* (Alt+D, `daily/2026-11-17.md`).
- **Templates** (File → New from template, or right-click +): a note from
  `templates/`, with `{date}` `{time}` `{device}` `{title}` filled in its name
  and text, saved in the inbox. **Paste an image** into a note (or Edit →
  Insert image): it is saved in the inbox and linked.
- **Encrypted notes** (Notes → Encrypt this note): AES-256-GCM with a
  passphrase, asked once per app start; the file on disk is unreadable without
  it, and no plain copy is kept anywhere (backups, history).
- **History**: earlier versions of each note are kept as you save (File →
  History…), compared line by line and restored with one click (undo works).
- **Never loses work.** Unsaved edits survive closing (or crashing); a file
  changed by another program or device is never overwritten silently;
  Syncthing conflict copies are flagged and compared side by side
  (*Keep mine* / *Use theirs*).
- **Compare** (desktop and web; Compare menu, Ctrl+Alt+C): two files, a tab
  and its saved version, a tab and the clipboard, or two files picked in the
  sidebar, side by side like Beyond Compare. Lines line up, changed words are
  marked, both sides can be edited; Alt+↑↓ jumps between differences,
  Alt+←→ copies one across, Ctrl+S saves the side you are in. Rules ignore
  case, whitespace or blank lines; show only the differences; save the result
  as a patch. From a terminal or git: `mnemostxt --diff left right`.
  **Compare folders** (Ctrl+Alt+Shift+C, or right-click two folders): one
  tree with what is the same, different or only on one side; double-click a
  pair to compare it, copy files or folders across.
- **Find in files with Replace all**, CSV cells edited in the table View,
  typewriter scrolling, spell check, word count,
  export a markdown note as one HTML file, print the rendered note (PDF).
- **One setting.** Everything lives in the notes folder's app folder
  (default `logs/mnemostxt/`: `settings.json`, trash, history, each device's
  open tabs), so the desktop, phone and web app look and behave the same.
  Nothing is written at the top of your notes folder. A setting can still
  differ per platform: pin it to "Linux only" (or Windows, Android, web) in
  Preferences; opacity, font, tray, logo, vim and the quick capture key always are.
- **Logo**: light (default) or dark on each device, whatever the theme
  (Preferences → This device → Logo): in the app, the window, the tray, the
  Linux menu and the Android launcher.
- **Home** (0.1.2, Alt+H or the logo): the inbox with its count and a
  Move/Delete on each note, recently edited notes, pinned folders and
  recently closed files. **Quick find** (Ctrl+K: names, then text),
  **command palette** (Ctrl+Shift+P), **Move to…** (Ctrl+M: an inbox note is
  named from its first line or heading on the way), **Check notes** (conflict
  copies, empty notes, broken [[links]], very large files, each with a fix),
  delete with **Undo**, and a file index cached per device so all of this is
  instant on start. Preferences open on **Simple** (the settings changed
  most); the other sections have the rest.
- **Desktop**: **focus mode** (F11: full screen, only the note; F11 or Escape
  leaves), a **mini window** that stays on top (F12; kept on restart, like
  split view), **quick capture** from
  any app (Ctrl+Alt+N while MnemoTXT runs, e.g. in the tray: a small window,
  Ctrl+Enter saves a new inbox note), **show/hide** from any app (Ctrl+Alt+M),
  **start with Windows/Linux** hidden in the tray, optional tray (files open instantly),
  see-through window and panels for picom and other compositors. Its own folders are named
  `mnemostxt`: `~/.config/mnemostxt`, `~/.local/share/mnemostxt` on Linux,
  `%APPDATA%\mnemostxt` on Windows (moved there from `ar.nih.mnemostxt` by
  0.1.0).
- **Android**: a calmer nss look (small type by default, text and interface
  size and fonts of their own, soft cards, tab pills that slide, sheets that
  rise), a formatting bar above the keyboard, ticking checkboxes in the View,
  swipe between tabs, the phone keyboard's suggestions and swipe typing in
  notes, a shorter menu (More has the rest), the last note shown at once on
  start, app-icon shortcuts (New note, Today's note, Search, Quick capture),
  system folder picker, fingerprint/face/screen-lock lock,
  "Share to mnemostxt" into your inbox folder (a shared web page becomes a
  note named after its title, with the link and the selected text), and home-screen widgets:
  Recent files (2×2, 3×2, 4×2), Pinned note (2×2, 4×2), Quick capture (4×1), Search (4×1),
  each with its own theme, opacity, text size and font, an option to hide
  the app in Recents and block screenshots, and a light or dark launcher
  icon (the logo).

## Web app

The web app edits only the notes folder, behind a sign-in.

```sh
git clone https://gitlab.com/niharokz/mnemostxt.git && cd mnemostxt
cp .env.example .env        # NOTE_PATH, MNEMOSTXT_USER, MNEMOSTXT_PASSWORD_HASH, MNEMOSTXT_SECRET
docker compose build
docker compose run --rm -T mnemostxt hash-password <<< 'your-password'   # → MNEMOSTXT_PASSWORD_HASH
docker network create homelab 2>/dev/null || true
docker compose up -d
```

An optional demo account (`MNEMOSTXT_DEMO_USER`, `MNEMOSTXT_DEMO_PASSWORD`)
sees built-in sample notes, read-only; the sign-in card offers it.

Recommended: a second sign-in step with an authenticator app.
`docker compose run --rm -T mnemostxt totp-secret` prints a secret and an
`otpauth://` link; put the secret in `.env` as `MNEMOSTXT_TOTP_SECRET` and add
it to Aegis, 2FAS or any authenticator.

The web app can be installed from the browser (it then opens offline and
appears in the phone's share menu: shared text opens in a new tab).

Point your reverse proxy at `mnemostxt:8080` on the `homelab` network
(Caddy: `reverse_proxy mnemostxt:8080`). The About page is at `/`, the editor
at `/app/`. All settings: [.env.example](.env.example).

## Layout

```
frontend/   the editor UI (Vite + CodeMirror 6), shared by every build
app/        the Tauri 2 app: Linux, Windows and Android (Rust commands for files)
server/     the web server (Go, one static binary) with the UI built in
scripts/    release (release.sh + release.conf), web deploy (deploy.sh), version checks, release builds, keystore, icons
docker/     the release builder image (deb + exe + apk on one Linux machine)
assets/     logo sources (scripts/make-icons.sh makes every icon from them)
docs/       key bindings, releasing, GitLab, the runner
```

How it fits together: [ARCHITECTURE.md](ARCHITECTURE.md).

## Develop

```sh
cd frontend && npm ci
npm run dev                    # http://localhost:5173 — in-memory demo files
npm test                       # unit tests

cd ../app && ../frontend/node_modules/.bin/tauri dev    # the desktop app (Linux needs libwebkit2gtk-4.1-dev)
cargo test

cd ../server && go test -mod=vendor ./...
```

## Portable on Windows

Unzip `mnemostxt-portable.zip` into a folder you can write to and run
`mnemostxt.exe` (do not start it from inside the zip). The empty `portable.txt`
next to it turns portable mode on: the notes folder path, window size and
WebView2 data stay in `data\` there, and MnemoTXT writes nothing to
`%APPDATA%`, `%LOCALAPPDATA%` or the registry. To update, replace
`mnemostxt.exe`; to remove it, delete the folder. It needs Microsoft Edge
WebView2, which Windows 11 has. Your notes, settings and open tabs stay in the
notes folder, as always. If you use the installed app too, keep the device
names different (Preferences → This device).

## Build and release

Write changes under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md), then:

```sh
sh scripts/release.sh --checked # bump, push, tag, wait until you start the build in GitLab (▶),
                                # verify the release and download links, deploy, report
sh scripts/release.sh --continue  # a release that stopped after its tag
sh scripts/deploy.sh            # deploy the web app again (rolls back if it does not answer)
sh scripts/ci-usage.sh          # GitLab compute minutes this month, per job and pipeline
```

A push starts nothing on GitLab: the checks run on the maintainer's own server.
On a version tag, ▶ on `release-files` builds the installers and the portable zip on your own
GitLab runner (the shared gtlbrunner project) and publishes a release with permanent download
links. The build in image `mnemostxt-builder:5` limits itself so the machine
stays healthy: a share of the CPUs (the job's quota, else all but 3), at most
70 % of the memory cap, low priority, one target at a time, and a pause while
the CPU is above 85 °C. Build them by hand on any Linux machine with Docker:

```sh
sh scripts/make-keystore.sh     # once: the Android signing key, outside the repo
sh scripts/build-release.sh     # → dist/release/*.deb, *-setup.exe, *-portable.zip, *.apk
```

[docs/RELEASING.md](docs/RELEASING.md) · [docs/GITLAB.md](docs/GITLAB.md) · [docs/RUNNER.md](docs/RUNNER.md)

## Licence

MIT — see [LICENSE](LICENSE). JetBrains Mono is under the SIL Open Font Licence.
