// Notes → Check notes…: a list of what needs a look, each with its fix.
//   conflict copies — Compare with the note (keep mine / use theirs), or delete
//   empty notes      — Delete (Undo in the message), or open
//   broken [[links]] — Create the note it names, or open the note at that line
//   very large files — Open (plain, fast) or show in the sidebar
// The logic is core/health.js.
import { scanFiles, brokenLinks, wantsLinkCheck } from '../core/health.js';
import { decode } from '../core/encoding.js';
import { sheet } from './dialogs.js';
import { h, icon } from './dom.js';
import { dirname, join } from '../core/paths.js';

const size = (n) => (n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

// Check notes: conflict copies, empty notes, broken links, very large files.
export async function healthCheck(app) {
  const be = app.backend;
  const body = h('div.health', {}, h('p.muted', {}, 'Reading the notes folder…'));
  const done = sheet({ title: 'Check notes', body, wide: true, cls: 'health-sheet' });
  const dialog = body.closest('dialog');
  const close = () => dialog?.done();
  const files = await app.index.files().catch(() => []);
  const found = scanFiles(files, { largeBytes: app.settings.get('plainAboveMB') * 1048576 });
  const links = [];
  const todo = files.filter(wantsLinkCheck).slice(0, 5000);
  let i = 0, read = 0;
  const progress = h('p.muted', {}, '');
  const draw = (busy) => {
    const groups = [
      ['conflict', 'Sync conflict copies', 'Syncthing kept two versions of these notes.'],
      ['empty', 'Empty notes', 'Files with nothing in them.'],
      ['link', 'Links to missing notes', '[[links]] that lead to no note.'],
      ['large', 'Very large files', `Over ${app.settings.get('plainAboveMB')} MB: they open without highlighting.`],
    ];
    const items = { conflict: [], empty: [], large: [], link: links };
    for (const f of found) items[f.kind].push(f);
    const total = Object.values(items).reduce((n, l) => n + l.length, 0);
    body.replaceChildren(
      busy ? progress : h('p', { class: total ? '' : 'ok' }, total ? `${total} thing${total > 1 ? 's' : ''} to look at.` : 'All good: nothing to fix.'),
      ...groups.filter(([k]) => items[k].length).map(([k, title, note]) => h('section.h-card', {},
        h('div.h-card-h', {}, h('h2', {}, title), h('span.badge.on', {}, items[k].length), h('span.grow'), h('span.muted', {}, note)),
        h('div.h-list', {}, items[k].slice(0, 200).map((it) => rowFor(k, it))))));
  };
  const btn = (label, run, danger = false) => h('button.ghost', { type: 'button', class: danger ? 'danger' : '', onclick: (e) => { e.stopPropagation(); run(); } }, label);
  const rowFor = (k, it) => {
    if (k === 'link') {
      return h('div.h-row', {}, icon('link', 'i'), h('span.h-name', {}, `[[${it.target}]]`), h('span.h-meta.muted', {}, `${it.file.rel}:${it.line}`),
        btn('Create note', async () => { close(); const d = await app.open(it.file.path); if (d) await app.openWiki(it.target); }),
        btn('Open', () => { close(); app.open(it.file.path, { line: it.line }); }));
    }
    const f = it.file;
    const r = h('div.h-row', {}, icon(k === 'conflict' ? 'warn' : 'fileText', 'i'), h('span.h-name', {}, f.name), h('span.h-meta.muted', {}, `${dirname(f.rel) || be.notesName}${k === 'large' ? ' · ' + size(f.size) : ''}`));
    if (k === 'conflict') {
      const orig = join(dirname(f.path), f.name.replace(/\.sync-conflict-\d{8}-\d{6}-[A-Z0-9]+/, ''));
      r.append(btn('Compare', async () => { close(); const d = await app.open(orig); if (d) app.compareConflict(d, f.path); }), btn('Delete copy', async () => { await app.trashPath(f.path); r.remove(); }, true));
    } else if (k === 'empty') {
      r.append(btn('Open', () => { close(); app.open(f.path); }), btn('Delete', async () => { await app.trashPath(f.path); r.remove(); }, true));
    } else {
      r.append(btn('Open', () => { close(); app.open(f.path); }), btn('Show', () => { close(); app.emit('reveal', f.path); }));
    }
    return r;
  };
  draw(true);
  // links: read the markdown notes, a few at a time
  const worker = async () => {
    while (i < todo.length && dialog?.open) {
      const f = todo[i++];
      try {
        const text = decode((await be.read(f.path)).bytes).text;
        for (const b of brokenLinks(text, files, f.path)) links.push({ ...b, file: f });
      } catch { /* gone meanwhile */ }
      read++;
      if (read % 50 === 0) { progress.textContent = `Checking links… ${read} of ${todo.length} notes`; draw(true); }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  if (dialog?.open) draw(false);
  return done;
}
