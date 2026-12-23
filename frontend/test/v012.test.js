// 0.1.2: titles for inbox notes, clipped links, check notes, the formatting bar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState, EditorSelection } from '@codemirror/state';
import { titleOf, linkNote, splitShared } from '../src/core/inbox.js';
import { isConflict, scanFiles, brokenLinks, wantsLinkCheck } from '../src/core/health.js';
import { wrap, linePrefix, taskMarks } from '../src/editor/format.js';

// enough of an EditorView for the format commands
const view = (doc, sel) => {
  const v = { state: EditorState.create({ doc, selection: sel, extensions: EditorState.allowMultipleSelections.of(true) }), focus() {} };
  v.dispatch = (...specs) => { v.state = v.state.update(...specs).state; };
  return v;
};

test('titleOf: front matter title, first heading, else first line', () => {
  assert.equal(titleOf('---\ntitle: Trip plan\n---\n\nbody'), 'Trip plan');
  assert.equal(titleOf('\n\n## Grocery **list**\n- milk'), 'Grocery list');
  assert.equal(titleOf('- [ ] buy milk now\n'), 'buy milk now');
  assert.equal(titleOf(''), '');
  assert.ok(titleOf('word '.repeat(40)).length <= 60);
});

test('linkNote: named after the page title, link, quote, date', () => {
  const n = linkNote({ title: 'Rust 2027: what is new?', url: 'https://blog.rust-lang.org/x', selected: 'a quote\nline two', date: new Date(2026, 11, 24) });
  assert.ok(!/[:?/\\]/.test(n.name) && n.name.endsWith('.md'));
  assert.equal(n.text, '# Rust 2027: what is new?\n\n<https://blog.rust-lang.org/x>\n\n> a quote\n> line two\n\n*Clipped 2026-12-24*\n');
  const bare = linkNote({ url: 'https://www.example.com/a', date: new Date(2026, 0, 2) });
  assert.equal(bare.name, 'example.com.md');
  assert.equal(bare.text, '# example.com\n\n<https://www.example.com/a>\n\n*Clipped 2026-01-02*\n');
  assert.equal(linkNote({ title: 'https://x.y/z', url: 'https://x.y/z' }).name, 'x.y.md');
});

test('splitShared: the link and the text selected on the page', () => {
  assert.deepEqual(splitShared('"Nice words" https://a.b/c.'), { url: 'https://a.b/c', selected: '"Nice words"' });
  assert.deepEqual(splitShared('https://a.b/c'), { url: 'https://a.b/c', selected: '' });
  assert.equal(splitShared('no link here'), null);
});

test('check notes: conflicts, empty, large, broken links', () => {
  const f = (rel, size = 10) => ({ rel, name: rel.split('/').pop(), path: '/n/' + rel, size });
  const files = [f('a.md'), f('b.sync-conflict-20261201-101010-ABCDEFG.md'), f('e.md', 0), f('big.log', 6 * 1048576), f('dir/c.md')];
  assert.deepEqual(scanFiles(files).map((x) => [x.kind, x.file.rel]), [['conflict', 'b.sync-conflict-20261201-101010-ABCDEFG.md'], ['empty', 'e.md'], ['large', 'big.log']]);
  assert.ok(isConflict('x.sync-conflict-20261201-101010-ABCDEFG.md') && !isConflict('x.md'));
  const text = 'see [[a]] and [[c]] and [[missing]]\n`[[code]]`\n```\n[[fenced]]\n```\n[[Missing]] [[https://x.y]]';
  assert.deepEqual(brokenLinks(text, files, 'a.md'), [{ target: 'missing', line: 1 }]);
  assert.ok(wantsLinkCheck(f('a.md')) && !wantsLinkCheck(f('e.md', 0)) && !wantsLinkCheck(f('a.txt')));
});

test('format: bold toggles, word at the cursor', () => {
  const v = view('hello world', EditorSelection.single(2));
  wrap(v, '**');
  assert.equal(v.state.doc.toString(), '**hello** world');
  wrap(v, '**');
  assert.equal(v.state.doc.toString(), 'hello world');
  const e = view('a  b', EditorSelection.single(2));
  wrap(e, '`');
  assert.equal(e.state.doc.toString(), 'a `` b');
  assert.equal(e.state.selection.main.head, 3); // between the marks
});

test('format: list, task, quote toggle; heading cycles', () => {
  const v = view('one\ntwo', EditorSelection.single(0, 7));
  linePrefix(v, 'list');
  assert.equal(v.state.doc.toString(), '- one\n- two');
  linePrefix(v, 'task');
  assert.equal(v.state.doc.toString(), '- [ ] one\n- [ ] two');
  linePrefix(v, 'task');
  assert.equal(v.state.doc.toString(), 'one\ntwo');
  const hd = view('  title', EditorSelection.single(3));
  const seen = [];
  for (let i = 0; i < 4; i++) { linePrefix(hd, 'heading'); seen.push(hd.state.doc.toString()); }
  assert.deepEqual(seen, ['  # title', '  ## title', '  ### title', '  title']);
  const q = view('> said', EditorSelection.single(0));
  linePrefix(q, 'quote');
  assert.equal(q.state.doc.toString(), 'said');
});

test('taskMarks: in render order, not in code or front matter', () => {
  const t = '---\ntags: [ ]\n- [ ] no\n---\n- [ ] a\n  - [x] b\n```\n- [ ] code\n```\n1. [X] c\n> - [ ] d\n-[ ] not';
  const marks = taskMarks(t);
  assert.deepEqual(marks.map((p) => t[p]), [' ', 'x', 'X', ' ']);
  assert.equal(t.slice(marks[0] - 3, marks[0] + 2), '- [ ]');
});
