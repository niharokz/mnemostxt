// Folder compare (Linux, Windows, web), Beyond Compare style: two folders as
// one tree. Each row is a file or folder with its state: the same, different,
// or only on one side. Double-click a pair to compare the two files; copy a
// file or folder to the other side; open either one. Hidden names (Preferences
// → Files) and the app folder are left out. The logic is core/foldercmp.js.
import { walk, pair, sameBytes, counts, visible, settleFolders } from '../core/foldercmp.js';
import { appDirOf } from '../core/settings.js';
import { basename, dirname, join, pretty, isInside } from '../core/paths.js';
import { h, icon } from './dom.js';
import { toast, confirm, contextMenu, holdDialog } from './dialogs.js';
import { pick } from './picker.js';
import { openCompare } from './compareView.js';

const MARK = { same: '=', diff: '≠', check: '…', left: '◀', right: '▶' };
const SAY = { same: 'the same', diff: 'different', check: 'checking', left: 'only on the left', right: 'only on the right' };
let current = null;

export async function compareFolders(app, left = null, right = null) {
  current?.close();
  const w = new FolderCompare(app);
  current = w;
  await w.start(left, right);
}

class FolderCompare {
  constructor(app) {
    this.app = app;
    this.be = app.backend;
    this.side = { l: null, r: null };
    this.rows = [];
    this.filter = 'all';
    this.closedDirs = new Set();
    this.token = 0;
  }

