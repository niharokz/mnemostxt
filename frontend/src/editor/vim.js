// Vim mode (Preferences → Editor, or the status bar): the ex commands that
// talk to the app, and the mode the status bar shows.
import { Vim, getCM } from '@replit/codemirror-vim';

let ready = false;
export function setupVim(app) {
  if (ready) return;
  ready = true;
  const saveThenClose = async () => { if (await app.save()) app.closeDoc(); };
  Vim.defineEx('write', 'w', () => { app.save(); });
  Vim.defineEx('quit', 'q', () => { app.closeDoc(); });
  Vim.defineEx('wq', 'wq', saveThenClose);
  Vim.defineEx('xit', 'x', saveThenClose);
  Vim.defineEx('wall', 'wa', () => { app.saveAll(); });
}

// "NORMAL" | "INSERT" | "VISUAL" | "REPLACE", or null when vim is off in this view.
export function vimMode(view) {
  const st = view && getCM(view)?.state?.vim;
  if (!st) return null;
  if (st.insertMode) return getCM(view).state.overwrite ? 'REPLACE' : 'INSERT';
  if (st.visualMode) return st.visualLine ? 'V-LINE' : st.visualBlock ? 'V-BLOCK' : 'VISUAL';
  return 'NORMAL';
}
