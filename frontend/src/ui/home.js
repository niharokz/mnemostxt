// The home page (0.1.2): instead of an empty window — the inbox (how many
// notes wait, the newest ones with Move to… and Delete), today's note, the
// pinned folders and the notes edited last. Shown when no tab is open, and on
// Home (Alt+H, the logo). Everything comes from the file index, so it shows
// at once from the last start and fills in as the index is refreshed.
import { h, icon, logo } from './dom.js';
import { basename, dirname, join } from '../core/paths.js';
import { isoDate } from '../core/wiki.js';
import { APP_NAME } from '../core/brand.js';

export function ago(ms, now = Date.now()) {
  if (!ms) return '';
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86400);
  if (d < 7) return d === 1 ? 'yesterday' : `${d} days ago`;
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: new Date(ms).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric' });
}

export class Home {
  constructor(app, ui) {
    this.app = app;
    this.ui = ui;
    this.el = h('div.empty-state.home', { 'aria-label': 'Home' });
    this.token = 0;
    this.previews = new Map(); // path|mtime -> first line
    for (const ev of ['inbox', 'saved', 'roots']) app.on(ev, () => this.refresh());
    app.on('tree-changed', () => this.refresh());
  }

  refresh() { if (!this.el.hidden && this.el.isConnected) clearTimeout(this.t), (this.t = setTimeout(() => this.render(), 150)); }

  async render() {
    const app = this.app, be = app.backend;
    const token = ++this.token;
    const draw = (files) => { if (token === this.token) this.el.replaceChildren(this.page(files)); };
    if (be.notesRoot == null) { draw([]); return; }
    const cached = app.index.cached();
    draw(cached || []);
    const files = await app.index.files().catch(() => cached || []);
    draw(files);
    // first lines of the inbox notes (small files, read once per change)
    const inbox = this.inboxOf(files).slice(0, 8);
    let changed = false;
    await Promise.all(inbox.map(async (f) => {
      const k = `${f.path}|${f.mtime}`;
      if (this.previews.has(k) || f.size > 256 * 1024) return;
      try { this.previews.set(k, firstLine(new TextDecoder().decode((await be.read(f.path)).bytes))); changed = true; } catch { /* gone */ }
    }));
    if (changed) draw(files);
  }

  inboxOf(files) {
    const dir = this.app.store.inboxDir;
    return files.filter((f) => dirname(f.path) === dir && !f.name.startsWith('.')).sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
  }

