// New notes (0.1.1): a new tab is "<device>_NN" and its file
// <inbox>/<device>_NN.md, made on the first keystroke. NN is the lowest free
// number for this device (gaps are reused), two digits, more after 99.
// Templates fill {date} {time} {device} {title} in their name and text.
import { isoDate } from './wiki.js';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const pad2 = (n) => String(n).padStart(2, '0');
export const inboxStem = (device, n) => `${device}_${pad2(n)}`;

// The numbers used by this device, from file names (any case) and tab names.
export function usedNumbers(names, device) {
  const re = new RegExp(`^${esc(device)}_(\\d+)(\\.md)?$`, 'i');
  const out = new Set();
  for (const n of names) { const m = re.exec(n); if (m) out.add(Number(m[1])); }
  return out;
}

// The lowest free number (1, 2, … gaps first).
export function nextNumber(names, device) {
  const used = usedNumbers(names, device);
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

// "naos-l_01.md" → true for an inbox note named like a new tab (any device).
export const isInboxName = (name) => /^[\w-]+_\d{2,}\.md$/i.test(name);

// 0.1.0's scratch files of this device: scratch_<device>_<date-time>[-n].<ext>
export function isOwnScratch(name, device) {
  return new RegExp(`^scratch_${esc(device)}_\\d{8}-\\d{6}(-\\d+)?\\.[A-Za-z0-9]{1,10}$`).test(name);
}

// {date} 2026-12-23, {time} 14:05, {device}, {title}
export function fillTemplate(text, { date = new Date(), device = '', title = '' } = {}) {
  const p = (n) => String(n).padStart(2, '0');
  const vals = { date: isoDate(date), time: `${p(date.getHours())}:${p(date.getMinutes())}`, device, title };
  return text.replace(/\{(date|time|device|title)\}/g, (_, k) => vals[k]);
}
export const needsTitle = (...texts) => texts.some((t) => t.includes('{title}'));

// A title made safe for a file name (no slashes or Windows-reserved characters).
export const safeName = (s) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 120);

// "name.md" taken → "name 2.md", "name 3.md" …
export function freeName(name, taken) {
  const has = (n) => taken.has(n.toLowerCase());
  if (!has(name)) return name;
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 2; ; i++) { const n = `${stem} ${i}${ext}`; if (!has(n)) return n; }
}
