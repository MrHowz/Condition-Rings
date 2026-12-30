import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeAttr, escapeHtml, escapeSelector } from '../src/html.js';
import {
  EFFECT_MODES, readPreferences, sanitizePreferences, storePreferences, writePreferences,
} from '../src/preferences.js';
import { PREFS_STORAGE_KEY } from '../src/constants.js';
import { byId, iconUrl } from '../src/conditions.js';
import { tile } from '../src/icon-controls.js';
import { batchPanel, demoSelection } from '../src/batch-panel.js';
import { summarize } from '../src/selection.js';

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
    effectQuality: 'high',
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

test('touch devices also default to high quality', t => {
  const original = globalThis.matchMedia;
  t.after(() => {
    if (original === undefined) delete globalThis.matchMedia;
    else globalThis.matchMedia = original;
  });
  globalThis.matchMedia = query => ({ matches: query === '(pointer: coarse)' });
  assert.equal(readPreferences(undefined, memoryStorage()).effectQuality, 'high');
});

test('quality defaults to high, respects local choices and rejects unknown tiers', () => {
  const storage = memoryStorage();
  assert.equal(sanitizePreferences({ effectQuality: 'invalid' }).effectQuality, 'high');
  writePreferences({ effectQuality: 'performance', effectMode: 'static' }, undefined, storage);
  assert.equal(readPreferences(undefined, storage).effectQuality, 'performance');
  assert.equal(readPreferences(undefined, storage).effectMode, 'static');
  writePreferences({ effectQuality: 'ultra' }, undefined, storage);
  assert.equal(readPreferences(undefined, storage).effectQuality, 'ultra');
  assert.equal(readPreferences(undefined, memoryStorage()).effectQuality, 'high');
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
    effectQuality: 'high',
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

  const savedOk = storePreferences({ effectMode: 'static', view: 'grid' }, validIds, storage);
  assert.equal(savedOk.persisted, true);
  assert.equal(savedOk.prefs.effectMode, 'static');
  assert.equal(savedOk.prefs.view, 'grid');

  const savedBlocked = storePreferences({ effectMode: 'off', pinned: ['poisoned'] }, validIds, brokenStorage);
  assert.equal(savedBlocked.persisted, false);
  assert.equal(savedBlocked.prefs.effectMode, 'off');
  assert.deepEqual(savedBlocked.prefs.pinned, ['poisoned']);
});