  async start(left, right) {
    const d = h('dialog.foldercmp', { 'aria-label': 'Compare folders' });
    this.dialog = d;
    this.bar = h('div.cmp-bar');
    this.heads = h('div.cmp-heads');
    this.list = h('div.fc-list', { role: 'tree', tabindex: '0' });
    this.status = h('div.cmp-status');
    d.append(this.bar, this.heads, this.list, this.status);
    d.addEventListener('cancel', (e) => { e.preventDefault(); this.close(); });
    d.addEventListener('keydown', (e) => {
      if (e.key === 'F5') { e.preventDefault(); this.scan(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w') { e.preventDefault(); this.close(); }
    });
    document.body.append(d);
    this.release = holdDialog();
    d.showModal();
    this.drawBar();
    this.side.l = left;
    this.side.r = right;
    this.drawHeads();
    if (!left) this.side.l = await this.choose('l');
    if (this.side.l && !this.side.r) this.side.r = await this.choose('r');
    this.drawHeads();
    await this.scan();
  }

  close() {
    if (!this.dialog?.open) return;
    this.token++;
    this.dialog.close();
    this.dialog.remove();
    this.release?.();
    if (current === this) current = null;
  }

  // ── choosing folders ─────────────────────────────────────
  async choose(s) {
    const be = this.be;
    const title = s === 'l' ? 'Left folder' : 'Right folder';
    if (be.pickFolder && be.canOpenAnywhere) return be.pickFolder(title);
    // web: folders inside the notes folder
    const files = await this.app.index.files().catch(() => []);
    const dirs = new Set(['']);
    for (const f of files) { let p = dirname(f.rel); while (p && !dirs.has(p)) { dirs.add(p); p = dirname(p); } }
    const v = await pick({ title, placeholder: 'Folder', items: [...dirs].sort().map((p) => ({ label: p || be.notesName, value: p || '\u0000root' })) });
    if (v == null) return null;
    return v === '\u0000root' ? be.notesRoot : join(be.notesRoot, v);
  }

  label(p) {
    if (p == null) return 'Choose a folder…';
    if (this.be.kind === 'web') return p ? `${this.be.notesName}/${p}` : this.be.notesName;
    return pretty(p, this.be.home);
  }

  // ── scanning ─────────────────────────────────────────────
  skipper(root) {
    const s = this.app.settings.values;
    const appDir = this.be.notesRoot != null ? join(this.be.notesRoot, appDirOf(this.be)) : null;
    return (name, path) => (!s.showHidden && s.hidden.includes(name)) || name.startsWith('.') || (appDir != null && isInside(path, appDir) && !isInside(root, appDir));
  }

  async scan() {
    const { l, r } = this.side;
    if (l == null || r == null) { this.rows = []; this.draw(); return; }
    const token = ++this.token;
    this.status.replaceChildren(h('span.muted', {}, 'Reading both folders…'));
    const [a, b] = await Promise.all([walk(this.be, l, { skip: this.skipper(l) }), walk(this.be, r, { skip: this.skipper(r) })]);
    if (token !== this.token) return;
    this.truncated = a.truncated || b.truncated;
    this.rows = pair(a, b);
    this.draw();
    await this.checkContents(token);
  }

  // Same size, other time: read both and compare the bytes (a few at a time).
  async checkContents(token) {
    const todo = this.rows.filter((x) => x.status === 'check');
    let i = 0;
    const one = async () => {
      while (i < todo.length && token === this.token) {
        const row = todo[i++];
        try {
          const [x, y] = await Promise.all([this.be.read(join(this.side.l, row.rel)), this.be.read(join(this.side.r, row.rel))]);
          row.status = sameBytes(x.bytes, y.bytes) ? 'same' : 'diff';
        } catch { row.status = 'diff'; }
      }
    };
    await Promise.all([one(), one(), one(), one()]);
    if (token !== this.token) return;
    settleFolders(this.rows);
    this.draw();
  }

  // ── drawing ──────────────────────────────────────────────
  drawBar() {
    const btn = (label, title, fn, on = false) => h('button.ghost', { type: 'button', title, class: on ? 'on' : '', onclick: fn }, label);
    const f = (id, label) => btn(label, `Show ${label.toLowerCase()}`, () => { this.filter = id; this.drawBar(); this.draw(); }, this.filter === id);
    this.bar.replaceChildren(
      h('strong.cmp-title', {}, 'Compare folders'),
      f('all', 'All'), f('diffs', 'Differences'), f('same', 'Same'),
      h('span.cmp-sep'),
      btn('Expand all', 'Open every folder', () => { this.closedDirs.clear(); this.draw(); }),
      btn('Collapse all', 'Close every folder', () => { for (const x of this.rows) if (x.dir) this.closedDirs.add(x.key); this.draw(); }),
      h('span.cmp-sep'),
      btn('Refresh', 'Compare again (F5)', () => this.scan()),
      btn('Swap', 'Swap the two sides', () => { this.side = { l: this.side.r, r: this.side.l }; this.drawHeads(); this.scan(); }),
      h('span.grow'),
      btn('Close', 'Close (Esc)', () => this.close()),
    );
  }

  drawHeads() {
    const head = (s) => h('div.cmp-side', {},
      h('span.cmp-pick', {}, icon('folder'), h('span.cmp-name', { title: this.side[s] || '' }, this.label(this.side[s]))),
      h('button.ghost', { type: 'button', onclick: async () => { const p = await this.choose(s); if (p != null) { this.side[s] = p; this.drawHeads(); this.scan(); } } }, 'Choose…'));
    this.heads.replaceChildren(head('l'), h('span.cmp-swap'), head('r'));
  }

  draw() {
    const shown = visible(this.rows, this.filter === 'diffs' ? 'diffs' : this.filter);
    const out = [];
    const hiddenUnder = (row) => { let p = row.parent; while (p) { if (this.closedDirs.has(p)) return true; p = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''; } return false; };
    for (const row of shown) {
      if (hiddenUnder(row)) continue;
      out.push(this.drawRow(row));
    }
    if (!this.rows.length) out.push(h('div.fc-empty.muted', {}, this.side.l && this.side.r ? 'Both folders are empty.' : 'Choose two folders to compare.'));
    else if (!out.length) out.push(h('div.fc-empty.muted', {}, this.filter === 'same' ? 'Nothing is the same.' : 'No differences.'));
    this.list.replaceChildren(...out);
    const c = counts(this.rows);
    this.status.replaceChildren(
      h('span', {}, `${c.diff} different`), h('span', {}, `${c.left} only left`), h('span', {}, `${c.right} only right`), h('span', {}, `${c.same} the same`),
      c.check ? h('span.muted', {}, `checking ${c.check}…`) : null,
      this.truncated ? h('span.warn', {}, 'Stopped at 20,000 items') : null,
      h('span.grow'), h('span.muted', {}, 'Double-click a pair to compare · right-click for more'));
  }

  drawRow(row) {
    const side = (x) => (x ? h('div.fc-cell', {},
      h('span.fc-ind', { style: { width: row.depth * 14 + 'px' } }),
      row.dir ? icon(this.closedDirs.has(row.key) ? 'chevronRight' : 'chevronDown', 'i tw') : h('span.tw'),
      icon(row.dir ? 'folder' : 'fileText', 'i ti'),
      h('span.fc-name', {}, row.name),
      row.dir ? null : h('span.fc-meta.muted', {}, size(x.size)),
      row.dir ? null : h('span.fc-meta.muted', {}, when(x.mtime))) : h('div.fc-cell.none'));
    const el = h('div.fc-row', { class: `st-${row.status}${row.dir ? ' dir' : ''}`, title: `${row.rel}: ${SAY[row.status]}`, tabindex: '-1' },
      side(row.l), h('div.fc-mark', { 'aria-label': SAY[row.status] }, MARK[row.status]), side(row.r));
    el.addEventListener('click', () => { if (row.dir) { this.closedDirs.has(row.key) ? this.closedDirs.delete(row.key) : this.closedDirs.add(row.key); this.draw(); } });
    el.addEventListener('dblclick', () => { if (!row.dir) this.compareRow(row); });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); this.menu(e.clientX, e.clientY, row); });
    return el;
  }

  // ── actions ──────────────────────────────────────────────
  compareRow(row) {
    if (row.dir) return;
    if (!row.l || !row.r) { this.open(row, row.l ? 'l' : 'r'); return; }
    openCompare(this.app, { left: { path: join(this.side.l, row.rel) }, right: { path: join(this.side.r, row.rel) } });
  }

  async open(row, s) {
    const path = join(this.side[s], row.rel);
    this.close();
    if (row.dir) this.app.addRoot(path); else await this.app.open(path);
  }

  menu(x, y, row) {
    const ro = this.be.readOnly;
    const items = [];
    if (!row.dir && row.l && row.r) items.push({ label: 'Compare the two files', run: () => this.compareRow(row) }, '-');
    if (row.l) items.push({ label: 'Copy to the right →', disabled: ro, run: () => this.copy(row, 'l', 'r') });
    if (row.r) items.push({ label: '← Copy to the left', disabled: ro, run: () => this.copy(row, 'r', 'l') });
    items.push('-');
    if (row.l && !row.dir) items.push({ label: 'Open the left one', run: () => this.open(row, 'l') });
    if (row.r && !row.dir) items.push({ label: 'Open the right one', run: () => this.open(row, 'r') });
    if (row.dir) items.push({ label: 'Show the left folder in the sidebar', disabled: !row.l, run: () => this.open(row, 'l') });
    contextMenu(x, y, items);
  }

  // Copies a file, or a folder with everything in it, to the other side.
  async copy(row, from, to) {
    const src = join(this.side[from], row.rel), dst = join(this.side[to], row.rel);
    const replacing = row.dir ? this.rows.filter((x) => !x.dir && x[from] && x[to] && (x.rel === row.rel || x.rel.startsWith(row.rel + '/'))).length : row[to] ? 1 : 0;
    if (replacing && !(await confirm('Replace?', row.dir ? `${replacing} file${replacing > 1 ? 's' : ''} in ${basename(dst)} will be replaced.` : `${basename(dst)} will be replaced with the ${from === 'l' ? 'left' : 'right'} one.`, { ok: 'Replace', danger: true }))) return;
    const files = row.dir ? this.rows.filter((x) => !x.dir && x[from] && x.rel.startsWith(row.rel + '/')).map((x) => x.rel) : [row.rel];
    let n = 0;
    try {
      if (row.dir) await this.be.mkdirAll(dst);
      for (const rel of files) {
        const r = await this.be.read(join(this.side[from], rel));
        const target = join(this.side[to], rel);
        await this.be.mkdirAll(dirname(target));
        await this.be.write(target, r.bytes, null);
        n++;
      }
    } catch (e) { toast(`Copy stopped: ${e.message}`, { error: true }); }
    // open tabs of the copied files reload; the sidebar sees the change
    for (const rel of files) { const d = this.app.findDoc(join(this.side[to], rel)); if (d && !this.app.dirty(d)) await this.app.reload(d, { force: true }); }
    this.app.emit('tree-changed', dirname(dst));
    toast(`Copied ${n} file${n === 1 ? '' : 's'}`);
    await this.scan();
  }
}

const size = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const when = (ms) => {
  if (!ms) return '';
  const d = new Date(ms), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
