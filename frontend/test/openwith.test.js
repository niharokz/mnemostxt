// "Open with" (Android): a file of another app is a read-only copy until it is kept in the inbox.
import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.matchMedia ??= () => ({ matches: false });
const { App } = await import('../src/ui/app.js');
const { createMemoryBackend } = await import('../src/backend/memory.js');

// enough of the app for keepCopy: a backend, an inbox, one open tab
async function appWith(path, text) {
  const be = createMemoryBackend();
  be.openedDir = '/data/cache/opened';
  await be.write(path, new TextEncoder().encode(text), null);
  const a = Object.create(App.prototype);
  const inboxDir = `${be.notesRoot}/inbox`;
  Object.assign(a, {
    backend: be, settings: { get: () => 'inbox' }, inboxChanged() {},
    store: { inboxDir, inboxNames: async () => ((await be.stat(inboxDir)) ? (await be.list(inboxDir)).map((f) => f.name) : []) },
    docs: [{ kind: 'text', path, readOnly: true }],
    async open(p) { const d = { kind: 'text', path: p }; a.docs.push(d); return d; },
    async closeDoc(d) { a.docs = a.docs.filter((x) => x !== d); },
  });
  return a;
}
globalThis.Node ??= class {};
globalThis.document ??= { createElement: () => ({ setAttribute() {}, append() {}, remove() {}, style: {}, addEventListener() {} }), body: { append() {} }, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, createTextNode: (t) => t };

test('open with: only files in the folder of copies are copies', () => {
  const is = (openedDir, p) => App.prototype.isCopy.call({ backend: { openedDir } }, p);
  assert.equal(is('/data/cache/opened', '/data/cache/opened/1a/changes.txt'), true);
  assert.equal(is('/data/cache/opened', '/storage/emulated/0/notes/changes.txt'), false);
  assert.equal(is('/data/cache/opened', '/data/cache/opened2/changes.txt'), false);
  assert.equal(is(undefined, '/data/cache/opened/1a/changes.txt'), false);
  assert.equal(is('/data/cache/opened', null), false);
});

test('open with: Save keeps the copy in the inbox and never overwrites a note', async () => {
  const a = await appWith('/data/cache/opened/1a/changes.txt', 'new\r\nü\n');
  const inbox = a.store.inboxDir;
  await a.backend.write(`${inbox}/changes.txt`, new TextEncoder().encode('mine'), null);
  assert.equal(await a.save(a.docs[0], { auto: true }), false); // autosave leaves it alone
  assert.equal(await a.save(a.docs[0]), true);
  const read = async (p) => new TextDecoder().decode((await a.backend.read(p)).bytes);
  assert.equal(await read(`${inbox}/changes 2.txt`), 'new\r\nü\n'); // byte for byte
  assert.equal(await read(`${inbox}/changes.txt`), 'mine');
  assert.deepEqual(a.docs.map((d) => d.path), [`${inbox}/changes 2.txt`]);
});
