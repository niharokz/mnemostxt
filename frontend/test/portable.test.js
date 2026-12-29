// Portable mode (Windows): what needs an installation is not offered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTauriBackend } from '../src/backend/tauri.js';

async function backend(info) {
  globalThis.window = { __TAURI_INTERNALS__: { invoke: async (cmd) => (cmd === 'app_info' ? info : null) } };
  try { return await createTauriBackend(); } finally { delete globalThis.window; }
}
const info = { platform: 'windows', version: '1.0.0', app_dir: 'logs/mnemostxt', device_name: 'PC', args: [] };

test('installed app: start with Windows is offered', async () => {
  const be = await backend({ ...info, portable: false });
  assert.equal(be.portable, false);
  assert.equal(typeof be.setAutostart, 'function');
});

test('portable app: no start with Windows, the tray and hotkeys stay', async () => {
  const be = await backend({ ...info, portable: true });
  assert.equal(be.portable, true);
  assert.equal(be.setAutostart, null);
  assert.equal(typeof be.setTray, 'function');
  assert.equal(typeof be.setHotkeys, 'function');
});
