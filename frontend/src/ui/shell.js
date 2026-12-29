// Lays out the window and wires the pieces together:
//   desktop: menu bar · sidebar (open editors, folders, find in files) · tabs ·
//            editor/viewer · markdown preview · status bar
//   phone:   app bar · drawer (same sidebar) · tabs · editor · symbol bar
import { EditorSelection } from '@codemirror/state';
import { undo, redo, indentMore, cursorCharLeft, cursorCharRight } from '@codemirror/commands';
import { basename, dirname, join, extname } from '../core/paths.js';
import { headings, fuzzyScore } from '../core/wiki.js';
import { toBase64 } from '../core/encoding.js';
import { renderMarkdown } from './preview.js';
import { pick } from './picker.js';
import { isMarkdown, languages, PLAIN } from '../core/languages.js';
import { buildCommands, installKeys } from './commands.js';
import { MenuBar } from './menu.js';
import { Tree } from './tree.js';
import { Tabs } from './tabs.js';
import { StatusBar } from './statusbar.js';
import { SearchPanel } from './search.js';
import { Preview } from './preview.js';
import { Reader, canView } from './reader.js';
import { Viewer } from './viewer.js';
import { showSettings } from './lazy.js';
import { Home } from './home.js';
import { setupVim, vimMode } from '../editor/vim.js';
import { wrap, linePrefix, link, indent, outdent } from '../editor/format.js';
import { setPasteImageHandler } from '../editor/extensions.js';
import { sheet, toast } from './dialogs.js';
import { h, icon, logo, debounce } from './dom.js';
import { APP_NAME } from '../core/brand.js';

export class Shell {
  constructor(app) {
    this.app = app;
    const be = app.backend;
    this.commands = buildCommands(app, this);
    this.cmd = installKeys(this.commands, app);
    this.menu = new MenuBar(app, this, this.cmd);
    this.tree = new Tree(app);
    this.tabs = new Tabs(app);
    this.status = new StatusBar(app, this);
    this.search = new SearchPanel(app);
    this.preview = new Preview(app, (url) => this.openExternal(url));
    this.reader = new Reader(app, this.preview);
    this.viewer = new Viewer(app);
    setupVim(app);
    setPasteImageHandler((view, file) => { const p = app.panes.find((x) => x.view === view); if (p?.doc) app.insertImage(p.doc, file); });
    this.build();
    this.wire();
    if (be.onOpenFiles) be.onOpenFiles((paths) => app.restored.then(() => this.openPaths(paths)));
    if (be.onDropPaths) be.onDropPaths((paths) => this.openPaths(paths));
  }

  run(id) { this.cmd.get(id)?.run(); }

