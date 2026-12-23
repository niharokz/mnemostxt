// New tabs as inbox notes, templates, folder compare and the .xlsx reader (0.1.1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inboxStem, nextNumber, usedNumbers, isOwnScratch, fillTemplate, needsTitle, safeName, freeName } from '../src/core/inbox.js';
import { sanitize, DEFAULTS, PER_PLATFORM } from '../src/core/settings.js';
import { pair, visible, counts, settleFolders, walk, sameBytes } from '../src/core/foldercmp.js';
import { unzip, sharedStrings, sheetRows, cellRef, colName, excelDate, dateStyles, readXlsx, unescapeXml } from '../src/core/xlsx.js';

test('inbox: lowest free number per device, gaps reused, two digits', () => {
  assert.equal(inboxStem('topoko', 1), 'topoko_01');
  assert.equal(inboxStem('naos-l', 123), 'naos-l_123');
  const names = ['topoko_01.md', 'topoko_02.md', 'topoko_04.md', 'naos-l_03.md', 'TOPOKO_05.md', 'topoko_06.txt', 'note.md'];
  assert.deepEqual([...usedNumbers(names, 'topoko')].sort(), [1, 2, 4, 5]);
  assert.equal(nextNumber(names, 'topoko'), 3); // the gap
  assert.equal(nextNumber(names, 'naos-l'), 1);
  assert.equal(nextNumber([...names, 'topoko_03'], 'topoko'), 6); // an open tab's name counts too
  const many = Array.from({ length: 99 }, (_, i) => `nimory_${String(i + 1).padStart(2, '0')}.md`);
  assert.equal(inboxStem('nimory', nextNumber(many, 'nimory')), 'nimory_100');
  // a device name with regex characters is taken literally
  assert.equal(nextNumber(['a.b_01.md', 'axb_02.md'], 'a.b'), 2);
});

test('inbox: own 0.1.0 scratch files only', () => {
  assert.ok(isOwnScratch('scratch_topoko_20261107-090503.txt', 'topoko'));
  assert.ok(isOwnScratch('scratch_topoko_20261107-090503-2.md', 'topoko'));
  assert.ok(!isOwnScratch('scratch_naos-l_20261107-090503.txt', 'topoko'));
  assert.ok(!isOwnScratch('scratch_topoko_x.txt', 'topoko'));
});

test('templates: placeholders in name and text, safe names, free names', () => {
  const date = new Date(2026, 11, 23, 9, 5);
  assert.equal(fillTemplate('# {title}\n{date} {time} on {device} {other}', { date, device: 'naos-l', title: 'Plan' }), '# Plan\n2026-12-23 09:05 on naos-l {other}');
  assert.equal(fillTemplate('{date} meeting.md', { date }), '2026-12-23 meeting.md');
  assert.ok(needsTitle('x', 'a {title}') && !needsTitle('x', 'y'));
  assert.equal(safeName(' a/b:c*?.md '), 'a-b-c-.md');
  assert.equal(safeName('..hidden'), 'hidden');
  const taken = new Set(['meeting.md', 'meeting 2.md']);
  assert.equal(freeName('meeting.md', taken), 'meeting 3.md');
  assert.equal(freeName('Other.md', taken), 'Other.md');
});

test('settings 0.1.1: inbox from androidInbox, logo, vim, per device', () => {
  assert.equal(sanitize({ androidInbox: 'phone/in' }).inbox, 'phone/in');
  assert.equal(sanitize({ androidInbox: 'phone/in', inbox: 'in' }).inbox, 'in');
  assert.equal(sanitize({ inbox: '../x' }).inbox, DEFAULTS.inbox);
  assert.equal(DEFAULTS.logo, 'light');
  assert.equal(sanitize({ logo: 'pink' }).logo, 'light');
  assert.equal(sanitize({ logo: 'dark' }).logo, 'dark');
  for (const k of ['logo', 'vim', 'captureKey']) assert.ok(PER_PLATFORM.has(k), k);
  assert.ok(!('androidIcon' in DEFAULTS));
  assert.equal(sanitize({ plainAboveMB: 500 }).plainAboveMB, 50);
});

// ── folder compare ──────────────────────────────────────────
const tree = (o) => new Map(Object.entries(o).map(([k, v]) => [k, v === 'dir' ? { dir: true, size: 0, mtime: 0 } : { dir: false, size: v[0], mtime: v[1] }]));

test('folder compare: pairs, states, folders settle from their contents', () => {
  const left = tree({ a: 'dir', 'a/same.md': [5, 1], 'a/diff.md': [5, 1], 'a/check.md': [5, 1], 'only-l.md': [1, 1], b: 'dir', 'b/x.md': [2, 2], z: 'dir' });
  const right = tree({ a: 'dir', 'a/same.md': [5, 1], 'a/diff.md': [6, 1], 'a/check.md': [5, 9], 'only-r.md': [1, 1], b: 'dir', 'b/x.md': [2, 2], z: [3, 3] });
  const rows = pair(left, right);
  const st = Object.fromEntries(rows.map((r) => [r.key, r.status]));
  assert.equal(st['a/same.md'], 'same');
  assert.equal(st['a/diff.md'], 'diff');
  assert.equal(st['a/check.md'], 'check');
  assert.equal(st['only-l.md'], 'left');
  assert.equal(st['only-r.md'], 'right');
  assert.equal(st.a, 'diff');
  assert.equal(st.b, 'same');
  // a folder on one side, a file on the other: two rows
  assert.equal(rows.filter((r) => r.rel === 'z').length, 2);
  // tree order: folders first, then files
  assert.deepEqual(rows.slice(0, 4).map((r) => r.rel), ['a', 'a/check.md', 'a/diff.md', 'a/same.md']);
  assert.deepEqual(counts(rows), { same: 2, diff: 1, left: 1, right: 2, check: 1 });
  // the check resolved as the same: the folder follows
  rows.find((r) => r.rel === 'a/check.md').status = 'same';
  rows.find((r) => r.rel === 'a/diff.md').status = 'same';
  settleFolders(rows);
  assert.equal(rows.find((r) => r.rel === 'a').status, 'same');
});