  page(files) {
    const app = this.app, be = app.backend, ui = this.ui;
    const now = new Date();
    const inbox = this.inboxOf(files);
    const today = isoDate(now);
    const daily = join(be.notesRoot ?? '', app.settings.get('dailyFolder'), today + '.md');
    const hasDaily = files.some((f) => f.path === daily);
    const recent = [...files].filter((f) => !/\.sync-conflict-/.test(f.name) && !/\.(png|jpe?g|gif|webp)$/i.test(f.name)).sort((a, b) => (b.mtime || 0) - (a.mtime || 0)).slice(0, app.mobile ? 8 : 10);
    const desk = be.kind === 'desktop';
    const act = (ic, label, keys, run, primary = false) => h('button', { type: 'button', class: primary ? 'primary' : '', onclick: run }, icon(ic), h('span', {}, label), keys && !app.mobile ? h('kbd', {}, keys) : null);
    const row = (f, extra = []) => h('div.h-row', { role: 'button', tabindex: '0', title: f.rel, onclick: (e) => { if (!e.target.closest('.h-act')) app.open(f.path); }, onkeydown: (e) => { if (e.key === 'Enter') app.open(f.path); } },
      icon('fileText', 'i'),
      h('span.h-name', {}, f.name.replace(/\.md$/i, '')),
      h('span.h-meta.muted', {}, extra.length ? '' : dirname(f.rel) || be.notesName),
      h('span.h-time.muted', {}, ago(f.mtime)),
      ...extra);
    const greet = now.getHours() < 12 ? 'Good morning' : now.getHours() < 17 ? 'Good afternoon' : 'Good evening';
    const pins = app.roots.filter((r) => r.pinned && !r.notes);
    if (be.notesRoot == null) return h('div.welcome', {}, logo(56), h('h1', {}, APP_NAME), h('p.muted', {}, 'Choose your notes folder to begin.'));
    return h('div.h-page', {},
      h('header.h-head', {},
        logo(app.mobile ? 34 : 40),
        h('div', {}, h('h1', {}, greet), h('p.muted', {}, now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) + ` · ${app.store.device}`))),
      h('div.h-actions', {},
        act('plus', 'New note', 'Ctrl+N', () => app.newDoc(), true),
        act('calendar', hasDaily ? "Today's note" : "Start today's note", 'Alt+D', () => app.dailyNote()),
        act('search', 'Find', 'Ctrl+K', () => ui.run('search.quick')),
        desk && be.openCapture ? act('bolt', 'Capture', app.settings.get('captureKey') || '', () => be.openCapture()) : null),
      h('div.h-grid', {},
        h('section.h-card.h-inbox', {},
          h('div.h-card-h', {}, icon('inbox'), h('h2', {}, 'Inbox'), h('span.badge', { class: inbox.length ? 'on' : '' }, inbox.length), h('span.grow'),
            inbox.length ? h('button.ghost', { type: 'button', onclick: () => ui.revealInbox() }, 'Show folder') : null),
          inbox.length
            ? h('div.h-list', {}, inbox.slice(0, 8).map((f) => {
              const pv = this.previews.get(`${f.path}|${f.mtime}`);
              const r = row(f, [
                h('button.ghost.icon.sm.h-act', { type: 'button', title: 'Move to… (Ctrl+M)', 'aria-label': 'Move to', onclick: () => app.moveTo(f.path) }, icon('move')),
                h('button.ghost.icon.sm.h-act', { type: 'button', title: 'Move to trash', 'aria-label': 'Delete', onclick: () => app.trashPath(f.path) }, icon('trash')),
              ]);
              if (pv) r.querySelector('.h-meta').textContent = pv;
              return r;
            }), inbox.length > 8 ? h('button.ghost.h-more', { type: 'button', onclick: () => ui.revealInbox() }, `and ${inbox.length - 8} more`) : null)
            : h('p.muted.h-empty', {}, 'Empty. New notes, quick captures and shared links land here.')),
        h('section.h-card.h-recent', {},
          h('div.h-card-h', {}, icon('clock'), h('h2', {}, 'Recently edited')),
          recent.length ? h('div.h-list', {}, recent.map((f) => row(f))) : h('p.muted.h-empty', {}, 'Nothing yet.')),
        pins.length || app.closed.length
          ? h('section.h-card.h-pins', {},
            pins.length ? [h('div.h-card-h', {}, icon('pin'), h('h2', {}, 'Pinned folders')),
              h('div.h-chips', {}, pins.map((p) => h('button.chip', { type: 'button', title: p.path, onclick: () => { ui.toggleSidebar(true); ui.setSideView('files'); app.emit('reveal', p.path); } }, icon('folder'), p.name)))] : null,
            app.closed.length ? [h('div.h-card-h', {}, icon('undo'), h('h2', {}, 'Recently closed')),
              h('div.h-chips', {}, app.closed.slice(0, 6).map((p) => h('button.chip', { type: 'button', title: p, onclick: () => app.open(p) }, icon('fileText'), basename(p))))] : null)
          : null));
  }
}

// The first meaningful line of a note, for the inbox list.
export function firstLine(text) {
  const l = text.replace(/^---\n[\s\S]*?\n---\n/, '').split('\n').map((x) => x.trim()).find((x) => x && !/^```/.test(x)) || '';
  return l.replace(/^#{1,6}\s+/, '').replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, '').slice(0, 120);
}
