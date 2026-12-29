// Preferences: a form over the one settings.json, in sections. Every change
// saves at once (it is the same file on every device). "Open settings.json"
// edits it raw; anything not shown here can be set there too.
//
// Two things are per device and live next to the notes folder path instead
// (desktop and Android): this device's name (used in scratch file names) and
// the app folder.
//
// Per platform (0.1.0): each row has a pin, "All devices" or "Linux only"
// (Windows, Android, …). A pinned setting keeps its own value on this platform
// (settings.json → "platforms"). Window and panel opacity, the font, the tray
// and the Android icon are always per platform.
import { sheet, toast, alert } from './dialogs.js';
import { h } from './dom.js';
import { allThemes, resolveTheme, themeIdFor, COLOR_GROUPS, COLOR_LABELS, hexOrNull, BUILTIN } from '../core/themes.js';
import { appDirOf, DEFAULT_APP_DIR } from '../core/settings.js';
import { normalizeCombo } from '../core/keys.js';
import { APP_NAME } from '../core/brand.js';

const SECTIONS = [
  ['simple', 'Simple'],
  ['appearance', 'Appearance'],
  ['editor', 'Editor'],
  ['saving', 'Saving'],
  ['files', 'Files'],
  ['keys', 'Keyboard'],
  ['device', 'This device'],
];

