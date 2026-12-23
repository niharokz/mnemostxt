// Folder compare without the screen: list two folders, pair their files by
// relative path and decide each pair's state (ui/folderCompare.js draws it).
//   same    the same bytes (or the same size and modification time)
//   diff    different bytes
//   check   same size, other time: the bytes decide (sameBytes)
//   left / right   only on that side
// A folder is "same" when everything under it is, else "diff" (or left/right
// when it exists on one side only).
import { join } from './paths.js';

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

// Every file and folder under root: Map rel -> { dir, size, mtime }.
// skip(name, path, dir) leaves an item (and what is under it) out.
export async function walk(backend, root, { skip = () => false, max = 20000 } = {}) {
  const out = new Map();
  const todo = [''];
  while (todo.length) {
    const rel = todo.shift();
    let items;
    try { items = await backend.list(rel ? join(root, rel) : root); } catch { continue; }
    for (const it of items) {
      const r = rel ? `${rel}/${it.name}` : it.name;
      if (skip(it.name, join(root, r), it.dir)) continue;
      out.set(r, { dir: !!it.dir, size: it.size || 0, mtime: it.mtime || 0 });
      if (out.size >= max) { out.truncated = true; return out; }
      if (it.dir) todo.push(r);
    }
  }
  return out;
}

// Both sides as one tree, in tree order (folders first, then names).
export function pair(left, right) {
  const rels = new Set([...left.keys(), ...right.keys()]);
  const rows = [];
  for (const rel of rels) {
    const l = left.get(rel) || null, r = right.get(rel) || null;
    const dir = (l || r).dir;
    // a file on one side and a folder on the other: two rows
    if (l && r && l.dir !== r.dir) {
      rows.push(row(rel, l, null, l.dir), row(rel + '\u0000', null, r, r.dir));
      continue;
    }
    rows.push(row(rel, l, r, dir));
  }
  rows.sort(treeOrder);
  settleFolders(rows);
  return rows;
}

function row(rel, l, r, dir) {
  const clean = rel.replace(/\u0000$/, '');
  const parts = clean.split('/');
  let status;
  if (!r) status = 'left';
  else if (!l) status = 'right';
  else if (dir) status = 'same'; // settled from its contents
  else if (l.size !== r.size) status = 'diff';
  else if (l.mtime === r.mtime) status = 'same';
  else status = 'check';
  return { rel: clean, key: rel, name: parts.at(-1), depth: parts.length - 1, parent: parts.slice(0, -1).join('/'), dir, l, r, status };
}

function treeOrder(a, b) {
  const pa = a.rel.split('/'), pb = b.rel.split('/');
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    if (pa[i] === pb[i]) continue;
    // at the first difference: a folder (has more parts, or is a dir row) before a file
    const aDir = i < pa.length - 1 || a.dir, bDir = i < pb.length - 1 || b.dir;
    if (aDir !== bDir) return aDir ? -1 : 1;
    return collator.compare(pa[i], pb[i]) || (pa[i] < pb[i] ? -1 : 1);
  }
  return pa.length - pb.length || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}

// A folder on both sides is "diff" when anything under it is not "same".
export function settleFolders(rows) {
  const byRel = new Map(rows.filter((r) => r.dir && r.l && r.r).map((r) => [r.rel, r]));
  for (const r of byRel.values()) r.status = 'same';
  for (const r of rows) {
    if (r.status === 'same') continue;
    let p = r.parent;
    while (p) {
      const f = byRel.get(p);
      if (f) f.status = r.status === 'check' && f.status === 'same' ? 'check' : 'diff';
      p = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
    }
  }
  return rows;
}

export const sameBytes = (a, b) => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

// Counts for the status line.
export function counts(rows) {
  const c = { same: 0, diff: 0, left: 0, right: 0, check: 0 };
  for (const r of rows) if (!r.dir) c[r.status]++;
  return c;
}

// Rows a filter shows: all, differences (anything not the same), or the same ones.
// Folders stay when something under them is shown.
export function visible(rows, filter) {
  if (filter === 'all') return rows;
  const want = (r) => (filter === 'same' ? r.status === 'same' : r.status !== 'same');
  const keep = new Set();
  for (const r of rows) {
    if (r.dir || !want(r)) continue;
    keep.add(r.key);
    let p = r.parent;
    while (p) { keep.add(p); p = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''; }
  }
  return rows.filter((r) => keep.has(r.key) || (r.dir && !r.r !== !r.l && want(r)));
}
