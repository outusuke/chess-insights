import test from 'node:test';
import assert from 'node:assert/strict';

test('buttons come back when saved games cannot be read', async () => {
  const element = () => ({ value: '', children: [], dataset: {}, append() {}, replaceChildren() {}, addEventListener() {}, removeAttribute() {} });
  const elements = {};
  const $ = id => elements[id] ??= element();
  Object.assign(globalThis, {
    document: { getElementById: $, createElement: element },
    window: {},
    localStorage: { getItem: () => null },
    Option: class {},
    indexedDB: {
      open() {
        const req = { error: new Error('unreadable') };
        queueMicrotask(() => req.onerror());
        return req;
      },
    },
  });
  await import('../src/app.js');

  $('lichess').value = 'me';
  await $('import').onsubmit({ preventDefault() {} });
  assert.equal($('go').disabled, false);
  assert.match($('status').textContent, /unreadable/);

  await $('analyse').onclick();
  assert.equal($('go').disabled, false);
  assert.match($('status').textContent, /unreadable/);
});

test('a failed clear is reported', async () => {
  const $ = id => document.getElementById(id);
  await $('clear').onclick();
  await $('clear').onclick();
  assert.match($('status').textContent, /Could not clear games: unreadable/);
});