// The settings window with its sections.
export function showSettings(app, ui, first = app.ui.prefsSection || 'simple') {
  const s = app.settings;
  const be = app.backend;
  const content = h('div.set-content');
  const nav = h('nav.set-nav');
  let current = first;

  // ── small controls ───────────────────────────────────────
  // "All devices" ⇄ "Linux only": where a change to this setting goes
  const pin = (key) => {
    if (!key) return null;
    const where = s.platformLabel;
    if (s.perPlatform(key)) return h('span.pin.on.fixed', { title: `Always kept separately for ${where}` }, `${where} only`);
    const b = h('button.pin', { type: 'button', onclick: (e) => { e.preventDefault(); e.stopPropagation(); s.pin(key, !s.pinned(key)); render(); } });
    const on = s.pinned(key);
    b.classList.toggle('on', on);
    b.textContent = on ? `${where} only` : 'All devices';
    b.title = on ? `Has its own value on ${where}. Click to use the shared value again.` : `Shared by every device. Click to keep a separate value on ${where}.`;
    return b;
  };
  const seg = (key, options) => {
    const box = h('div.seg', { role: 'group', 'data-key': key });
    const draw = () => box.replaceChildren(...options.map(([val, label]) => h('button', { type: 'button', 'aria-pressed': String(s.get(key) === val), onclick: () => { s.set({ [key]: val }); draw(); } }, label)));
    draw();
    return box;
  };
  const num = (key, min, max, step = 1) => h('input', { type: 'number', min, max, step, value: s.get(key), 'data-key': key, oninput: (e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= min && n <= max) s.set({ [key]: n }); } });
  const text = (key, { placeholder = '', pattern } = {}) => h('input', {
    value: s.get(key), placeholder, 'data-key': key, spellcheck: 'false', autocapitalize: 'off',
    onchange: (e) => { const v = e.target.value.trim(); if (pattern && !pattern.test(v)) { toast('Not a valid value', { error: true }); e.target.value = s.get(key); return; } s.set({ [key]: v }); },
  });
  const sw = (key, label, hint, after) => h('label.sw', {},
    h('input', { type: 'checkbox', checked: !!s.get(key), onchange: (e) => { s.set({ [key]: e.target.checked }); after?.(e.target.checked); } }),
    h('span', {}, h('span.set-l', {}, label, pin(key)), hint ? h('small', {}, hint) : null));
  const row = (label, control, hint) => h('div.set-row', {}, h('div', {}, h('div.set-l', {}, label, pin(control?.dataset?.key)), hint ? h('small', {}, hint) : null), control);
  const select = (key, options) => h('select', { 'data-key': key, onchange: (e) => s.set({ [key]: e.target.value }) },
    options.map(([v, l]) => h('option', { value: v, selected: s.get(key) === v }, l)));

  // ── sections ─────────────────────────────────────────────
  const themeOptions = () => Object.entries(allThemes(s.get('themes'))).map(([id, t]) => [id, (t.label || id) + (t.custom ? ' (yours)' : '')]);

  // the text sizes and fonts (phones have their own sizes)
  const textRows = () => [
    app.mobile
      ? row('Text size', num('phoneFontSize', 9, 30), 'The notes on phones')
      : row('Font size', num('fontSize', 8, 40), 'On desktop and web'),
    app.mobile ? row('Interface size', seg('phoneUiSize', [[12, 'S'], [13, 'M'], [14, 'L'], [15, 'XL']]), 'Menus, lists and buttons on phones') : null,
    row('Font', text('fontFamily', { placeholder: 'JetBrains Mono' }), 'For the notes: any installed font; empty = JetBrains Mono'),
    row('Interface font', text('uiFontFamily', { placeholder: 'System font' }), 'Menus, lists and buttons; empty = the system\'s'),
  ];

  // "Simple": the settings people change, all on one page (0.1.2)
  const simple = () => [
    h('p.muted', {}, 'The settings changed most. The sections on the left have everything else.'),
    row('Theme', select('theme', [...themeOptions(), ['system', 'Follow system']])),
    row('Logo', seg('logo', [['light', 'Light'], ['dark', 'Dark']]), 'This device'),
    ...textRows().slice(0, app.mobile ? 2 : 1),
    sw('wordWrap', 'Word wrap'),
    sw('lineNumbers', 'Line numbers'),
    sw('vim', 'Vim mode', 'This device only'),
    app.mobile ? sw('phoneKeyboard', 'Keyboard suggestions and autocorrect', 'The phone keyboard\'s suggestions, capitals and swipe typing in notes') : null,
    row('Autosave', seg('autosave', [['notes', 'Notes folder'], ['all', 'All files'], ['off', 'Off']])),
    row('Inbox', text('inbox', { pattern: /^[\w .-]+(\/[\w .-]+)*$/ }), `New notes go to ${be.notesName}/<this>`),
    be.kind === 'desktop' && be.setTray ? sw('keepInTray', 'Keep running in the tray') : null,
    be.kind === 'desktop' && be.setAutostart ? sw('autostart', `Start with ${be.platform === 'windows' ? 'Windows' : 'the computer'}, in the tray`, 'Quick capture and the show/hide key then always work') : null,
    be.kind === 'android' ? sw('androidLock', 'Lock with fingerprint, face or screen lock') : null,
  ];

  const sections = {
    simple,
    appearance: () => [
      row('Theme', select('theme', [...themeOptions(), ['system', 'Follow system']])),
      s.get('theme') === 'system' ? row('…when the system is dark', select('themeDark', themeOptions())) : null,
      s.get('theme') === 'system' ? row('…when the system is light', select('themeLight', themeOptions())) : null,
      themeEditor(),
      be.kind === 'desktop' ? row('Window opacity', slider('windowOpacity'), be.platform === 'linux'
        ? 'Below 100% the editor background is see-through. Needs a compositor (picom, KWin, Mutter). picom can also blur what is behind: blur-background = true; blur-method = "dual_kawase"; in picom.conf.'
        : 'Below 100% the editor background is see-through.') : null,
      be.kind === 'desktop' ? row('Panel opacity', slider('panelOpacity', { auto: true }), 'Sidebar, tabs, menus and status bar. Auto: a little more solid than the window.') : null,
      ...textRows(),
      row('Line height', num('lineHeight', 1, 3, 0.05)),
      sw('lineNumbers', 'Line numbers'),
      sw('highlightActiveLine', 'Highlight current line'),
      sw('showWhitespace', 'Show whitespace'),
      sw('wordWrap', 'Word wrap'),
      sw('typewriter', 'Typewriter scrolling', 'The line you type stays in the middle of the window'),
      app.mobile ? null : sw('minimap', 'Minimap'),
    ],
    editor: () => [
      row('Tab width', num('tabSize', 1, 16)),
      sw('indentWithTabs', 'Indent with tabs'),
      sw('autoCloseBrackets', 'Auto-close brackets and quotes'),
      sw('spellcheck', 'Check spelling', 'Uses the spell checker of the browser or the system web view, where there is one'),
      app.mobile ? sw('phoneKeyboard', 'Keyboard suggestions and autocorrect', 'The phone keyboard\'s suggestions, capitals and swipe typing in notes (on phones)') : null,
      sw('vim', 'Vim mode', 'Vim key bindings in the editor (not in Compare). Ctrl+S, Ctrl+W and Ctrl+Tab stay the app\'s; :w saves, :q closes, :wq both. The status bar turns it on and off too. This device only.'),
      row('New file line endings', seg('newFileEol', [['LF', 'LF'], ['CRLF', 'CRLF']])),
      sw('trimTrailingWhitespaceOnSave', 'Trim trailing whitespace on save'),
      sw('insertFinalNewlineOnSave', 'End files with a newline on save'),
      sw('markdownPreviewOnOpen', 'Open markdown preview with .md files'),
    ],
    saving: () => [
      row('Autosave', seg('autosave', [['notes', 'Notes folder'], ['all', 'All files'], ['off', 'Off']]), 'Unsaved edits are always kept and restored on restart'),
      row('Autosave delay (ms)', num('autosaveDelayMs', 200, 60000, 100)),
      row('Keep unsaved edits after (ms)', num('backupDelayMs', 200, 10000, 100), 'How soon edits are copied for restore after a crash or restart'),
      row('Inbox', text('inbox', { pattern: /^[\w .-]+(\/[\w .-]+)*$/ }), `Inside ${be.notesName}. A new tab is ${app.store.device}_01, ${app.store.device}_02 … and is saved as you type to <this>/${app.store.device}_01.md (the lowest free number). Quick capture, pasted images${be.kind === 'android' ? ' and Share' : ''} go here too.`),
      row('Versions kept per note', num('historyKept', 0, 500), `File → History. Copies live in ${be.notesName}/${appDirOf(be)}/history; 0 turns history off`),
      row('At most one version every (minutes)', num('historyMinutes', 0, 1440)),
    ],
    files: () => [
      be.setNotesRoot
        ? row('Notes folder', h('button', { type: 'button', onclick: async () => { close(); await app.chooseNotesRoot(); } }, 'Change…'), be.notesRoot)
        : row('Notes folder', h('span.muted', {}, be.notesName), 'Set on the server (MNEMOSTXT_NOTES)'),
      sw('showHidden', 'Show hidden items'),
      h('label.f', {}, h('span', {}, 'Hidden names (one per line)'),
        h('textarea', { rows: 3, spellcheck: 'false', onchange: (e) => s.set({ hidden: e.target.value.split(/[\n,]/).map((x) => x.trim()).filter(Boolean) }) }, s.get('hidden').join('\n'))),
      row("Today's note folder", text('dailyFolder', { pattern: /^[\w .-]+(\/[\w .-]+)*$/ }), `Notes → Today's note opens ${be.notesName}/<this>/<date>.md (the template is "dailyTemplate" in settings.json)`),
      row('Templates folder', text('templatesFolder', { pattern: /^[\w .-]+(\/[\w .-]+)*$/ }), `File → New from template (or right-click +): a file of ${be.notesName}/<this>, saved in the inbox. {date} {time} {device} {title} are filled in, in its name and text; {title} is asked for.`),
      sw('confirmTrash', 'Ask before moving to trash', 'Off: a note goes to trash at once, and the message that follows has Undo'),
      row('Keep trash for (days)', num('trashDays', 1, 3650), 'Settings → Empty trash removes older items'),
      row('Open plain above (MB)', num('plainAboveMB', 1, 50), 'Larger files open faster: no highlighting, folding or word wrap'),
      row('Open read-only above (MB)', num('readOnlyAboveMB', 1, 50)),
      row('Check open files for changes every (s)', num('diskCheckSeconds', 5, 3600)),
      row('Recently closed files kept', num('recentlyClosedKept', 0, 200)),
    ],
    keys: () => keyEditor(),
    device: () => deviceSection(),
  };

  // ── themes: copy a theme, then change its colours ────────
  function themeEditor() {
    const custom = s.get('themes') || {};
    const id = themeIdFor(s.values);
    const isOwn = Object.prototype.hasOwnProperty.call(custom, id);
    const box = h('div.theme-ed');
    const copy = () => {
      const base = resolveTheme(id, custom);
      let n = 1;
      while (custom[`my-theme-${n}`] || BUILTIN[`my-theme-${n}`]) n++;
      const newId = `my-theme-${n}`;
      s.set({ themes: { ...custom, [newId]: { label: `My theme ${n}`, base: id, mode: base.mode } }, theme: newId });
      render('appearance');
    };
    if (!isOwn) {
      box.append(h('div.row', {}, h('span.muted.grow', {}, 'Built-in themes cannot be changed. Make a copy to edit its colours.'), h('button', { type: 'button', onclick: copy }, 'Copy and edit')));
      return box;
    }
    const t = custom[id];
    const resolved = resolveTheme(id, custom);
    const put = (patch) => s.set({ themes: { ...s.get('themes'), [id]: { ...s.get('themes')[id], ...patch } } });
    const unset = (k) => { const next = { ...s.get('themes')[id] }; delete next[k]; s.set({ themes: { ...s.get('themes'), [id]: next } }); };
    box.append(
      h('div.row', {},
        h('input.grow', { value: t.label || id, 'aria-label': 'Theme name', onchange: (e) => put({ label: e.target.value.trim() || id }) }),
        h('select', { 'aria-label': 'Light or dark', onchange: (e) => put({ mode: e.target.value }) },
          [['dark', 'Dark'], ['light', 'Light']].map(([v, l]) => h('option', { value: v, selected: resolved.mode === v }, l))),
        h('button', { type: 'button', onclick: copy }, 'Copy'),
        h('button.danger', { type: 'button', onclick: () => { const next = { ...s.get('themes') }; delete next[id]; s.set({ themes: next, theme: t.base && allThemes(next)[t.base] ? t.base : 'nss-dark' }); render('appearance'); } }, 'Delete')),
      h('small.muted', {}, `Based on ${allThemes(custom)[t.base]?.label || t.base || 'nss dark'}. Colours you have not changed follow it. Stored in settings.json → "themes" → "${id}".`),
      ...COLOR_GROUPS.map(([group, keys]) => h('details.colors', { open: group === 'Syntax' },
        h('summary', {}, group),
        h('div.color-grid', {}, keys.map((k) => {
          const own = typeof t[k] === 'string';
          const hex = hexOrNull(resolved[k]);
          return h('label.color', { class: own ? 'own' : '', title: own ? `${k}: ${t[k]} (click × to follow the base theme)` : `${k}: ${resolved[k]} (from the base theme)` },
            h('input', { type: 'color', value: hex || '#888888', oninput: (e) => put({ [k]: e.target.value }) }),
            h('span', {}, COLOR_LABELS[k] || k),
            own ? h('button.ghost.icon.sm', { type: 'button', 'aria-label': 'Reset', onclick: (e) => { e.preventDefault(); unset(k); render('appearance'); } }, '×') : null);
        })))),
    );
    return box;
  }

  // 20–100 %; with auto, the far left (15) means "auto" (stored as 0)
  function slider(key, { auto = false } = {}) {
    const label = (v) => (auto && !v ? 'Auto' : Math.round(v * 100) + '%');
    const out = h('span.muted', {}, label(s.get(key)));
    const input = h('input', { type: 'range', min: auto ? 15 : 20, max: 100, step: 1, value: auto && !s.get(key) ? 15 : Math.round(s.get(key) * 100),
      oninput: (e) => { const n = Number(e.target.value); const v = auto && n < 20 ? 0 : n / 100; s.set({ [key]: v }); out.textContent = label(v); } });
    return h('div.row', { 'data-key': key }, input, out);
  }

  // ── key bindings: type keys like "Ctrl+Shift+D, F5" ─────
  function keyEditor() {
    const filter = h('input', { type: 'search', placeholder: 'Filter commands', spellcheck: 'false' });
    const list = h('div.key-list');
    const draw = () => {
      const q = filter.value.trim().toLowerCase();
      const cmds = ui.commands.filter((c) => !c.theme && (!q || c.label.toLowerCase().includes(q) || c.id.includes(q) || c.keys.some((k) => k.toLowerCase().includes(q))));
      list.replaceChildren(...cmds.map((c) => {
        const input = h('input.mono', { value: c.keys.join(', '), placeholder: 'none', spellcheck: 'false', title: 'Separate keys with commas. Press Enter to save.' });
        const save = () => {
          const parts = input.value.split(',').map((x) => x.trim()).filter(Boolean);
          let keys;
          try { keys = parts.map(normalizeCombo); } catch { toast('Not a key combination', { error: true }); return; }
          const map = { ...s.get('keybindings') };
          if (keys.join() === c.defaultKeys.join()) delete map[c.id]; else map[c.id] = keys;
          s.set({ keybindings: map });
          const clash = ui.commands.filter((o) => o !== c && o.keys.some((k) => keys.includes(k)));
          if (clash.length) toast(`Also used by: ${clash.map((o) => o.label).join(', ')}`);
          draw();
        };
        input.addEventListener('change', save);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
        return h('div.key-row', { class: c.remapped ? 'own' : '' },
          h('div', {}, h('div', {}, c.label), h('small.muted.mono', {}, c.id)),
          input,
          c.remapped ? h('button.ghost.icon.sm', { type: 'button', title: `Back to ${c.defaultKeys.join(', ') || 'none'}`, onclick: () => { const map = { ...s.get('keybindings') }; delete map[c.id]; s.set({ keybindings: map }); draw(); } }, '×') : h('span'));
      }));
    };
    filter.addEventListener('input', draw);
    draw();
    return [h('p.muted', {}, 'Notepad++ keys by default. Type new keys (e.g. Ctrl+Shift+D, F5); leave empty to remove. Saved in settings.json → "keybindings", for every device.'), filter, list];
  }

  // ── per-device settings ──────────────────────────────────
  function deviceSection() {
    const out = [];
    if (be.setDeviceConfig) {
      const name = h('input', { value: be.deviceName || '', spellcheck: 'false', autocapitalize: 'off' });
      const appDir = h('input', { value: appDirOf(be), spellcheck: 'false', autocapitalize: 'off', placeholder: DEFAULT_APP_DIR });
      out.push(
        h('p.muted', {}, 'These two are kept on this device only (next to the notes folder path).'),
        row('Device name', name, `New tabs are named after it (${app.store.device}_01.md in the inbox); also the state folder and history`),
        row('App folder', appDir, `Inside the notes folder. Holds settings.json, trash, history and state. Use the same on every device (default ${DEFAULT_APP_DIR}).`),
        h('div.row', {}, h('span.grow'), h('button.primary', { type: 'button', onclick: async () => {
          try {
            await be.setDeviceConfig({ deviceName: name.value.trim(), appDir: appDir.value.trim() || DEFAULT_APP_DIR });
            await app.settings.load();
            app.applyLook();
            app.emit('roots');
            toast('Saved for this device');
          } catch (e) { alert('Not saved', e.message); }
        } }, 'Save device settings')));
    } else if (be.kind === 'web') {
      out.push(row('Device name', h('span.muted', {}, be.deviceName), 'Set on the server (MNEMOSTXT_DEVICE): new tabs are ' + app.store.device + '_01.md'),
        row('App folder', h('span.muted', {}, appDirOf(be)), 'Set on the server (MNEMOSTXT_APP_DIR)'));
    }
    // the logo on this device, not tied to the theme
    out.push(row('Logo', seg('logo', [['light', 'Light'], ['dark', 'Dark']]), be.kind === 'android'
      ? 'The icon on the home screen and in the app list, and in the app. Some launchers take a few seconds to show the new one.'
      : be.kind === 'desktop'
        ? `In the app, the window and the tray${be.platform === 'linux' ? ', and the menu icon (a copy in ~/.local/share/icons; some menus show it after you sign in again)' : ''}. The installed shortcut keeps the light one.`
        : 'In the app and the browser tab.'));
    if (be.kind === 'desktop' && be.setTray) {
      out.push(h('h3', {}, 'Desktop'),
        sw('keepInTray', 'Keep running in the tray', 'Closing the window hides it; files then open instantly. Quit from the tray icon or File → Exit. Linux needs libayatana-appindicator3-1.'),
        be.setAutostart ? sw('autostart', `Start with ${be.platform === 'windows' ? 'Windows' : 'the computer'}, in the tray`, `${APP_NAME} starts hidden when you sign in, so quick capture and the show/hide key always work. Turns the tray on.`) : null,
        row('Show / hide key', text('toggleKey', { placeholder: 'Ctrl+Alt+M' }), `From any app: brings ${APP_NAME} to the front, or hides it when it is in front. Empty = off.${be.platform === 'linux' ? ' Needs X11.' : ''}`),
        row('Quick capture key', text('captureKey', { placeholder: 'Ctrl+Alt+N' }), `Works from any app while ${APP_NAME} runs (keep it in the tray): a small window, Ctrl+Enter saves a new note in the inbox. Empty = off.${be.platform === 'linux' ? ' Needs X11 (not Wayland).' : ''}`),
        be.portable ? null : h('p.muted', {}, be.platform === 'windows'
          ? `Open with: right-click a .txt or .md file → Open with → ${APP_NAME} (the installer registers it).`
          : 'From a terminal: mnemostxt file.txt, or add  alias m=mnemostxt  to ~/.bashrc and use  m file.txt.'));
    }
    if (be.kind === 'android' && be.android) {
      const a = be.android;
      const access = h('span.muted', {}, '…');
      a.hasAllFilesAccess().then((ok) => { access.textContent = ok ? 'Allowed' : 'Not allowed'; access.className = ok ? 'ok' : 'bad'; });
      out.push(h('h3', {}, 'Android'),
        row('All files access', h('div.row', {}, access, h('button', { type: 'button', onclick: () => a.openAllFilesSettings() }, 'Open system settings')), 'Needed to read and write your notes folder in shared storage'),
        row(`Share to ${APP_NAME} saves in`, h('span.muted', {}, `${be.notesName}/${s.get('inbox')}`), 'The inbox (Preferences → Saving). Shared text becomes <date>_<time>.md; shared files keep their names.'),
        sw('androidLock', 'Lock with fingerprint, face or screen lock', `Uses the phone's own lock; nothing is stored by ${APP_NAME}`, async (on) => {
          if (on && !(await a.lockAvailable())) { s.set({ androidLock: false }); alert('No screen lock', 'Set a screen lock (PIN, pattern or password) in the phone settings first.'); }
        }),
        row('Lock after (minutes in background)', num('androidLockAfterMinutes', 0, 1440), '0 = every time you come back'),
        sw('androidSecure', 'Hide in Recents and block screenshots', 'The app switcher shows a blank card and the screen cannot be captured'),
        row('App permissions', h('button', { type: 'button', onclick: () => a.openAppSettings() }, 'Open app info')),
        h('p.muted', {}, `Widgets: long-press the home screen → Widgets → ${APP_NAME}. Recent files (2×2, 3×2, 4×2), Pinned note (2×2, 4×2) and Quick capture (4×1); long-press a widget (or tap its title) for its theme, opacity, text size, font and folder or note.`));
    }
    out.push(h('p.muted.set-foot', {}, `Settings: ${be.notesName}/${appDirOf(be)}/settings.json · ${APP_NAME} ${be.version}`));
    return out;
  }

  // ── frame ────────────────────────────────────────────────
  function render(which = current) {
    current = which;
    app.ui.prefsSection = which;
    nav.replaceChildren(...SECTIONS.map(([id, label]) => h('button.ghost', { type: 'button', class: id === current ? 'on' : '', onclick: () => render(id) }, label)));
    const scroll = content.scrollTop;
    content.replaceChildren(...[sections[current]()].flat(Infinity).filter(Boolean));
    if (which === current) content.scrollTop = scroll;
  }
  // a new theme shows (or hides) its colour editor; colour edits themselves do not re-render
  const off = s.onChange((keys) => { if (keys.includes('theme') && current === 'appearance') render(); });
  render(first);

  let closeFn = null;
  const close = () => closeFn?.();
  const p = sheet({
    title: 'Preferences',
    body: h('div.settings', {}, nav, content),
    wide: true,
    onClose: off,
    actions: [
      { label: 'Open settings.json', run: () => { app.openSettingsFile(); } },
      { label: 'Done', primary: true },
    ],
  });
  closeFn = () => document.querySelector('dialog.sheet[open]')?.done?.();
  return p;
}
