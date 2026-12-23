// Check notes (Notes → Check notes…) without the screen: what in the notes
// folder needs a look — Syncthing conflict copies, empty notes, [[links]] to
// notes that do not exist, and very large files.
import { wikiLinks, resolveWiki } from './wiki.js';
import { isMarkdown } from './languages.js';

export const isConflict = (name) => /\.sync-conflict-\d{8}-\d{6}-[A-Z0-9]+/.test(name);

// From the file index alone: [{ kind, file }]
export function scanFiles(files, { largeBytes = 5 * 1048576 } = {}) {
  const out = [];
  for (const f of files) {
    if (isConflict(f.name)) out.push({ kind: 'conflict', file: f });
    else if (f.size === 0) out.push({ kind: 'empty', file: f });
    else if (f.size > largeBytes) out.push({ kind: 'large', file: f });
  }
  return out;
}

// [[links]] in one note that lead nowhere: [{ target, line }]
export function brokenLinks(text, files, from = '') {
  const out = [];
  const seen = new Set();
  // code blocks and inline code are not links
  const plain = text.replace(/```[\s\S]*?```/g, (m) => m.replace(/[^\n]/g, ' ')).replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length));
  for (const l of wikiLinks(plain)) {
    if (!l.target || seen.has(l.target.toLowerCase())) continue;
    if (/^[a-z]+:\/\//i.test(l.target)) continue;
    if (resolveWiki(l.target, files, from)) continue;
    seen.add(l.target.toLowerCase());
    out.push({ target: l.target, line: plain.slice(0, l.from).split('\n').length });
  }
  return out;
}

export const wantsLinkCheck = (f) => isMarkdown(f.rel) && f.size > 0 && f.size <= 1048576 && !isConflict(f.name);
