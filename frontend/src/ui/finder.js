// Quick find (Ctrl+K) and the command palette (Ctrl+Shift+P): one box near the
// top. Quick find shows notes whose name or folder matches at once (the file
// index), then lines inside notes as the search returns them (the backend's
// Find in files). The palette lists every command with its keys.
import { sheet } from './dialogs.js';
import { h, icon, debounce } from './dom.js';
import { fuzzyScore } from '../core/wiki.js';
import { dirname } from '../core/paths.js';

// A list box with keyboard navigation; `draw(q)` gives its rows: [{ label, detail, hint, icon, run }].
function finderBox({ title, placeholder, rows, cls = '' }) {
  const input = h('input', { type: 'search', placeholder, autofocus: true, spellcheck: 'false', autocapitalize: 'off', enterkeyhint: 'go' });
  const list = h('div.find-list', { role: 'listbox' });
  let shown = [], at = 0, dialog = null;
  const run = (row) => { dialog?.done(); setTimeout(() => row.run(), 0); };
  const mark = () => {
    [...list.querySelectorAll('.find-row')].forEach((el, i) => el.classList.toggle('on', i === at));
    list.querySelectorAll('.find-row')[at]?.scrollIntoView({ block: 'nearest' });
  };
  const render = (groups) => {
    shown = groups.flatMap((g) => g.rows);
    at = Math.min(at, Math.max(0, shown.length - 1));
    let i = 0;
    list.replaceChildren(...groups.filter((g) => g.rows.length || g.note).flatMap((g) => [
      g.title ? h('div.find-sec', {}, g.title, g.note ? h('span.muted', {}, g.note) : null) : null,
      ...g.rows.map((row) => {
        const n = i++;
        return h('button.find-row', { type: 'button', role: 'option', onclick: () => run(row), onpointermove: () => { if (at !== n) { at = n; mark(); } } },
          row.icon ? icon(row.icon, 'i') : null,
          h('span.find-l', {}, row.label),
          row.detail ? h('span.find-d.muted', {}, row.detail) : null,
          row.hint ? h('kbd', {}, row.hint) : null);
      }),
    ].filter(Boolean)));
    if (!shown.length && !groups.some((g) => g.note)) list.append(h('p.muted.find-empty', {}, 'Nothing found'));
    mark();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (shown.length) { at = (at + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; mark(); }
    } else if (e.key === 'Enter') { e.preventDefault(); if (shown[at]) run(shown[at]); }
  });
  const update = () => { at = 0; rows(input.value.trim(), render); };
  input.addEventListener('input', update);
  update();
  const p = sheet({ title, body: h('div.finder', {}, input, list), wide: true, cls: 'finder-sheet ' + cls });
  dialog = list.closest('dialog');
  return p;
}

// Quick find: notes by name at once, then text inside notes.
export function quickFind(app) {
  const be = app.backend;
  let token = 0;
  const content = debounce(async (q, names, render, t) => {
    let hits = [];
    try { hits = await be.search(be.notesRoot != null ? [be.notesRoot] : [], q, { regex: false, caseSensitive: false, hidden: app.settings.get('hidden'), max: 60 }); } catch { /* offline: names only */ }
    if (t !== token) return;
    const root = be.notesRoot;
    const rel = (p) => (be.kind === 'web' ? p : p.startsWith(root + '/') ? p.slice(root.length + 1) : p);
    render([names, { title: 'In notes', rows: hits.slice(0, 40).map((x) => ({ icon: 'search', label: x.text.trim().slice(0, 120), detail: `${rel(x.path)}:${x.line}`, run: () => app.open(x.path, { line: x.line, col: x.col }) })) }]);
  }, 220);
  return finderBox({
    title: 'Quick find',
    placeholder: 'Find a note or text in notes…',
    cls: 'quick-find',
    rows: async (q, render) => {
      const t = ++token;
      const files = await app.index.files({ fresh: false }).catch(() => []);
      if (t !== token) return;
      const open = new Set(app.docs.map((d) => d.path));
      const items = q
        ? files.map((f) => [fuzzyScore(q, f.rel), f]).filter(([s]) => s >= 0).sort((a, b) => b[0] - a[0]).slice(0, 12).map(([, f]) => f)
        : [...files].sort((a, b) => (open.has(b.path) - open.has(a.path)) || (b.mtime || 0) - (a.mtime || 0)).slice(0, 12);
      const names = { title: q ? 'Notes' : 'Recent', rows: items.map((f) => ({ icon: 'fileText', label: f.name, detail: dirname(f.rel), run: () => app.open(f.path) })) };
      if (q.length < 2) { render([names]); return; }
      render([names, { title: 'In notes', rows: [], note: ' searching…' }]);
      content(q, names, render, t);
    },
  });
}

// Command palette: every command (menus, keys) by name.
export function commandPalette(app, ui) {
  const cmds = ui.commands.filter((c) => !c.when || c.when());
  const recent = app.ui.recentCommands || [];
  return finderBox({
    title: 'Commands',
    placeholder: 'Type a command…',
    rows: (q, render) => {
      const label = (c) => (c.checked ? `${c.checked() ? '✓ ' : ''}${c.label}` : c.label);
      const list = q
        ? cmds.map((c) => [fuzzyScore(q, c.label), c]).filter(([s]) => s >= 0).sort((a, b) => b[0] - a[0]).map(([, c]) => c)
        : [...recent.map((id) => cmds.find((c) => c.id === id)).filter(Boolean), ...cmds.filter((c) => !recent.includes(c.id))];
      render([{ rows: list.slice(0, 200).map((c) => ({ label: label(c), detail: c.id.split('.')[0], hint: c.keys[0] || '', run: () => {
        app.ui.recentCommands = [c.id, ...recent.filter((x) => x !== c.id)].slice(0, 8);
        app.saveSession();
        c.run();
      } })) }]);
    },
  });
}
