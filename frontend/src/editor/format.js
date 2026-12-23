// Markdown formatting for the phone's formatting bar (and anyone who wants it):
// bold, italic, code, heading, list, checkbox, quote, link, indent. Each one
// toggles: applied twice, the text is back as it was. Plus the task lines a
// rendered note's checkboxes stand for, so ticking one in the View edits the text.
import { EditorSelection } from '@codemirror/state';
import { indentMore, indentLess } from '@codemirror/commands';

// **text** / *text* / `text` around each selection (or the word at the cursor).
export function wrap(view, mark) {
  const { state } = view;
  view.dispatch(state.changeByRange((r) => {
    let { from, to } = r;
    if (from === to) { const w = state.wordAt(from); if (w) ({ from, to } = w); }
    const before = state.sliceDoc(from - mark.length, from), after = state.sliceDoc(to, to + mark.length);
    if (before === mark && after === mark) {
      return { changes: [{ from: from - mark.length, to: from }, { from: to, to: to + mark.length }], range: EditorSelection.range(from - mark.length, to - mark.length) };
    }
    if (from === to) return { changes: { from, insert: mark + mark }, range: EditorSelection.cursor(from + mark.length) };
    return { changes: [{ from, insert: mark }, { from: to, insert: mark }], range: EditorSelection.range(from + mark.length, to + mark.length) };
  }), { userEvent: 'input.format' });
  view.focus();
}

const LIST = /^(\s*)(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+|>\s?|#{1,6}\s+)?/;

// Sets each selected line's prefix: "- ", "- [ ] ", "> ", or "## " (cycles # → ## → ### → none).
export function linePrefix(view, kind) {
  const { state } = view;
  const changes = [];
  const seen = new Set();
  for (const r of state.selection.ranges) {
    for (let pos = r.from; pos <= r.to;) {
      const line = state.doc.lineAt(pos);
      if (!seen.has(line.number)) {
        seen.add(line.number);
        const m = LIST.exec(line.text);
        const indent = m[1], old = m[0].slice(indent.length);
        let next;
        if (kind === 'heading') {
          const hm = /^(#{1,6})\s+$/.exec(old);
          next = hm ? (hm[1].length >= 3 ? '' : '#'.repeat(hm[1].length + 1) + ' ') : '# ';
        } else {
          const want = { list: '- ', task: '- [ ] ', quote: '> ' }[kind];
          const same = kind === 'list' ? /^[-*+]\s+$/.test(old) : kind === 'task' ? /^[-*+]\s+\[[ xX]\]\s+$/.test(old) : /^>\s?$/.test(old);
          next = same ? '' : want;
        }
        changes.push({ from: line.from + indent.length, to: line.from + m[0].length, insert: next });
      }
      if (line.to + 1 > r.to) break;
      pos = line.to + 1;
    }
  }
  view.dispatch({ changes, userEvent: 'input.format' });
  view.focus();
}

// [text](url) around the selection; with a URL on the clipboard it is filled in.
export async function link(view) {
  const r = view.state.selection.main;
  const text = view.state.sliceDoc(r.from, r.to);
  let url = '';
  try { const c = (await navigator.clipboard.readText()).trim(); if (/^https?:\/\/\S+$/.test(c)) url = c; } catch { /* no clipboard access */ }
  const insert = `[${text}](${url})`;
  const cursor = text ? (url ? r.from + insert.length : r.from + text.length + 3) : r.from + 1;
  view.dispatch({ changes: { from: r.from, to: r.to, insert }, selection: EditorSelection.cursor(cursor), userEvent: 'input.format' });
  view.focus();
}

export const indent = (view) => { indentMore(view); view.focus(); };
export const outdent = (view) => { indentLess(view); view.focus(); };

// Positions of the " " / "x" inside every task's [ ], in document order (code
// blocks and front matter left out) — the order marked renders checkboxes in.
export function taskMarks(text) {
  const out = [];
  let fence = null, pos = 0, inFront = text.startsWith('---\n'), first = true;
  for (const line of text.split('\n')) {
    if (inFront && !first && /^---\s*$/.test(line)) { inFront = false; pos += line.length + 1; continue; }
    first = false;
    if (!inFront) {
      const f = /^\s*(`{3,}|~{3,})/.exec(line);
      if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; }
      else if (!fence) {
        const m = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)([ xX])\]/.exec(line);
        if (m) out.push(pos + m[1].length);
      }
    }
    pos += line.length + 1;
  }
  return out;
}
