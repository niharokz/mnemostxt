// Where the app keeps its own working files, all inside the app folder of the
// notes folder (default logs/mnemostxt), so nothing lives elsewhere and
// Syncthing carries it along:
//
//   settings.json                  shared settings (core/settings.js)
//   trash/                         notes moved to trash
//   scratch/                       0.1.0's new tabs; moved to the inbox (0.1.1)
//   state/<device>/session.json    this device's open tabs and layout (hot exit)
//   state/<device>/backups/<id>.txt
//                                  unsaved edits of open files, restored on start
//   history/<note>-<hash>/<date-time>_<device>.txt
//                                  earlier versions of a note, kept as it is saved
//                                  (File → History; settings historyKept, historyMinutes)
//
// New tabs live in the notes folder itself: <inbox>/<device>_NN.md (core/inbox.js).
//
// The web app keeps session and backups in the browser (localStorage) instead:
// they belong to that browser, not to the server.
import { join, isInside, relative, basename } from './paths.js';
import { appDirOf } from './settings.js';
import { inboxStem, nextNumber } from './inbox.js';

const ID_RE = /^[a-z0-9]{1,64}$/;
const HISTORY_RE = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)_(.+)\.txt$/;
const HISTORY_MAX = 1024 * 1024; // larger files are not copied (the app folder syncs to every device)