test('folder compare: filters keep the folders above what they show', () => {
  const rows = pair(tree({ a: 'dir', 'a/b': 'dir', 'a/b/x.md': [1, 1], 'a/y.md': [1, 1] }), tree({ a: 'dir', 'a/b': 'dir', 'a/b/x.md': [2, 1], 'a/y.md': [1, 1] }));
  assert.deepEqual(visible(rows, 'diffs').map((r) => r.rel), ['a', 'a/b', 'a/b/x.md']);
  assert.deepEqual(visible(rows, 'same').map((r) => r.rel), ['a', 'a/y.md']);
  assert.equal(visible(rows, 'all').length, 4);
});

test('folder compare: walking skips what it is told to', async () => {
  const fs = { '/r': [{ name: 'a', dir: true }, { name: '.git', dir: true }, { name: 'n.md', size: 3, mtime: 7 }], '/r/a': [{ name: 'x.md', size: 1, mtime: 2 }], '/r/.git': [{ name: 'HEAD', size: 1 }] };
  const be = { list: async (p) => fs[p] || [] };
  const m = await walk(be, '/r', { skip: (name) => name.startsWith('.') });
  assert.deepEqual([...m.keys()].sort(), ['a', 'a/x.md', 'n.md']);
  assert.deepEqual(m.get('n.md'), { dir: false, size: 3, mtime: 7 });
  assert.ok(sameBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2])) && !sameBytes(new Uint8Array([1]), new Uint8Array([2])));
});

// ── .xlsx ───────────────────────────────────────────────────
// a tiny zip writer (deflate) for the test workbook
async function zip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let off = 0;
  const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  for (const [name, text] of Object.entries(files)) {
    const raw = enc.encode(text);
    const def = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const n = enc.encode(name);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(8, 8, true); lh.setUint32(14, crc(raw), true); lh.setUint32(18, def.length, true); lh.setUint32(22, raw.length, true); lh.setUint16(26, n.length, true);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(10, 8, true); ch.setUint32(16, crc(raw), true); ch.setUint32(20, def.length, true); ch.setUint32(24, raw.length, true); ch.setUint16(28, n.length, true); ch.setUint32(42, off, true);
    parts.push(new Uint8Array(lh.buffer), n, def);
    central.push(new Uint8Array(ch.buffer), n);
    off += 30 + n.length + def.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, Object.keys(files).length, true); end.setUint16(10, Object.keys(files).length, true); end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let i = 0;
  for (const p of all) { out.set(p, i); i += p.length; }
  return out;
}

test('xlsx: cells, shared and inline strings, booleans, dates, sheets', async () => {
  assert.deepEqual(cellRef('B3'), [2, 1]);
  assert.deepEqual(cellRef('AA10'), [9, 26]);
  assert.equal(colName(0), 'A');
  assert.equal(colName(27), 'AB');
  assert.equal(excelDate(46014), '2025-12-23');
  assert.equal(excelDate(46014.5), '2025-12-23 12:00');
  assert.equal(excelDate(0.25), '06:00');
  assert.equal(unescapeXml('a &amp; b &lt;c&gt; &#65;&#x42;'), 'a & b <c> AB');
  assert.deepEqual(sharedStrings('<sst><si><t>Name</t></si><si><r><t>Ri</t></r><r><t xml:space="preserve">ch </t></r></si><si/></sst>'), ['Name', 'Rich ', '']);
  const styles = '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="0.00%"/></numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>';
  assert.deepEqual(dateStyles(styles), [false, true, true, false]);
  const sheet = '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>x &amp; y</t></is></c></row>'
    + '<row r="3"><c r="A3" s="1"><v>46014</v></c><c r="B3" t="b"><v>1</v></c><c r="C3" s="3"><v>0.5</v></c><c r="D3" t="str"><f>A1</f><v>calc</v></c></row></sheetData></worksheet>';
  assert.deepEqual(sheetRows(sheet, ['Name'], dateStyles(styles)), [['Name', '', 'x & y', ''], ['', '', '', ''], ['2025-12-23', 'TRUE', '0.5', 'calc']]);
  const book = await zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="One &amp; only" sheetId="1" r:id="rId1"/><sheet name="Two" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>Name</t></si></sst>',
    'xl/styles.xml': styles,
    'xl/worksheets/sheet1.xml': sheet,
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row r="1"><c r="B1"><v>42</v></c></row></sheetData></worksheet>',
  });
  assert.ok(unzip(book).has('xl/workbook.xml'));
  const wb = await readXlsx(book);
  assert.deepEqual(wb.sheets.map((s) => s.name), ['One & only', 'Two']);
  assert.deepEqual((await wb.sheets[0].load())[2], ['2025-12-23', 'TRUE', '0.5', 'calc']);
  assert.deepEqual(await wb.sheets[1].load(), [['', '42']]);
  await assert.rejects(() => readXlsx(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), /not a zip/);
});
