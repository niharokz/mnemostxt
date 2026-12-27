// The quick capture window (desktop; app/src/capture.rs opens it on the
// hotkey): type, Ctrl+Enter saves a new note <inbox>/<device>_NN.md and the
// window closes; Escape closes without saving.
import { getCurrentWindow } from '@tauri-apps/api/window';
import { emitTo } from '@tauri-apps/api/event';
import { Settings } from '../core/settings.js';
import { Store } from '../core/store.js';
import { encode } from '../core/encoding.js';
import { resolveTheme, themeIdFor, applyTheme } from '../core/themes.js';
import { join } from '../core/paths.js';
import { h, logo, setLogoMode } from './dom.js';

// The quick capture window of the desktop (opened by a hotkey).
export async function startCapture(backend) {
  const settings = new Settings(backend);
  await settings.load();
  const s = settings.values;
  applyTheme(document.documentElement, resolveTheme(themeIdFor(s), s.themes), 1, 0);
  setLogoMode(s.logo);
  const store = new Store(backend, settings);
  const win = getCurrentWindow();
  const box = h('textarea.cap-text', { placeholder: 'Type a note… Ctrl+Enter saves it to the inbox, Escape closes.', spellcheck: s.spellcheck ? 'true' : 'false', autofocus: true });
  const note = h('span.muted', {}, backend.notesRoot == null ? 'Choose a notes folder in MnemoTXT first.' : `Saved as a new note in ${s.inbox}/`);
  const save = h('button.primary', { type: 'button', onclick: () => done(true) }, 'Save', h('kbd', {}, 'Ctrl+Enter'));
  document.body.className = 'app capture';
  document.body.replaceChildren(h('main.cap', {}, h('header.cap-h', {}, logo(18), h('strong', {}, 'Quick capture')), box,
    h('footer.cap-f', {}, note, h('span.grow'), h('button', { type: 'button', onclick: () => done(false) }, 'Cancel'), save)));
  box.focus();
  let busy = false;
  async function done(keep) {
    if (busy) return;
    const text = box.value;
    if (!keep || !text.trim() || backend.notesRoot == null) { await win.close(); return; }
    busy = true;
    save.disabled = true;
    try {
      const dir = store.inboxDir;
      await backend.mkdirAll(dir);
      let path = null;
      for (let i = 0; i < 20 && !path; i++) {
        const p = join(dir, (await store.newInboxStem()) + '.md');
        try { await backend.createFile(p); path = p; } catch (e) { if (e.code !== 'EXISTS') throw e; }
      }
      if (!path) throw new Error('no free name in the inbox');
      await backend.write(path, encode(text.endsWith('\n') ? text : text + '\n', 'UTF-8', s.newFileEol), null);
      await emitTo('main', 'capture-saved', { path }).catch(() => {});
      await win.close();
    } catch (e) {
      note.textContent = `Not saved: ${e.message || e}`;
      note.className = 'warn';
      busy = false;
      save.disabled = false;
    }
  }
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); done(false); }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); done(true); }
  });
}