  // ── layout ───────────────────────────────────────────────
  build() {
    const app = this.app;
    document.body.className = 'app' + (app.mobile ? ' mobile' : '') + ` be-${app.backend.kind}`;

    this.titleEl = h('div.ab-title');
    // View / Edit for markdown and CSV (shown only for those)
    this.viewBtn = h('button.view-btn', { type: 'button', title: 'View cleanly / back to editing (Ctrl+Shift+V)', onclick: () => app.setView(app.active, !app.active?.view) });
    this.sidebarBtn = h('button.ghost.icon', { title: 'Sidebar (Ctrl+Shift+E)', 'aria-label': 'Sidebar', onclick: () => this.toggleSidebar() }, icon(app.mobile ? 'menu' : 'sidebar'));
    if (app.mobile) {
      this.previewBtn = h('button.ghost.icon', { title: 'View', 'aria-label': 'View or edit', onclick: () => app.setView(app.active, !app.active?.view) }, icon('eye'));
      this.saveBtn = h('button.ghost.icon', { 'aria-label': 'Save', onclick: () => app.save() }, icon('save'));
      this.moreBtn = h('button.ghost.icon', { 'aria-label': 'Menu', onclick: () => (this.menu.drop ? this.menu.close() : this.menu.openMobile(this.moreBtn)) }, icon('more'));
      this.appbar = h('header.appbar', {}, this.sidebarBtn, this.titleEl,
        h('button.ghost.icon', { 'aria-label': 'Undo', onclick: () => undo(app.view) }, icon('undo')),
        h('button.ghost.icon', { 'aria-label': 'Redo', onclick: () => redo(app.view) }, icon('redo')),
        this.previewBtn, this.saveBtn, this.moreBtn);
    } else {
      this.appbar = h('header.appbar', {}, h('button.ab-logo.ghost', { type: 'button', title: `Home (Alt+H) · ${APP_NAME} ${app.backend.version}`, onclick: () => this.showHome() }, logo(18)), this.menu.el, this.titleEl,
        h('div.ab-actions', {}, this.viewBtn,
          h('button.ghost.icon', { title: app.ui.menuCollapsed ? 'Expand menu bar' : 'Collapse menu bar', 'aria-label': 'Collapse menu bar', onclick: () => this.toggleMenu() }, icon('collapse')),
          this.sidebarBtn));
    }

    // sidebar
    this.filter = h('input.tree-filter', { type: 'search', placeholder: 'Filter', spellcheck: 'false', autocapitalize: 'off', oninput: (e) => this.tree.setFilter(e.target.value) });
    this.openList = h('div.open-list');
    this.openHead = h('button.sec-h', { onclick: () => { app.ui.openEditors = !(app.ui.openEditors ?? true); this.renderOpenList(); app.saveSession(); } });
    const notesRoot = () => app.backend.notesRoot;
    this.filesView = h('div.side-view.files', {},
      h('section.sec.open-sec', {}, this.openHead, this.openList),
      h('section.sec.folders', {},
        h('div.sec-h.static', {}, h('span', {}, 'Folders'), h('span.grow'),
          h('button.ghost.icon.sm', { title: 'New file', onclick: () => app.createIn(notesRoot(), 'file') }, icon('plus')),
          app.backend.canOpenAnywhere && app.backend.pickFolder ? h('button.ghost.icon.sm', { title: 'Open folder…', onclick: () => this.openFolder() }, icon('folder')) : null,
          h('button.ghost.icon.sm', { title: 'Refresh', onclick: () => this.tree.refreshAll().then(() => this.tree.renderAll()) }, icon('refresh'))),
        this.filter, this.tree.el));
    this.searchView = h('div.side-view.search', { hidden: true }, this.search.el);
    this.viewBtns = {
      files: h('button.ghost.icon', { title: 'Folders', 'aria-label': 'Folders', onclick: () => this.setSideView('files') }, icon('files')),
      search: h('button.ghost.icon', { title: 'Find in files (Ctrl+Shift+F)', 'aria-label': 'Find in files', onclick: () => this.setSideView('search') }, icon('search')),
    };
    this.side = h('aside.side', { 'aria-label': 'Sidebar' },
      h('div.side-top', {}, app.mobile ? h('button.side-brand.ghost', { type: 'button', onclick: () => this.showHome() }, logo(20), h('span.brand', {}, APP_NAME)) : null, h('span.grow'), this.viewBtns.files, this.viewBtns.search,
        h('button.ghost.icon', { title: 'Preferences', 'aria-label': 'Preferences', onclick: () => this.showSettings() }, icon('gear'))),
      this.filesView, this.searchView);
    this.scrim = h('div.scrim', { hidden: true, onclick: () => this.toggleSidebar(false) });
    this.sideResizer = h('div.resizer.v', { 'aria-hidden': 'true' });

    // centre
    this.banner = h('div.banner', { hidden: true });
    this.editorHost = app.panes[0].view.dom.parentElement;
    this.editorHost.append(app.panes[0].view.dom);
    this.home = new Home(app, this);
    this.empty = this.home.el;
    this.homeOn = false;
    this.prevResizer = h('div.resizer.v.prev', { 'aria-hidden': 'true' });
    // Split view: the right pane (made when first used)
    this.splitResizer = h('div.resizer.v.split', { 'aria-hidden': 'true', hidden: true });
    this.pane2 = h('div.pane2-slot', { hidden: true });
    this.work = h('div.work', {}, this.editorHost, this.reader.el, this.viewer.el, this.empty, this.splitResizer, this.pane2, this.prevResizer, this.preview.el);
    const demoBar = app.backend.isDemo
      ? h('div.demo-bar', {}, h('span.grow', {}, 'Demo: sample notes, read-only.'), h('a', { href: '/' }, 'About'), h('a', { href: '#', onclick: (e) => { e.preventDefault(); this.logout(); } }, 'Sign out'))
      : null;
    this.center = h('main.center-col', {}, demoBar, this.tabs.el, this.banner, this.work);
    this.main = h('div.main', {}, this.side, this.sideResizer, this.center);

    this.symbar = app.mobile ? this.buildSymbolBar() : null;
    this.printArea = h('pre#print-area', { 'aria-hidden': 'true' });
    document.body.replaceChildren(this.appbar, this.main, this.status.el, this.scrim, ...(this.symbar ? [this.symbar] : []), this.printArea);

    this.applySidebar();
    this.applyWidths();
    this.setSideView(app.ui.sidebarView || 'files');
    this.renderOpenList();
  }

  // Phones: the formatting bar above the keyboard (0.1.2) — bold, italic,
  // heading, list, checkbox, quote, link, code, indent; "#{}" swaps it for the
  // row of symbols (and back).
  buildSymbolBar() {
    const app = this.app;
    const v = () => app.view;
    const ins = (text) => () => {
      v().dispatch(v().state.changeByRange((r) => ({ changes: { from: r.from, to: r.to, insert: text }, range: EditorSelection.cursor(r.from + text.length) })));
      v().focus();
    };
    const fmt = [
      ['bold', 'Bold', () => wrap(v(), '**')],
      ['italic', 'Italic', () => wrap(v(), '*')],
      ['heading', 'Heading', () => linePrefix(v(), 'heading')],
      ['list', 'List', () => linePrefix(v(), 'list')],
      ['check', 'Checkbox', () => linePrefix(v(), 'task')],
      ['quote', 'Quote', () => linePrefix(v(), 'quote')],
      ['link', 'Link', () => link(v())],
      ['code', 'Code', () => wrap(v(), '`')],
      ['outdent', 'Outdent', () => outdent(v())],
      ['indent', 'Indent', () => indent(v())],
    ];
    const syms = [
      ['Tab', () => { indentMore(v()); v().focus(); }],
      ['←', () => { cursorCharLeft(v()); v().focus(); }],
      ['→', () => { cursorCharRight(v()); v().focus(); }],
      ...['{', '}', '[', ']', '(', ')', '#', '-', '*', '/', ':', '_', '"', "'", '`', '=', '<', '>', '|', '\\', '~'].map((c) => [c, ins(c)]),
    ];
    // pointerdown + preventDefault keeps the keyboard open
    const tap = (fn) => (e) => { e.preventDefault(); fn(); };
    const fmtRow = h('div.sb-row.fmt', {}, fmt.map(([ic, label, fn]) => h('button', { 'aria-label': label, onpointerdown: tap(fn) }, icon(ic))));
    const symRow = h('div.sb-row.sym', { hidden: true }, syms.map(([label, fn]) => h('button', { onpointerdown: tap(fn) }, label)));
    const swap = h('button.sb-swap', { 'aria-label': 'Symbols', onpointerdown: tap(() => { const s = symRow.hidden; symRow.hidden = !s; fmtRow.hidden = s; swap.textContent = s ? 'Aa' : '#{}'; }) }, '#{}');
    return h('div.symbar', { hidden: true }, fmtRow, symRow, swap);
  }