// FNV-1a, as 8 hex digits: a short, stable name for a path.
export function hash32(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// "projects/My plan.md" -> "My-plan.md-1a2b3c4d" (the history folder of a note).
export function historyKey(rel) {
  const name = basename(rel).normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'note';
  return `${name}-${hash32(rel)}`;
}

// "Nihar's ThinkPad" -> "Nihars-ThinkPad"; used in file names.
export function deviceSlug(name) {
  const s = String(name || '').normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/_/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return s.slice(0, 40) || 'device';
}

// 2026-11-07 14:03:09 -> "20261107-140309" (local time)
export function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export class Store {
  constructor(backend, settings) {
    this.backend = backend;
    this.settings = settings;
    // the web app (and the in-memory demo) use the backend's own session storage
    this.files = backend.kind !== 'web' && !backend.demo && typeof backend.remove === 'function';
    this.lastVersion = new Map(); // path -> when its last history copy was made
  }

  get device() { return deviceSlug(this.backend.deviceName || this.backend.platform); }
  get appDir() { return this.backend.notesRoot == null ? null : join(this.backend.notesRoot, appDirOf(this.backend)); }
  get stateDir() { return this.appDir && join(this.appDir, 'state', this.device); }
  get scratchDir() { return this.appDir && join(this.appDir, this.settings.get('scratchFolder')); }
  get usable() { return this.files && this.appDir != null; }

  isScratch(path) { return !!path && this.scratchDir != null && isInside(path, this.scratchDir); }
  get inboxDir() { return this.backend.notesRoot == null ? null : join(this.backend.notesRoot, this.settings.get('inbox')); }

  // Names in the inbox (empty when it does not exist yet).
  async inboxNames() {
    const dir = this.inboxDir;
    if (dir == null || !(await this.backend.stat(dir).catch(() => null))) return [];
    return (await this.backend.list(dir).catch(() => [])).map((i) => i.name);
  }

  // The next free "<device>_NN" with the inbox's files and `also` (open tabs) taken.
  async newInboxStem(also = []) {
    return inboxStem(this.device, nextNumber([...(await this.inboxNames()), ...also], this.device));
  }

  // ── session ──────────────────────────────────────────────
  async loadSession() {
    if (!this.usable) return this.backend.loadSession();
    const p = join(this.stateDir, 'session.json');
    try {
      if (await this.backend.stat(p)) {
        const { bytes } = await this.backend.read(p);
        return JSON.parse(new TextDecoder().decode(bytes));
      }
    } catch (e) { console.warn('session unreadable', e); }
    // first start of 0.0.2: take over the session kept by 0.0.1 in the app's data folder
    const old = await this.backend.loadSession?.().catch(() => null);
    if (old) this.legacy = true;
    return old;
  }

  async saveSession(obj) {
    if (!this.usable) return this.backend.saveSession(obj);
    await this.backend.mkdirAll(this.stateDir);
    await this.backend.write(join(this.stateDir, 'session.json'), new TextEncoder().encode(JSON.stringify(obj)), null);
  }

  // ── backups of unsaved edits ─────────────────────────────
  backupPath(id) {
    if (!ID_RE.test(id)) throw new Error('bad backup id');
    return join(this.stateDir, 'backups', id + '.txt');
  }

  async backupWrite(id, text) {
    if (!this.usable) return this.backend.backupWrite(id, text);
    await this.backend.mkdirAll(join(this.stateDir, 'backups'));
    await this.backend.write(this.backupPath(id), new TextEncoder().encode(text), null);
  }

  async backupRead(id) {
    if (!this.usable) return this.backend.backupRead(id);
    const p = this.backupPath(id);
    if (await this.backend.stat(p).catch(() => null)) return new TextDecoder().decode((await this.backend.read(p)).bytes);
    return this.legacy ? this.backend.backupRead?.(id) ?? null : null;
  }

  async backupDelete(id) {
    if (!this.usable) return this.backend.backupDelete(id);
    const p = this.backupPath(id);
    if (await this.backend.stat(p).catch(() => null)) await this.backend.remove(p);
    if (this.legacy) await this.backend.backupDelete?.(id).catch(() => {});
  }

  async backupList() {
    if (!this.usable) return this.backend.backupList();
    const dir = join(this.stateDir, 'backups');
    const items = (await this.backend.stat(dir).catch(() => null)) ? await this.backend.list(dir).catch(() => []) : [];
    const ids = items.filter((i) => !i.dir && i.name.endsWith('.txt')).map((i) => i.name.slice(0, -4)).filter((id) => ID_RE.test(id));
    if (this.legacy) for (const id of await this.backend.backupList?.().catch(() => []) || []) if (!ids.includes(id)) ids.push(id);
    return ids;
  }

  // ── history: earlier versions of notes ───────────────────
  // Only notes inside the notes folder (not the app's own files) have one.
  historyDir(path) {
    const root = this.backend.notesRoot;
    if (root == null || !path || this.backend.readOnly || typeof this.backend.remove !== 'function') return null;
    if (!isInside(path, root) || isInside(path, this.appDir)) return null;
    return join(this.appDir, 'history', historyKey(relative(path, root)));
  }

  // Keeps a copy of what was just saved: at most one per `minutes`, the newest `kept`.
  async addVersion(path, bytes, { kept = this.settings.get('historyKept'), minutes = this.settings.get('historyMinutes'), now = Date.now() } = {}) {
    const dir = this.historyDir(path);
    if (!dir || kept < 1 || bytes.length > HISTORY_MAX) return false;
    const last = this.lastVersion.get(path);
    if (last != null && now - last < minutes * 60000) return false;
    this.lastVersion.set(path, now);
    await this.backend.mkdirAll(dir);
    await this.backend.write(join(dir, `${stamp(new Date(now))}_${this.device}.txt`), bytes, null);
    const old = (await this.versions(path)).slice(kept);
    for (const v of old) await this.backend.remove(v.path).catch(() => {});
    return true;
  }

  // [{ path, time, device, size }], newest first.
  async versions(path) {
    const dir = this.historyDir(path);
    if (!dir || !(await this.backend.stat(dir).catch(() => null))) return [];
    const items = await this.backend.list(dir).catch(() => []);
    const out = [];
    for (const i of items) {
      const m = !i.dir && HISTORY_RE.exec(i.name);
      if (m) out.push({ path: join(dir, i.name), time: new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]), device: m[7], size: i.size });
    }
    return out.sort((a, b) => b.time - a.time || b.path.localeCompare(a.path));
  }

  // After the first restore, everything lives in the app folder.
  async finishMigration() {
    if (!this.legacy) return;
    for (const id of (await this.backend.backupList?.().catch(() => [])) || []) await this.backend.backupDelete?.(id).catch(() => {});
    this.legacy = false;
  }
}
