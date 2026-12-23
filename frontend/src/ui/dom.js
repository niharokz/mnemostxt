// Tiny DOM helpers: h() builds elements, icon() returns an nss line icon.

export function h(tag, attrs = {}, ...children) {
  // "tag.class1.class2#id" (WebKit refuses anything else in createElement)
  const [head, id] = tag.split('#');
  const [name, ...classes] = head.split('.');
  const el = document.createElement(name || 'div');
  if (id) el.id = id;
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = [el.className, v].filter(Boolean).join(' ');
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const P = {
  menu: 'M4 6h16M4 12h16M4 18h16',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  folderOpen: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H7l-4 9V7zM7 10h15l-3 9H3',
  file: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5',
  fileText: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01',
  plus: 'M12 5v14M5 12h14',
  x: 'M6 6l12 12M18 6L6 18',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  files: 'M15 3H8a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V7zM15 3v4h4M3 8v12a1 1 0 0 0 1 1h10',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  chevronDown: 'M6 9l6 6 6-6',
  chevronRight: 'M9 6l6 6-6 6',
  chevronUp: 'M6 15l6-6 6 6',
  more: 'M12 5h.01M12 12h.01M12 19h.01',
  save: 'M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM7 3v5h8M7 21v-7h10v7',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  edit: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  collapse: 'M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7',
  expand: 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7',
  sidebar: 'M4 4h16v16H4zM9 4v16',
  warn: 'M12 3l10 18H2zM12 10v5M12 18h.01',
  trash: 'M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3',
  keyboard: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10',
  logout: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11',
  pin: 'M12 17v5M8 3h8l-1 6 3 4H6l3-4z',
  home: 'M3 11l9-7 9 7M5 9.5V20h5v-6h4v6h5V9.5',
  inbox: 'M3 13h5l2 3h4l2-3h5M5 5h14l2 8v6H3v-6z',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  move: 'M5 12h14M13 6l6 6-6 6',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  bold: 'M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z',
  italic: 'M10 5h8M6 19h8M14 5l-4 14',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  check: 'M4 4h16v16H4zM8 12l3 3 5-6',
  heading: 'M6 4v16M18 4v16M6 12h12',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  indent: 'M3 6h18M11 12h10M11 18h10M3 10l4 3-4 3',
  outdent: 'M3 6h18M11 12h10M11 18h10M7 10l-4 3 4 3',
  quote: 'M6 10h4v6H4v-4a6 6 0 0 1 2-4M16 10h4v6h-6v-4a6 6 0 0 1 2-4',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5',
  heart: 'M12 20s-7-4.4-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.6-9 9-9 9z',
};

export function icon(name, cls = 'i') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', P[name] || P.file);
  svg.append(p);
  return svg;
}

// The mnemostxt mark (brackets, two lines and the dot), for the menu bar and dialogs.
// The logo, light (default) or dark: Preferences → This device → Logo. It is
// not tied to the theme. A light or dark tile with the mark, like the app icon.
const LOGO = {
  light: { bg: '#fafbfb', ring: '#2d5e5a', left: '#1a6a6b', right: '#188a7c', bars: '#5864d4', dot: '#f2742e' },
  dark: { bg: '#0a0d11', ring: '#2d5e5a', left: '#1a6a6b', right: '#9de8d9', bars: '#a0acf8', dot: '#f2742e' },
};
let logoMode = 'light';
export function logoSvg(mode = logoMode, size = 64) {
  const c = LOGO[mode] || LOGO.light;
  // the mark sits in a rounded tile; the border keeps a light tile visible on light panels
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true"><rect x="0.75" y="0.75" width="62.5" height="62.5" rx="14" fill="${c.bg}" stroke="${mode === 'light' ? '#d5dbe0' : '#1c242b'}" stroke-width="1.5"/><g transform="translate(9.6 9.6) scale(0.7)"><path d="M13.47 4.8H24.45L19.77 12.63H13.65V51.33H19.77L24.45 59.25H13.47L6 51.51V12.54Z" fill="${c.left}"/><path d="M39.57 4.8H50.37L58.11 12.54V51.51L50.37 59.25H39.57L44.25 51.33H50.37V12.63H44.25Z" fill="${c.right}"/><rect x="18.42" y="24.33" width="18.63" height="5.58" rx="2.79" fill="${c.bars}"/><rect x="18.42" y="35.49" width="15.75" height="5.58" rx="2.79" fill="${c.bars}"/><circle cx="42.81" cy="27.12" r="2.79" fill="${c.dot}"/></g></svg>`;
}
export function logo(size = 20) {
  const wrap = document.createElement('span');
  wrap.className = 'logo';
  wrap.dataset.size = size;
  wrap.innerHTML = logoSvg(logoMode, size);
  return wrap;
}
// Redraws every logo on the page and the page's icon (web).
export function setLogoMode(mode) {
  logoMode = mode === 'dark' ? 'dark' : 'light';
  for (const el of document.querySelectorAll('.logo')) el.innerHTML = logoSvg(logoMode, Number(el.dataset.size) || 20);
  const link = document.querySelector('link[rel="icon"]');
  if (link) { link.type = 'image/svg+xml'; link.href = 'data:image/svg+xml,' + encodeURIComponent(logoSvg(logoMode)); }
}
export const getLogoMode = () => logoMode;

export const debounce = (fn, ms) => {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); return fn(...a); };
  d.cancel = () => clearTimeout(t);
  return d;
};