  // ── wiring ───────────────────────────────────────────────
  wire() {
    const app = this.app;
    app.on('active', (d) => { this.homeOn = false; this.showActive(d); this.slideIn(d); });
    app.on('split', (on) => this.applySplit(on));
    this.watchPane(0);
    app.on('docs', () => { this.renderOpenList(); this.renderTitle(); this.renderBanner(); });
    app.on('saved', () => { this.renderOpenList(); this.renderTitle(); });
    app.on('conflict', () => this.renderBanner());
    app.on('cursor', () => this.renderTitle());
    app.on('preview', () => this.showActive(app.active));
    app.on('view', (d) => { if (d === app.active) this.showActive(d); });
    app.on('drawer', (open) => this.toggleSidebar(open));
    app.on('settings', (keys) => {
      this.status.render();
      if (keys.includes('diskCheckSeconds')) this.startDiskTimer();
      if (keys.includes('keybindings')) this.menu.render();
    });
    app.on('show-settings', (section) => this.showSettings(section));
    app.on('search', ({ query, regex }) => { this.showSearch(); this.search.query(query, { regex }); }); // backlinks, tags
    app.on('open-external', (url) => this.openExternal(url));
    // Escape leaves focus mode (with vim on, Escape is vim's: F11 leaves it)
    addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !document.body.classList.contains('focus') || app.settings.get('vim')) return;
      if (!document.querySelector('dialog[open], .cm-panel, .cm-tooltip-autocomplete, .ctx')) this.toggleFocus(false);
    });
    // the vim mode shown in the status bar
    addEventListener('keyup', () => { if (app.settings.get('vim')) this.status.render(); }, true);
    // Android: home-screen widgets show recent files and pinned notes
    if (app.backend.android?.refreshWidgets) app.on('saved', debounce(() => app.backend.android.refreshWidgets(), 3000));

    const recheck = debounce(() => { app.checkDisk(); this.tree.refreshAll(); }, 250);
    addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') recheck();
      else app.flush();
    });
    this.startDiskTimer();

    // closing the window: save state; with the tray on, only hide (files then open instantly)
    if (app.backend.onCloseRequested) {
      app.backend.onCloseRequested(async (ev) => {
        await app.flush(); // the mini window stays mini next time too (0.1.2)
        if (app.settings.get('keepInTray') && app.backend.hide) { ev.preventDefault(); app.backend.hide(); }
      });
    }
    app.backend.onQuitRequested?.(async () => { await app.flush(); app.backend.quit(); });
    // the mini window comes back as it was left (its size and place come back with the window)
    if (app.ui.mini && app.backend.setOnTop) { document.body.classList.add('mini'); app.backend.setOnTop(true).catch(() => {}); }
    else app.ui.mini = false;
    addEventListener('beforeunload', () => { app.flush(); });
    // printing: the clean View as it looks (markdown, table), otherwise the text
    addEventListener('beforeprint', () => {
      const d = app.active;
      const rich = d?.kind === 'text' && d.view && !this.reader.el.hidden;
      this.printArea.classList.toggle('rich', !!rich);
      if (rich) this.printArea.replaceChildren(this.reader.body.cloneNode(true));
      else this.printArea.textContent = d?.kind === 'text' ? app.textOf(d) : '';
    });

    this.dragResize(this.sideResizer, (x) => { app.ui.sidebarWidth = Math.max(180, Math.min(560, x - this.side.getBoundingClientRect().left)); this.applyWidths(); });
    this.dragResize(this.splitResizer, (x) => {
      const r = this.work.getBoundingClientRect();
      app.ui.splitWidth = Math.max(20, Math.min(80, ((x - r.left) / r.width) * 100));
      this.applyWidths();
    });
    this.dragResize(this.prevResizer, (x) => {
      const r = this.work.getBoundingClientRect();
      app.ui.previewWidth = Math.max(20, Math.min(75, ((r.right - x) / r.width) * 100));
      this.applyWidths();
    });

    if (app.mobile) {
      this.watchSwipes();
      // the formatting bar above the keyboard while the editor has focus
      app.view.contentDOM.addEventListener('focus', () => { this.symbar.hidden = false; document.body.classList.add('typing'); });
      app.view.contentDOM.addEventListener('blur', () => setTimeout(() => { if (!app.view.hasFocus) { this.symbar.hidden = true; document.body.classList.remove('typing'); } }, 120));
      const vv = window.visualViewport;
      if (vv) vv.addEventListener('resize', () => { document.body.style.setProperty('--kb', Math.max(0, innerHeight - vv.height - vv.offsetTop) + 'px'); });
      // Android back: close the drawer, menu or preview before leaving the app
      addEventListener('popstate', () => {
        if (this.menu.drop) this.menu.close();
        else if (this.side.classList.contains('open')) this.toggleSidebar(false, true);
        else if (app.active?.view) app.setView(app.active, false);
        else if (app.ui.preview) app.setPreview(false);
      });
    }
  }

  // Polls open files for changes made elsewhere (another program or device).
  startDiskTimer() {
    const app = this.app;
    clearInterval(this.diskTimer);
    const secs = Math.max(app.backend.kind === 'web' ? 30 : 5, app.settings.get('diskCheckSeconds'));
    this.diskTimer = setInterval(() => { if (document.visibilityState === 'visible') app.checkDisk(); }, secs * 1000);
  }

  dragResize(handle, onMove) {
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      document.body.classList.add('resizing');
      const move = (ev) => onMove(ev.clientX);
      const up = () => { handle.removeEventListener('pointermove', move); document.body.classList.remove('resizing'); this.app.saveSession(); this.app.view.requestMeasure(); };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up, { once: true });
    });
  }

  applyWidths() {
    const ui = this.app.ui;
    document.body.style.setProperty('--side-w', ui.sidebarWidth + 'px');
    document.body.style.setProperty('--prev-w', ui.previewWidth + '%');
    document.body.style.setProperty('--split-w', (ui.splitWidth || 50) + '%');
  }

  applySidebar() {
    const open = this.app.mobile ? this.side.classList.contains('open') : this.app.ui.sidebar;
    document.body.classList.toggle('no-side', !this.app.mobile && !this.app.ui.sidebar);
    this.scrim.hidden = !(this.app.mobile && open);
  }

  // Phones: switching tabs slides the page in from the side it came from.
  slideIn(d) {
    const app = this.app;
    const i = d ? app.docs.indexOf(d) : -1;
    const last = this.lastTab ?? -1;
    this.lastTab = i;
    if (!app.mobile || i < 0 || last < 0 || i === last) return;
    const cls = i > last ? 'slide-next' : 'slide-prev';
    for (const el of [this.editorHost, this.reader.el, this.viewer.el]) {
      if (el.hidden) continue;
      el.classList.remove('slide-next', 'slide-prev');
      void el.offsetWidth; // restart the animation
      el.classList.add(cls);
      el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
    }
  }

  // Phones: a quick sideways swipe on the page goes to the next or previous tab
  // (not from the screen's edges: those are Android's back gesture).
  watchSwipes() {
    const app = this.app;
    let s = null;
    const scrollsSideways = (el) => { for (let n = el; n && n !== this.work; n = n.parentElement) if (n.scrollWidth > n.clientWidth + 2 && getComputedStyle(n).overflowX !== 'hidden' && getComputedStyle(n).overflowX !== 'visible') return true; return false; };
    this.work.addEventListener('touchstart', (e) => {
      const t = e.touches[0];
      s = e.touches.length === 1 && t.clientX > 28 && t.clientX < innerWidth - 28 && !e.target.closest('.v-stage, .rd-scroll, .cmp, input, button') && !scrollsSideways(e.target) ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
    }, { passive: true });
    this.work.addEventListener('touchmove', (e) => { if (s && e.touches.length > 1) s = null; }, { passive: true });
    this.work.addEventListener('touchend', (e) => {
      if (!s) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - s.x, dy = t.clientY - s.y, dt = Date.now() - s.at;
      s = null;
      if (dt > 450 || Math.abs(dx) < 80 || Math.abs(dy) > Math.abs(dx) * 0.45 || app.docs.length < 2 || this.homeOn) return;
      if (app.active?.kind === 'text' && !app.view.state.selection.main.empty) return; // selecting text
      app.nextTab(dx < 0 ? 1 : -1);
    }, { passive: true });
  }

  // ── split view ───────────────────────────────────────────
  // Clicking into a pane makes it the one the menus and keys work on.
  watchPane(i) {
    const v = this.app.panes[i].view;
    v.dom.addEventListener('focusin', () => this.app.focusPane(i, { focus: false }));
    v.dom.addEventListener('pointerdown', () => this.app.focusPane(i, { focus: false }));
  }

  applySplit(on) {
    const app = this.app;
    if (on && app.panes[1] && !this.pane2.firstChild) {
      const host = app.panes[1].view.dom.parentElement;
      host.append(app.panes[1].view.dom);
      this.pane2.append(host);
      this.watchPane(1);
    }
    this.pane2.hidden = !on;
    this.splitResizer.hidden = !on;
    document.body.classList.toggle('split', on);
    this.showActive(app.active);
  }

  // ── active document ──────────────────────────────────────
  // The left pane shows its tab (editor, View, viewer or the welcome page);
  // the right pane (Split view) is always an editor.
  showActive() {
    const app = this.app;
    const d = app.panes[0].doc;
    const text = d?.kind === 'text';
    const viewable = canView(d);
    const home = !d || this.homeOn;
    const reading = viewable && !!d.view && !home;
    this.editorHost.hidden = !text || reading || home;
    this.reader.el.hidden = !reading;
    if (reading) this.reader.render(d);
    document.body.classList.toggle('at-home', home);
    document.body.classList.toggle('reading', reading);
    const focused = app.active;
    const fView = canView(focused) && app.focus === 0;
    this.viewBtn.hidden = !fView;
    this.viewBtn.replaceChildren(icon(fView && focused.view ? 'edit' : 'eye'), h('span', {}, fView && focused.view ? 'Edit' : 'View'));
    this.empty.hidden = !home;
    this.viewer.el.hidden = !d || text || home;
    if (d && !text && !home) { if (this.viewer.doc !== d || this.viewer.bytes !== d.bytes) this.viewer.show(d); } else this.viewer.clear();
    if (home) this.home.render();
    for (const [i, p] of app.panes.entries()) p.view?.dom.parentElement?.classList.toggle('focused', app.split && i === app.focus);
    document.body.classList.toggle('right-focused', app.split && app.focus === 1);
    const md = focused?.kind === 'text' && isMarkdown(app.nameForLanguage(focused));
    document.body.classList.toggle('is-md', !!md);
    this.prevResizer.hidden = !(md && app.ui.preview) || app.mobile || reading;
    if (app.mobile) {
      if (this.previewBtn) { this.previewBtn.hidden = !viewable; this.previewBtn.replaceChildren(icon(reading ? 'edit' : 'eye')); }
      if (reading && history.state?.m !== 'view') history.pushState({ m: 'view' }, '');
    }
    this.preview.render();
    this.renderTitle();
    this.renderBanner();
    this.renderOpenList();
    requestAnimationFrame(() => { for (const p of app.panes) p.view?.requestMeasure(); });
  }

  renderTitle() {
    const app = this.app;
    const d = app.active;
    if (!d) { this.titleEl.replaceChildren(h('span.muted', {}, app.mobile ? APP_NAME : '')); return; }
    const dirty = app.dirty(d);
    this.titleEl.replaceChildren(...[
      h('span.ab-name', {}, (dirty ? '● ' : '') + app.displayName(d)),
      d.path ? h('span.ab-dir', {}, app.mobile ? app.displayDir(d) : '— ' + app.displayDir(d)) : null].filter(Boolean));
    this.titleEl.title = d.path || d.untitled + ' (saved in the inbox as you type)';
    if (this.saveBtn) this.saveBtn.classList.toggle('attn', dirty);
    app.updateTitle();
  }

  renderOpenList() {
    const app = this.app;
    const open = app.ui.openEditors ?? true;
    this.openHead.replaceChildren(icon(open ? 'chevronDown' : 'chevronRight', 'i tw'), h('span', {}, 'Open editors'), h('span.badge', {}, app.docs.length));
    this.openList.hidden = !open;
    this.openList.replaceChildren(...app.docs.map((d) => h('div.oe', {
      class: [d === app.active && 'active', d === app.other && 'shown', app.dirty(d) && 'dirty', d.conflict && 'warn'].filter(Boolean).join(' '),
      onclick: () => { app.activate(d); if (app.mobile) this.toggleSidebar(false); },
      title: d.path || d.untitled,
    }, icon(d.kind === 'image' ? 'image' : 'fileText', 'i ti'), h('span.tl', {}, app.displayName(d)), h('span.oe-dir', {}, d.path ? basename(app.displayDir(d)) : ''),
    h('button.tab-x', { 'aria-label': 'Close', onclick: (e) => { e.stopPropagation(); app.closeDoc(d); } }, h('span.dot'), icon('x')))));
  }

  renderBanner() {
    const app = this.app;
    const d = app.active;
    const b = this.banner;
    let content = null;
    if (d?.conflict === 'changed') {
      content = [icon('warn'), h('span.grow', {}, 'This file changed on disk while you had unsaved edits.'),
        h('button', { onclick: () => app.reload(d, { force: true }) }, 'Reload theirs'),
        h('button.primary', { onclick: () => app.save(d, { overwrite: true }) }, 'Keep mine')];
    } else if (d?.conflict === 'deleted') {
      content = [icon('warn'), h('span.grow', {}, 'This file was deleted or moved on disk.'),
        h('button', { onclick: () => app.closeDoc(d, { force: true }) }, 'Close'),
        h('button.primary', { onclick: () => { d.mtime = null; app.save(d, { overwrite: true }); } }, 'Save again')];
    } else if (d?.kind === 'text' && d.conflictCopies?.length) {
      const n = d.conflictCopies.length;
      content = [icon('warn'), h('span.grow', {}, `Syncthing kept another version of this note${n > 1 ? ` (${n} copies)` : ''}.`),
        h('button.primary', { onclick: () => app.compareConflict(d, d.conflictCopies[0]) }, 'Compare')];
    }
    b.hidden = !content;
    b.replaceChildren(...(content || []));
  }

  // Home (Alt+H, the logo): over the open tabs until one is picked.
  showHome(on = true) {
    this.homeOn = on && !!this.app.active;
    if (this.app.mobile) this.toggleSidebar(false);
    this.showActive();
  }

  renderEmpty() {
    const app = this.app;
    const recent = app.closed.slice(0, 6);
    this.empty.replaceChildren(h('div.welcome', {},
      logo(64),
      h('h1', {}, APP_NAME),
      h('p.muted', {}, 'Just a notepad. Your notes folder is always on the left.'),
      h('div.welcome-actions', {},
        h('button.primary', { onclick: () => app.newDoc() }, 'New file', h('kbd', {}, 'Ctrl+N')),
        app.backend.canOpenAnywhere && app.backend.pickFiles ? h('button', { onclick: () => this.openFiles() }, 'Open file', h('kbd', {}, 'Ctrl+O')) : null,
        h('button', { onclick: () => this.showSearch() }, 'Find in files', h('kbd', {}, 'Ctrl+Shift+F'))),
      recent.length ? h('div.recent', {}, h('h3', {}, 'Recently closed'), recent.map((p) => h('button.ghost', { onclick: () => app.open(p), title: p }, icon('fileText'), basename(p)))) : null));
  }

  // ── commands used by the menu ────────────────────────────
  async openFiles() {
    const paths = await this.app.backend.pickFiles();
    this.openPaths(paths);
  }

  async openFolder() {
    const p = await this.app.backend.pickFolder('Open folder');
    if (p) { this.app.addRoot(p); this.toggleSidebar(true); }
  }

  async openPaths(paths) {
    for (const p of paths) {
      if (p === 'mnemostxt:new') { this.app.newDoc(); continue; } // the widget's + button
      if (p === 'mnemostxt:daily') { await this.app.dailyNote(); continue; } // the icon's shortcuts
      if (p === 'mnemostxt:find') { this.run('search.quick'); continue; }
      if (this.app.isCopy(p)) { await this.app.openCopy(p); continue; } // "Open with" in another app
      const st = await this.app.backend.stat(p).catch(() => null);
      if (st?.dir) { this.app.addRoot(p); this.toggleSidebar(true); } else if (st) await this.app.open(p);
      else toast(`Not found: ${p}`, { error: true });
    }
  }

  print() {
    if (this.app.active?.kind !== 'text') return;
    window.print();
  }

  // Print the rendered note (the print dialog offers "Save as PDF").
  printRendered() {
    const d = this.app.active;
    if (!canView(d)) return;
    if (!d.view) this.app.setView(d, true);
    setTimeout(() => window.print(), 350); // after the View has drawn
  }

  // Focus mode (desktop, F11): full screen with only the current note, edge
  // to edge. F11 or Escape leaves it (with vim on, only F11).
  async toggleFocus(on = !document.body.classList.contains('focus')) {
    const app = this.app;
    if (on && app.ui.mini) await this.toggleMini(false);
    document.body.classList.toggle('focus', on);
    await app.backend.setFullscreen?.(on).catch(() => {});
    if (on) toast(app.settings.get('vim') ? 'Focus mode: F11 leaves it' : 'Focus mode: F11 or Escape leaves it', { ms: 1800 });
    requestAnimationFrame(() => { app.view.requestMeasure(); if (app.active?.kind === 'text' && !app.active.view) app.view.focus(); });
  }

  // Mini window (desktop, F12): the window shrinks to the current note and
  // stays on top of other windows. It keeps its own size and place; F12 again
  // brings the normal window back.
  async toggleMini(on = !this.app.ui.mini) {
    const app = this.app;
    const be = app.backend;
    if (!be.getBounds || on === !!app.ui.mini) return;
    if (on && document.body.classList.contains('focus')) await this.toggleFocus(false);
    try {
      if (on) {
        app.ui.normalBounds = await be.getBounds();
        app.ui.mini = true;
        document.body.classList.add('mini');
        await be.setOnTop(true);
        await be.setBounds(app.ui.miniBounds || { width: 440, height: 340 });
      } else {
        app.ui.miniBounds = await be.getBounds();
        app.ui.mini = false;
        document.body.classList.remove('mini');
        await be.setOnTop(false);
        if (app.ui.normalBounds) await be.setBounds(app.ui.normalBounds);
      }
    } catch (e) { toast(`Mini window: ${e.message || e}`, { error: true }); }
    app.saveSession();
    requestAnimationFrame(() => { app.view.requestMeasure(); app.view.focus(); });
  }

  // Edit → Insert image: pick an image; it is saved in the inbox and linked.
  insertImage() {
    const d = this.app.active;
    if (d?.kind !== 'text') return;
    const input = h('input', { type: 'file', accept: 'image/*', hidden: true });
    input.addEventListener('change', () => { const f = input.files?.[0]; input.remove(); if (f) this.app.insertImage(d, f); });
    document.body.append(input);
    input.click();
  }

  // Go to file: fuzzy search over every file of the notes folder.
  async gotoFile() {
    const app = this.app;
    if (app.backend.notesRoot == null) return;
    const files = await app.index.files();
    const open = new Set(app.docs.map((d) => d.path));
    const items = files.map((f) => ({ label: f.name, detail: dirname(f.rel), value: f.path, rel: f.rel })).sort((a, b) => open.has(b.value) - open.has(a.value));
    const path = await pick({ title: 'Go to file', placeholder: 'Type part of a name or folder', items, score: (q, it) => fuzzyScore(q, it.rel), empty: 'No file matches' });
    if (path) app.open(path);
  }

  // Go to heading: the outline of a markdown note.
  async gotoHeading() {
    const app = this.app;
    const d = app.active;
    if (d?.kind !== 'text') return;
    const list = isMarkdown(d.path || d.untitled || '') ? headings(app.textOf(d)) : [];
    if (!list.length) { toast('No headings in this file'); return; }
    const line = await pick({ title: 'Go to heading', items: list.map((x) => ({ label: '\u2003'.repeat(x.level - 1) + x.text, detail: `line ${x.line}`, value: x.line })) });
    if (!line) return;
    if (d.view) app.setView(d, false);
    app.gotoLine(line);
  }

  // Export a markdown note as one HTML file (images next to the note are built in).
  async exportHtml() {
    const app = this.app;
    const be = app.backend;
    const d = app.active;
    if (d?.kind !== 'text' || !isMarkdown(d.path || d.untitled || '')) { toast('Export works for markdown files'); return; }
    const { body } = this.preview.stripFrontMatter(app.textOf(d));
    const article = document.createElement('article');
    article.innerHTML = renderMarkdown(body); // sanitised
    for (const input of article.querySelectorAll('input')) { if (input.type === 'checkbox') input.setAttribute('disabled', ''); else input.remove(); }
    for (const a of article.querySelectorAll('a.wikilink')) a.replaceWith(document.createTextNode(a.textContent));
    const base = d.path ? dirname(d.path) : be.notesRoot;
    const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.avif': 'image/avif', '.bmp': 'image/bmp' };
    for (const img of article.querySelectorAll('img')) {
      const src = img.getAttribute('src') || '';
      if (/^(https?:|data:)/i.test(src) || base == null) continue;
      try {
        const p = src.startsWith('/') && be.notesRoot != null ? join(be.notesRoot, src) : join(base, decodeURIComponent(src));
        const r = await be.read(p);
        if (r.bytes.length <= 4 * 1048576 && mime[extname(p)]) img.setAttribute('src', `data:${mime[extname(p)]};base64,${toBase64(r.bytes)}`);
      } catch { /* the link stays as written */ }
    }
    const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const title = app.displayName(d).replace(/\.[^.]+$/, '');
    const css = 'body{margin:0;background:#fff;color:#1b1f23;font:17px/1.7 system-ui,-apple-system,"Segoe UI",sans-serif}article{max-width:46rem;margin:0 auto;padding:2.5rem 1.25rem 5rem}h1,h2,h3{line-height:1.25}a{color:#0b6e6e}pre,code{font:.9em/1.5 ui-monospace,"JetBrains Mono",Consolas,monospace}pre{background:#f4f6f7;padding:.9rem 1rem;border-radius:8px;overflow:auto}code{background:#f4f6f7;padding:.1em .3em;border-radius:4px}pre code{padding:0;background:none}blockquote{margin:1em 0;padding:.1em 1em;border-left:3px solid #c9d1d5;color:#55606a}table{border-collapse:collapse}th,td{border:1px solid #d5dbe0;padding:.35em .7em;text-align:left}img{max-width:100%}hr{border:0;border-top:1px solid #d5dbe0}@media(prefers-color-scheme:dark){body{background:#0f1418;color:#e6ecec}pre,code{background:#1a2228}a{color:#66bdb3}th,td,hr{border-color:#2b363d}blockquote{border-color:#2b363d;color:#9aa7ab}}';
    const html = `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc(title)}</title>\n<style>${css}</style>\n</head>\n<body>\n<article>\n${article.innerHTML}\n</article>\n</body>\n</html>\n`;
    const bytes = new TextEncoder().encode(html);
    const name = title.replace(/[\\/:*?"<>|]+/g, '-') + '.html';
    if (be.kind === 'web') { // the browser saves it
      const url = URL.createObjectURL(new Blob([bytes], { type: 'text/html' }));
      const a = h('a', { href: url, download: name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      return;
    }
    const dir = d.path ? dirname(d.path) : be.notesRoot ?? be.home;
    let target = join(dir, name);
    if (be.pickSavePath && be.canOpenAnywhere) target = await be.pickSavePath(target);
    if (!target) return;
    try {
      await be.write(target, bytes, null);
      app.emit('tree-changed', dirname(target));
      toast(`Exported ${basename(target)}`);
    } catch (e) { toast(`Not exported: ${e.message}`, { error: true }); }
  }

  async paste() {
    try {
      const t = await navigator.clipboard.readText();
      this.app.view.dispatch(this.app.view.state.replaceSelection(t));
    } catch { toast('Use Ctrl+V to paste'); }
  }

  toggleReadOnly() {
    const d = this.app.active;
    if (d?.kind !== 'text') return;
    if (this.app.isCopy(d.path)) { this.app.keepCopy(d); return; } // only a kept copy can be edited
    d.readOnly = !d.readOnly;
    this.app.reconfigureActive();
    this.status.render();
  }

  showSearch() {
    if (this.app.mobile) this.toggleSidebar(true); else if (!this.app.ui.sidebar) this.toggleSidebar(true);
    this.setSideView('search');
    const v = this.app.view;
    const sel = this.app.active?.kind === 'text' ? v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to) : '';
    this.search.focus(sel && !sel.includes('\n') ? sel : '');
  }

  setSideView(which) {
    this.app.ui.sidebarView = which;
    this.filesView.hidden = which !== 'files';
    this.searchView.hidden = which !== 'search';
    for (const [k, b] of Object.entries(this.viewBtns)) b.classList.toggle('on', k === which);
  }

  toggleMenu() {
    this.app.ui.menuCollapsed = !this.app.ui.menuCollapsed;
    this.menu.close();
    this.menu.render();
    this.app.saveSession();
  }

  toggleSidebar(force, fromHistory = false) {
    const app = this.app;
    if (app.mobile) {
      const open = force ?? !this.side.classList.contains('open');
      const was = this.side.classList.contains('open');
      this.side.classList.toggle('open', open);
      if (open && !was) history.pushState({ m: 'drawer' }, '');
      if (!open && was && !fromHistory && history.state?.m === 'drawer') history.back();
      if (open) app.view.contentDOM.blur();
    } else {
      app.ui.sidebar = force ?? !app.ui.sidebar;
      app.saveSession();
    }
    this.applySidebar();
    requestAnimationFrame(() => app.view.requestMeasure());
  }

  zoom(dir) {
    const app = this.app;
    app.ui.zoom = dir === 0 ? 0 : Math.max(-6, Math.min(24, app.ui.zoom + dir));
    app.applyLook();
    app.saveSession();
    toast(`Zoom ${app.fontSize()}px`, { ms: 900 });
  }

  showSettings(section) { return showSettings(this.app, this, section); }

  // Shows the inbox (new tabs' notes, quick captures, pasted images) in the sidebar.
  async revealInbox() {
    const dir = this.app.store.inboxDir;
    if (!dir) return;
    await this.app.backend.mkdirAll(dir).catch(() => {});
    if (!this.app.ui.sidebar || this.app.mobile) this.toggleSidebar(true);
    this.setSideView('files');
    this.app.emit('tree-changed', dir.replace(/\/[^/]+$/, ''));
    this.app.emit('reveal', dir);
  }

  async logout() {
    await this.app.flush();
    await this.app.backend.logout().catch(() => {});
    location.reload();
  }

  openExternal(url) {
    if (this.app.backend.kind === 'web') { window.open(url, '_blank', 'noopener'); return; }
    import('@tauri-apps/plugin-opener').then((m) => m.openUrl(url)).catch(() => toast(url));
  }

  pickLanguage() {
    const app = this.app;
    const d = app.active;
    if (d?.kind !== 'text') return;
    const names = [PLAIN, ...languages.map((l) => l.name)];
    const input = h('input', { type: 'search', placeholder: 'Language', autofocus: true, spellcheck: 'false' });
    const list = h('div.pick-list');
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      list.replaceChildren(...names.filter((n) => !q || n.toLowerCase().includes(q) || languages.find((l) => l.name === n)?.extensions.some((e) => e === q.replace(/^\./, '')))
        .slice(0, 200).map((n) => h('button.pick', { class: n === d.langName ? 'on' : '', onclick: () => { app.setLanguageName(n); list.closest('dialog').done(); } }, n)));
    };
    input.addEventListener('input', draw);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') list.querySelector('button')?.click(); });
    draw();
    sheet({ title: 'Language', body: h('div', {}, input, list) });
  }

  showShortcuts() {
    const groups = [['File', 'file.', 'tab.'], ['Edit', 'edit.'], ['Search', 'search.', 'bookmark.'], ['View', 'view.'], ['Notes', 'note.'], ['Settings and help', 'settings.', 'help.']];
    const rows = (prefixes) => this.commands.filter((c) => c.keys.length && prefixes.some((p) => c.id.startsWith(p)) && (!c.when || c.when()))
      .map((c) => h('tr', {}, h('td', {}, c.label), h('td', {}, c.keys.map((k) => h('kbd', {}, k)))));
    const body = h('div.shortcuts', {},
      h('p.muted', {}, 'Notepad++ key bindings. Alt+drag selects a column; Ctrl+click adds a cursor.'),
      groups.map(([title, ...p]) => [h('h3', {}, title), h('table', {}, h('tbody', {}, rows(p)))]));
    sheet({ title: 'Keyboard shortcuts', body, wide: true });
  }

  showAbout() {
    const be = this.app.backend;
    sheet({
      title: 'About',
      body: h('div.about', {}, logo(56), h('h2', {}, APP_NAME), h('p', {}, `Version ${be.version} · ${be.kind === 'web' ? 'web' : be.platform}${be.portable ? ' · portable' : ''}`),
        h('p.muted', {}, 'A plain notepad for your notes folder — desktop, Android and web.'),
        h('p', {}, h('a', { href: '#', onclick: (e) => { e.preventDefault(); this.openExternal('https://gitlab.com/niharokz/mnemostxt'); } }, 'gitlab.com/niharokz/mnemostxt'))),
      actions: [{ label: 'OK', primary: true }],
    });
  }
}