test('tile skips data-src lazy loading once an icon URL is already in loadedIcons', () => {
  const prevWindow = globalThis.window;
  globalThis.window = { location: { origin: 'https://demo.invalid' }, IntersectionObserver: function () {} };
  try {
    const poisoned = byId.get('poisoned');
    const loadedIcons = new Set();
    const first = tile(poisoned, undefined, true, false, undefined, loadedIcons);
    assert.match(first, /\bdata-src="/);
    assert.doesNotMatch(first, /\ssrc="/);

    loadedIcons.add(iconUrl('poisoned'));
    const second = tile(poisoned, undefined, true, false, undefined, loadedIcons);
    assert.match(second, /\ssrc="/);
    assert.doesNotMatch(second, /\bdata-src="/);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});

test('batchPanel reports overlapping batch failures, preserves failed undo for retry, and syncs confirm-clear', async () => {
  const prevDocument = globalThis.document;
  const closeListeners = [];
  const p = { textContent: '' };
  const cancelBtn = { onclick: null };
  const confirmBtn = { onclick: null };
  const dialog = {
    open: false,
    showModal() { this.open = true; },
    close() {
      if (!this.open) return;
      this.open = false;
      for (const fn of closeListeners) fn();
    },
    addEventListener(type, fn) { if (type === 'close') closeListeners.push(fn); },
    querySelector(sel) {
      if (sel === 'p') return p;
      if (sel === '[data-cancel]') return cancelBtn;
      if (sel === '[data-confirm]') return confirmBtn;
      return null;
    },
  };
  globalThis.document = { querySelector: (sel) => (sel === '#confirm-clear' ? dialog : null) };

  try {
    const player = { id: 'me', role: 'PLAYER' };
    const tokens = [demoSelection()[0]];
    let currentGroup = summarize(tokens, 1, player);
    const announcements = [];
    const announce = (text, opts = {}) => announcements.push({ text, ...opts });

    // 1. Overlapping batches: earlier slow batch fails after newer batch finishes;
    // failure must still be reported without wiping newer batch's Undo button.
    let failSlow;
    let mode = 'slow-fail';
    let submitCalls = 0;
    const panel = batchPanel(
      () => currentGroup,
      (change) => {
        submitCalls++;
        if (mode === 'slow-fail') return new Promise((_, reject) => { failSlow = reject; });
        if (mode === 'fail-undo') return Promise.reject(new Error('temporary offline'));
        return Promise.resolve({ key: 'ok-key', affected: [{ id: change.id ?? 'poisoned' }] });
      },
      announce,
    );

    const slowBatch = panel.change({ kind: 'set', id: 'blinded', enabled: true });
    mode = 'ok';
    await panel.change({ kind: 'set', id: 'charmed', enabled: true });
    assert.equal(announcements.at(-1).undoLabel, 'เลิกทำ (Undo)');

    failSlow(new Error('timeout'));
    await slowBatch;
    assert.equal(announcements.at(-1).tone, 'error');
    assert.match(announcements.at(-1).text, /ก่อนหน้าข้าม 1/);
    assert.equal(announcements.at(-1).undoLabel, 'เลิกทำ (Undo)');

    // 1b. A subsequent clean batch C must NOT re-report the already-announced failure from A.
    mode = 'ok';
    await panel.change({ kind: 'set', id: 'frightened', enabled: true });
    assert.equal(announcements.at(-1).tone, 'info');
    assert.doesNotMatch(announcements.at(-1).text, /ก่อนหน้าข้าม/);

    // 1c. If earlier batch fails WHILE a newer batch is still in flight, the newer
    // batch preserves the skipped count so its completion banner cannot silence it.
    let failFirst;
    let resolveSecond;
    let stage = 'first';
    const panelOverlap = batchPanel(
      () => currentGroup,
      () => {
        if (stage === 'first') return new Promise((_, reject) => { failFirst = reject; });
        return new Promise((resolve) => { resolveSecond = resolve; });
      },
      announce,
    );
    const firstInFlight = panelOverlap.change({ kind: 'set', id: 'blinded', enabled: true });
    stage = 'second';
    const secondInFlight = panelOverlap.change({ kind: 'set', id: 'charmed', enabled: true });
    failFirst(new Error('earlier failed'));
    await firstInFlight;
    resolveSecond({ key: 'second-ok', affected: [{ id: 'charmed' }] });
    await secondInFlight;
    assert.equal(announcements.at(-1).tone, 'error');
    assert.match(announcements.at(-1).text, /แก้ไข 1 รายการ/);
    assert.match(announcements.at(-1).text, /ก่อนหน้าข้าม 1/);

    // 2. Undo failure preserves reversal tasks so retrying undo succeeds.
    mode = 'fail-undo';
    await panel.undo();
    assert.equal(announcements.at(-1).tone, 'error');
    assert.equal(announcements.at(-1).undoLabel, 'เลิกทำ (Undo)');

    mode = 'ok';
    await panel.undo();
    assert.equal(announcements.at(-1).tone, 'info');
    assert.match(announcements.at(-1).text, /ย้อนกลับ 1 รายการ/);

    // 3. confirm-clear dialog syncs with group changes and clears pendingClear on close.
    panel.change({ kind: 'clear' });
    assert.equal(dialog.open, true);
    assert.match(p.textContent, /1 สถานะ/);

    // Group update refreshes text while dialog is open, then empty group closes it.
    panel.sync({ ...currentGroup, total: 3, affected: 2 });
    assert.equal(dialog.open, true);
    assert.match(p.textContent, /3 สถานะจาก 2 โทเคน/);

    panel.sync({ ...currentGroup, total: 0, affected: 0 });
    assert.equal(dialog.open, false);

    // Re-open and cancel clears pendingClear via close event so confirm is a no-op.
    panel.change({ kind: 'clear' });
    assert.equal(dialog.open, true);
    cancelBtn.onclick();
    assert.equal(dialog.open, false);
    const beforeStaleConfirm = submitCalls;
    confirmBtn.onclick();
    assert.equal(submitCalls, beforeStaleConfirm);
  } finally {
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
});
