// Backend for the desktop (Linux, Windows) and Android builds: the Rust side of
// the Tauri app (app/src/*.rs) does the file work; see ARCHITECTURE.md.
// Desktop file bytes travel raw (read_raw / write_raw); Android, or a web view
// that cannot send raw bytes, uses base64 (read_file / write_file).
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow, LogicalSize, PhysicalPosition, PhysicalSize } from '@tauri-apps/api/window';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { fromBase64, toBase64 } from '../core/encoding.js';
import { fromRust } from './errors.js';

const call = async (cmd, args, options) => {
  try {
    return await invoke(cmd, args, options);
  } catch (e) {
    throw fromRust(e);
  }
};

// read_raw answers with an ArrayBuffer (some IPC fallbacks give a plain array).
function unframe(r) {
  const u8 = r instanceof ArrayBuffer ? new Uint8Array(r) : ArrayBuffer.isView(r) ? new Uint8Array(r.buffer, r.byteOffset, r.byteLength) : Uint8Array.from(r);
  const mtime = Number(new DataView(u8.buffer, u8.byteOffset, 8).getBigInt64(0, true));
  const bytes = u8.subarray(8);
  return { bytes, mtime, size: bytes.length };
}

// The backend of the desktop and Android apps: files through Tauri.
export async function createTauriBackend() {
  const info = await call('app_info');
  const mobile = info.platform === 'android';
  let raw = !mobile; // falls back to base64 for good after the first refusal
  let dialog = null;
  const dlg = async () => (dialog ??= await import('@tauri-apps/plugin-dialog'));

  const be = {
    kind: mobile ? 'android' : 'desktop',
    platform: info.platform,
    version: info.version,
    home: info.home,
    notesRoot: info.notes_dir, // null until chosen on first run
    defaultNotesRoot: info.default_notes_dir,
    notesName: 'notes',
    appDir: info.app_dir,
    deviceName: info.device_name,
    startupFiles: info.args || [],
    startupCompare: info.compare ? info.compare.map(norm) : null, // mnemostxt --diff left right
    canOpenAnywhere: !mobile, // desktop opens any file; Android stays in the notes folder

    async setNotesRoot(path) {
      be.notesRoot = await call('set_notes_dir', { path });
      return be.notesRoot;
    },
    async setDeviceConfig({ deviceName, appDir }) {
      await call('set_device_config', { deviceName: deviceName ?? null, appDir: appDir ?? null });
      const i = await call('app_info');
      be.deviceName = i.device_name;
      be.appDir = i.app_dir;
    },
    list: (path) => call('list_dir', { path }),
    async read(path) {
      if (raw) {
        const r = await call('read_raw', { path }); // real errors (NOT_FOUND…) surface as usual
        try { return unframe(r); } catch { raw = false; } // an odd reply: use base64 from now on
      }
      const r = await call('read_file', { path });
      return { bytes: fromBase64(r.data), mtime: r.mtime, size: r.size };
    },
    async write(path, bytes, expectedMtime) {
      if (raw) {
        try {
          return await call('write_raw', bytes, { headers: { 'x-path': encodeURIComponent(path), 'x-expect': expectedMtime == null ? '' : String(expectedMtime) } });
        } catch (e) { if (e.code !== 'RAW') throw e; raw = false; }
      }
      return call('write_file', { path, data: toBase64(bytes), expectedMtime: expectedMtime ?? null });
    },
    remove: (path) => call('remove_file', { path }),
    stat: (path) => call('stat_path', { path }),
    mkdirAll: (path) => call('mkdir_all', { path }),
    createFile: (path) => call('create_file', { path }),
    rename: (from, to) => call('rename_path', { from, to }),
    trash: async (path) => { const to = await call('trash_path', { path }); return to ? norm(to) : null; }, // where it went (Undo)
    trashPurge: (days) => call('trash_purge', { days }),
    // every file under the notes folder in one call: [{ rel, size, mtime }]
    tree: (path, hidden = [], max = 30000) => call('list_tree', { path, hidden, max }),
    search: (roots, query, opts) => call('search', { roots, query, regex: !!opts.regex, caseSensitive: !!opts.caseSensitive, hidden: opts.hidden || [], max: opts.max || 2000 }),

    // 0.0.1's hot-exit storage in the app's data folder; core/store.js reads it
    // once, then keeps everything in the notes folder's app folder
    loadSession: async () => { const s = await call('session_load'); return s ? JSON.parse(s) : null; },
    saveSession: (obj) => call('session_save', { json: JSON.stringify(obj) }),
    backupWrite: (id, text) => call('backup_write', { id, text }),
    backupRead: (id) => call('backup_read', { id }),
    backupDelete: (id) => call('backup_delete', { id }),
    backupList: () => call('backup_list'),

    async pickFiles() {
      const r = await (await dlg()).open({ multiple: true, directory: false });
      return r == null ? [] : (Array.isArray(r) ? r : [r]).map(norm);
    },
    async pickFolder(title) {
      const r = await (await dlg()).open({ directory: true, multiple: false, title });
      return r ? norm(r) : null;
    },
    async pickSavePath(defaultPath) {
      const r = await (await dlg()).save({ defaultPath });
      return r ? norm(r) : null;
    },
    onOpenFiles: (fn) => listen('open-files', (e) => fn((e.payload || []).map(norm))),
    onOpenCompare: (fn) => listen('open-compare', (e) => fn((e.payload || []).map(norm))),
    onDropPaths: (fn) => getCurrentWebview().onDragDropEvent((e) => { if (e.payload.type === 'drop') fn(e.payload.paths.map(norm)); }),
    onCloseRequested: (fn) => getCurrentWindow().onCloseRequested(fn),
    onQuitRequested: (fn) => listen('quit-requested', () => fn()),
    hide: () => getCurrentWindow().hide(),
    setTray: mobile ? null : (enabled) => call('tray_set', { enabled }),
    setWindowTheme: mobile ? null : (mode) => getCurrentWindow().setTheme(mode === 'light' ? 'light' : 'dark').catch(() => {}),
    setTitle: (t) => getCurrentWindow().setTitle(t).catch(() => {}),
    async toggleFullscreen() {
      const w = getCurrentWindow();
      await w.setFullscreen(!(await w.isFullscreen()));
    },
    setFullscreen: mobile ? null : (on) => getCurrentWindow().setFullscreen(!!on),
    // Mini window (F12): place and size, in physical pixels; always on top
    getBounds: mobile ? null : async () => {
      const w = getCurrentWindow();
      const [p, s] = await Promise.all([w.outerPosition(), w.innerSize()]);
      return { x: p.x, y: p.y, width: s.width, height: s.height, physical: true };
    },
    setBounds: mobile ? null : async (b) => {
      const w = getCurrentWindow();
      if (b.physical) await w.setSize(new PhysicalSize(b.width, b.height)); else await w.setSize(new LogicalSize(b.width, b.height));
      if (b.x != null && b.y != null) await w.setPosition(new PhysicalPosition(b.x, b.y));
    },
    setOnTop: mobile ? null : (on) => getCurrentWindow().setAlwaysOnTop(!!on),
    // the app's icon (Preferences → This device → Logo)
    setLogo: mobile ? null : async (mode) => {
      const { rgba, size } = await iconPixels(mode === 'dark' ? 'dark' : 'light');
      await call('set_logo', { dark: mode === 'dark', rgba, size });
    },
    // hotkeys from any app: quick capture (Ctrl+Alt+N) and show / hide (Ctrl+Alt+M)
    setHotkeys: mobile ? null : (capture, toggle) => call('set_hotkeys', { capture: capture || '', toggle: toggle || '' }),
    // start with the computer, hidden in the tray
    setAutostart: mobile || info.portable ? null : (on) => call('set_autostart', { enabled: !!on }),
    startedHidden: !!info.hidden,
    portable: !!info.portable, // portable.txt next to the exe (Windows): nothing is installed
    openCapture: mobile ? null : () => call('open_capture'),
    onCaptureSaved: mobile ? null : (fn) => listen('capture-saved', (e) => fn(e.payload)),
    quit: () => call('app_exit'),
  };
  if (mobile) {
    const { androidBridge } = await import('./android.js');
    be.android = androidBridge();
    // first start: name this device after the phone model
    if (!info.device_name_set && be.android?.deviceModel) {
      const model = be.android.deviceModel();
      if (model) await be.setDeviceConfig({ deviceName: model }).catch(() => {});
    }
    if (be.android?.pickFolder) be.pickFolder = () => be.android.pickFolder();
    if (be.android?.takeOpenRequests) {
      // a widget tap, or a file from another app: opened at start, or handed over while the app runs
      be.openedDir = be.android.openedDir();
      be.startupFiles = be.android.takeOpenRequests();
      be.onOpenFiles = (fn) => {
        const drain = () => { const list = be.android.takeOpenRequests(); if (list.length) fn(list); };
        be.android.onOpenRequest(drain);
        drain();
      };
    }
  }
  return be;
}

const norm = (p) => String(p).replace(/\\/g, '/');

// The logo picture (public/logo-light.png, logo-dark.png) as raw pixels, base64.
async function iconPixels(mode) {
  const size = 128;
  // an <img>, not fetch(): the window's content policy allows images from the app, not requests
  const img = new Image();
  img.src = `./logo-${mode}.png`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0, size, size);
  return { rgba: toBase64(new Uint8Array(g.getImageData(0, 0, size, size).data.buffer)), size };
}
