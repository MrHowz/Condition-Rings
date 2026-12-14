import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeAttr, escapeHtml, escapeSelector } from '../src/html.js';
import { EFFECT_MODES, readPreferences, sanitizePreferences, writePreferences } from '../src/preferences.js';
import { PREFS_STORAGE_KEY } from '../src/constants.js';

function memoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
  };
}

test('escapeHtml, escapeAttr, and escapeSelector safely neutralize special characters', () => {
  assert.equal(escapeHtml('<script>"alert(\'x\')" & more</script>'), '&lt;script&gt;&quot;alert(&#39;x&#39;)&quot; &amp; more&lt;/script&gt;');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
  assert.equal(escapeAttr('a"b\'c<d>'), 'a&quot;b&#39;c&lt;d&gt;');
  assert.equal(escapeSelector('hexblades-curse'), 'hexblades-curse');
  assert.equal(escapeSelector('a"b]c'), 'a\\"b\\]c');
});

test('sanitizePreferences validates effectMode, hideLegacy, and pinned IDs', () => {
  const validIds = new Set(['poisoned', 'restrained', 'hexblades-curse']);
  const clean = sanitizePreferences({
    effectMode: 'static',
    hideLegacy: 1,
    pinned: ['poisoned', 'unknown', 123, 'poisoned', 'restrained'],
  }, validIds);

  assert.deepEqual(clean, {
    effectOverrides: {},
    view: 'list',
    effectMode: 'static',
    hideLegacy: true,
    pinned: ['poisoned', 'restrained'],
  });

  const fallback = sanitizePreferences({ effectMode: 'invalid', hideLegacy: 0, pinned: 'bad' }, validIds);
  assert.ok(EFFECT_MODES.includes(fallback.effectMode));
  assert.equal(fallback.hideLegacy, false);
  assert.deepEqual(fallback.pinned, []);
});

test('readPreferences and writePreferences persist safely and recover from storage failures', () => {
  const validIds = new Set(['poisoned', 'frightened']);
  const storage = memoryStorage();

  const written = writePreferences({
    effectMode: 'off',
    hideLegacy: true,
    pinned: ['poisoned', 'bogus'],
  }, validIds, storage);

  assert.deepEqual(written, {
    effectOverrides: {},
    view: 'list',
    effectMode: 'off',
    hideLegacy: true,
    pinned: ['poisoned'],
  });
  assert.deepEqual(readPreferences(validIds, storage), written);

  const corruptStorage = memoryStorage({ [PREFS_STORAGE_KEY]: '{not-valid-json' });
  const recovered = readPreferences(validIds, corruptStorage);
  assert.ok(EFFECT_MODES.includes(recovered.effectMode));
  assert.equal(recovered.hideLegacy, false);
  assert.deepEqual(recovered.pinned, []);

  const brokenStorage = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  assert.doesNotThrow(() => readPreferences(validIds, brokenStorage));
  assert.doesNotThrow(() => writePreferences({ effectMode: 'static' }, validIds, brokenStorage));
});
