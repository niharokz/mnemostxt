// A list of every file in the notes folder, for Go to file, Quick find,
// [[link]] completion, resolving links and the home page. One call where the
// backend has it (Rust and the web server walk the folder: list_tree, /api/tree),
// else one listing per folder. The last list is kept in this browser or web
// view (localStorage), so it is there at once on the next start; it is
// refreshed in the background, kept for a few minutes, and dropped when the
// sidebar reports a change.
import { join, relative, basename } from './paths.js';
import { appDirOf } from './settings.js';

const MAX_FILES = 30000;
const MAX_DIRS = 6000;
const TTL = 5 * 60 * 1000;

const store = () => { try { return globalThis.localStorage || null; } catch { return null; } };

// The list of all files in the notes folder, kept for the next start.
export class FileIndex {
  constructor(backend, settings) {
    this.backend = backend;
    this.settings = settings;
    this.list = null;
    this.at = 0;
    this.pending = null;
    this.loaded = false;
  }

  get key() { return `mnemostxt:index:${this.backend.deviceName || ''}:${this.backend.notesRoot}`; }

  // The list from the last run, without waiting (or null).
  cached() {
    if (this.list) return this.list;
    if (this.loaded) return null;
    this.loaded = true;
    try {
      const raw = store()?.getItem(this.key);
      const v = raw && JSON.parse(raw);
      if (v?.root === this.backend.notesRoot && Array.isArray(v.files)) this.list = v.files.map(([rel, size, mtime]) => this.entry(rel, size, mtime));
    } catch { /* a broken cache is rebuilt */ }
    this.at = 0; // stale: refresh on the next files()
    return this.list;
  }

  invalidate() { this.at = 0; }

  // → [{ path, rel, name, size, mtime }], rel inside the notes folder. With
  // fresh = false a cached list comes back at once and a new one is made meanwhile.
  files({ fresh = true } = {}) {
    if (this.list && Date.now() - this.at < TTL) return Promise.resolve(this.list);
    this.pending ||= this.build().then((l) => { this.list = l; this.at = Date.now(); this.save(l); return l; }).finally(() => { this.pending = null; });
    if (!fresh && this.cached()) return Promise.resolve(this.list);
    return this.pending;
  }

  // The most recently changed notes.
  async recent(n = 10, { fresh = false } = {}) {
    const files = await this.files({ fresh });
    return [...files].filter((f) => !/\.sync-conflict-/.test(f.name)).sort((a, b) => (b.mtime || 0) - (a.mtime || 0)).slice(0, n);
  }

  entry(rel, size = 0, mtime = 0) {
    return { path: join(this.backend.notesRoot, rel), rel, name: basename(rel), size, mtime };
  }

  save(list) {
    try { store()?.setItem(this.key, JSON.stringify({ root: this.backend.notesRoot, files: list.map((f) => [f.rel, f.size || 0, f.mtime || 0]) })); } catch { /* full: no cache */ }
  }

  async build() {
    const root = this.backend.notesRoot;
    if (root == null) return [];
    const hiddenList = this.settings.get('hidden');
    if (this.backend.tree) {
      try {
        const files = await this.backend.tree(root, hiddenList, MAX_FILES);
        return files.map((f) => this.entry(f.rel, f.size, f.mtime)).sort((a, b) => a.rel.localeCompare(b.rel));
      } catch { /* older server: list folder by folder */ }
    }
    const hidden = new Set(hiddenList);
    const skip = join(root, appDirOf(this.backend));
    const out = [];
    const queue = [root];
    let dirs = 0;
    const worker = async () => {
      while (queue.length && out.length < MAX_FILES && dirs < MAX_DIRS) {
        const dir = queue.shift();
        dirs++;
        let items;
        try { items = await this.backend.list(dir); } catch { continue; }
        for (const it of items) {
          if (hidden.has(it.name)) continue;
          const path = join(dir, it.name);
          if (it.dir) { if (path !== skip) queue.push(path); } else out.push({ path, rel: relative(path, root), name: it.name, size: it.size || 0, mtime: it.mtime || 0 });
        }
      }
    };
    // a few listings at a time; a worker that finds the queue empty waits for the others
    const run = async () => { await Promise.all(Array.from({ length: 6 }, worker)); if (queue.length && out.length < MAX_FILES && dirs < MAX_DIRS) await run(); };
    await run();
    return out.sort((a, b) => a.rel.localeCompare(b.rel));
  }
}
