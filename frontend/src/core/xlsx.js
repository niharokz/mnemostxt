// Reads an Excel .xlsx file for viewing: sheet names and each sheet's cells
// as text (shared strings, inline strings, numbers, booleans, dates). Formulas
// show their last saved result; nothing is recalculated. Old .xls files are
// another format and are not read. No library: a .xlsx is a zip of XML files,
// unzipped with the platform's DecompressionStream.

const td = new TextDecoder();

// ── zip ─────────────────────────────────────────────────────
// Map name -> () => Promise<Uint8Array>
export function unzip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip file (is it an old .xls?)');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('damaged zip directory');
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = td.decode(bytes.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    out.set(name, async () => {
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + csize);
      if (method === 0) return data;
      if (method !== 8) throw new Error(`zip method ${method} is not supported`);
      return inflate(data);
    });
  }
  return out;
}

async function inflate(data) {
  if (typeof DecompressionStream === 'undefined') throw new Error('this system cannot unzip (no DecompressionStream)');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ── xml (the few shapes a workbook uses) ────────────────────
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const unescapeXml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] ?? m));
const attr = (tag, name) => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag); return m ? unescapeXml(m[1]) : null; };
// the text of every <t> inside a fragment (rich text runs joined; phonetic <rPh> left out)
const texts = (frag) => [...frag.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)].map((m) => unescapeXml(m[1] || '')).join('');

export function sharedStrings(xml) {
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => texts(m[1] || ''));
}

// "B3" -> [row 2, col 1] (0-based)
export function cellRef(ref) {
  const m = /^([A-Z]+)(\d+)$/.exec(ref || '');
  if (!m) return null;
  let c = 0;
  for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
  return [Number(m[2]) - 1, c - 1];
}
export const colName = (c) => { let s = ''; c++; while (c > 0) { const r = (c - 1) % 26; s = String.fromCharCode(65 + r) + s; c = Math.floor((c - 1) / 26); } return s; };

// Style index -> true when its number format shows a date or time.
export function dateStyles(xml) {
  if (!xml) return [];
  const custom = new Map([...xml.matchAll(/<numFmt\s[^>]*\/>/g)].map((m) => [Number(attr(m[0], 'numFmtId')), attr(m[0], 'formatCode') || '']));
  const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml)?.[1] || '';
  return [...xfs.matchAll(/<xf\s[^>]*?(?:\/>|>)/g)].map((m) => {
    const id = Number(attr(m[0], 'numFmtId') || 0);
    if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47)) return true;
    const code = custom.get(id);
    return !!code && /[dmyhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')) && !/^[#0.,%\s]+$/.test(code);
  });
}

// An Excel date number as text: 2026-12-23, or 2026-12-23 14:05 when it has a time.
export function excelDate(n, date1904 = false) {
  const ms = Math.round((n - (date1904 ? -1462 : 0) - 25569) * 86400000);
  const d = new Date(ms), p = (x) => String(x).padStart(2, '0');
  const day = `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
  const secs = Math.round((n % 1) * 86400);
  if (n < 1) return `${p(Math.floor(secs / 3600))}:${p(Math.floor(secs / 60) % 60)}`;
  return secs ? `${day} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}` : day;
}

// One sheet's XML -> rows of text (a rectangle; empty cells are "").
export function sheetRows(xml, strings, dates = [], date1904 = false, max = 100000) {
  const rows = [];
  let width = 0;
  const data = /<sheetData[^>]*>([\s\S]*?)<\/sheetData>/.exec(xml)?.[1] || '';
  for (const rm of data.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const r = Number(attr(rm[1], 'r') || rows.length + 1) - 1;
    if (r >= max) break;
    let next = 0;
    for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = cellRef(attr(cm[1], 'r'));
      const c = ref ? ref[1] : next;
      next = c + 1;
      const type = attr(cm[1], 't') || 'n';
      const body = cm[2] || '';
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let text = '';
      if (type === 's') text = strings[Number(v)] ?? '';
      else if (type === 'inlineStr') text = texts(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] || '');
      else if (type === 'b') text = v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : '';
      else if (type === 'str' || type === 'e') text = v != null ? unescapeXml(v) : '';
      else if (v != null) {
        const n = Number(v);
        text = dates[Number(attr(cm[1], 's') || 0)] && Number.isFinite(n) ? excelDate(n, date1904) : v;
      }
      (rows[r] ||= [])[c] = text;
      if (c + 1 > width) width = c + 1;
    }
  }
  for (let i = 0; i < rows.length; i++) rows[i] = Array.from({ length: width }, (_, c) => rows[i]?.[c] ?? '');
  return rows;
}

// { sheets: [{ name, rows }] } — every sheet, read when opened.
export async function readXlsx(bytes) {
  const zip = unzip(bytes);
  const get = async (name) => (zip.has(name) ? td.decode(await zip.get(name)()) : null);
  const wb = await get('xl/workbook.xml');
  if (!wb) throw new Error('this is not an Excel workbook');
  const rels = (await get('xl/_rels/workbook.xml.rels')) || '';
  const target = new Map([...rels.matchAll(/<Relationship\s[^>]*\/?>/g)].map((m) => [attr(m[0], 'Id'), attr(m[0], 'Target')]));
  const strings = sharedStrings((await get('xl/sharedStrings.xml')) || '');
  const dates = dateStyles(await get('xl/styles.xml'));
  const date1904 = /<workbookPr\b[^>]*\bdate1904="(1|true)"/.test(wb);
  const sheets = [];
  for (const m of wb.matchAll(/<sheet\s[^>]*\/?>/g)) {
    const name = attr(m[0], 'name') || `Sheet${sheets.length + 1}`;
    let t = target.get(attr(m[0], 'r:id')) || '';
    t = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '');
    sheets.push({ name, load: async () => sheetRows((await get(t)) || '', strings, dates, date1904) });
  }
  return { sheets };
}
