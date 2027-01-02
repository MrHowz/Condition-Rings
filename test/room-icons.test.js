import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ICON_CHANNEL, defaults, iconKey, iconSettings, readIcons, readIconsState, saveIcons, sameLayout,
} from '../src/room-icons.js';
import { iconControls } from '../src/settings.js';
import { ringLayout, writeStatus } from '../src/model.js';
import { tokenMarkers } from '../src/marker-layout.js';
import { panelSize } from '../src/panel-layout.js';
import { conditions } from '../src/conditions.js';

test('settings fit the current screen and malformed room values are bounded', () => {
  assert.deepEqual(panelSize('settings', 800, 900), { width: 380, height: 620 });
  assert.deepEqual(panelSize('settings', 300, 400), { width: 284, height: 384 });
  assert.deepEqual(iconSettings(), defaults);
  assert.deepEqual(iconSettings({ size: '100', distance: NaN, gap: Infinity, start: 360 }), defaults);
  assert.deepEqual(iconSettings({ size: 0, gap: -1, distance: 120, start: 90 }),
    { size: 12, gap: 0, distance: 100, start: 90 });
});

test('default locations use 20% size, 5% gap, 5% distance, and top-left start', () => {
  assert.deepEqual(defaults, { size: 20, gap: 5, distance: 5, start: 315 });
  const circle = { x: 0, y: 0, width: 200, height: 200, size: 40 };
  const diameter = 200 + 2 * 40 * 0.55;
  for (const n of [1, 4, 22, 30]) {
    const step = Math.min(2 * Math.PI / n, 2 * Math.asin((40 * 0.91) / diameter));
    const radius = Math.max(100 + 40 * 0.55, n > 1 ? 40 * 0.91 / (2 * Math.sin(step / 2)) : 0);
    ringLayout(circle, n).forEach(({ x, y }, i) => {
      const angle = -3 * Math.PI / 4 - step * i;
      assert.ok(Math.abs(x - radius * Math.cos(angle)) < 1e-8);
      assert.ok(Math.abs(y - radius * Math.sin(angle)) < 1e-8);
    });
  }
});

test('position, spacing and distance are independent on a sparse ring', () => {
  const circle = { x: 0, y: 0, width: 100, height: 100, size: 20 };
  const ring = settings => ringLayout(circle, 3, { ...defaults, ...settings });
  const right = ring({ start: 90 });
  assert.equal(right[0].y, 0);
  assert.ok(right[0].x > 50);
  assert.ok(ring({ start: 90, distance: 6 })[0].x > right[0].x);
  assert.ok(ring({ start: 90, distance: 50 })[0].x > right[0].x);
  const wide = ring({ start: 90, gap: 40 });
  assert.ok(Math.abs(wide[0].x - right[0].x) < 0.1);
  assert.ok(wide[1].y < right[1].y);
});

test('dense and rotated rings maintain minimum adjacent artwork spacing including the final gap', () => {
  for (const width of [60, 150, 450]) {
    for (const size of [12, 20, 36]) {
      for (const gap of [0, 5, 60]) {
        const layout = { ...defaults, size, gap };
        const circle = { x: 15, y: 4, width, height: width * 1.6, rotation: 0.88, size: width * size / 100 };
        for (const count of [2, 6, 12, 22, 40, conditions.length]) {
          const points = ringLayout(circle, count, layout);
          points.forEach((p, i) => {
            const next = points[(i + 1) % count];
            assert.ok(Math.hypot(p.x - next.x, p.y - next.y) >= circle.size * (86 + gap) / 100 - 1e-7);
          });
        }
      }
    }
  }
});

test('character and mount badges scale with the shorter token edge', () => {
  for (const layer of ['CHARACTER', 'MOUNT']) {
    const token = { id: 't', type: 'IMAGE', layer, metadata: {}, zIndex: 10, visible: true,
      grid: { dpi: 150 }, scale: { x: -2, y: 1 }, image: { width: 150, height: 100 } };
    writeStatus(token, 'hex', true);
    assert.equal(tokenMarkers(token, 150)[0].size, 20);
    assert.equal(tokenMarkers(token, 300, undefined, { ...defaults, size: 30 })[0].size, 60);
  }
});

function memoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
  };
}

test('personal icon settings isolate each player and sanitize saved values', () => {
  const storage = memoryStorage();
  assert.notEqual(iconKey('player-a'), iconKey('player-b'));
  assert.ok(iconKey('player-a').startsWith(ICON_CHANNEL + '/'));
  assert.deepEqual(readIcons('player-a', storage), defaults);

  const savedA = saveIcons('player-a', { size: 28, gap: 15, distance: 12, start: 90 }, storage);
  assert.equal(savedA.persisted, true);
  assert.deepEqual(savedA.layout, { size: 28, gap: 15, distance: 12, start: 90 });
  assert.deepEqual(readIcons('player-a', storage), savedA.layout);
  assert.deepEqual(readIcons('player-b', storage), defaults);

  const savedB = saveIcons('player-b', { size: 99, gap: -5, distance: 40, start: 180 }, storage);
  assert.deepEqual(savedB.layout, { size: 36, gap: 0, distance: 40, start: 180 });
  assert.deepEqual(readIcons('player-a', storage), savedA.layout);
  assert.deepEqual(readIcons('player-b', storage), savedB.layout);
  assert.equal(sameLayout(readIcons('player-a', storage), savedA.layout), true);
});

test('corrupt or blocked storage safely falls back to defaults without throwing', () => {
  const corrupt = memoryStorage({ [iconKey('player-a')]: '{broken-json' });
  assert.deepEqual(readIcons('player-a', corrupt), defaults);

  const blocked = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  assert.deepEqual(readIcons('player-a', blocked), defaults);
  assert.deepEqual(readIcons('player-a', null), defaults);

  const unsaved = saveIcons('player-a', { ...defaults, size: 24 }, blocked);
  assert.equal(unsaved.persisted, false);
  assert.deepEqual(unsaved.layout, { ...defaults, size: 24 });

  const nullSave = saveIcons('player-a', { ...defaults, size: 22 }, null);
  assert.equal(nullSave.persisted, false);
  assert.deepEqual(nullSave.layout, { ...defaults, size: 22 });

  assert.deepEqual(readIconsState('player-a', blocked), { layout: { ...defaults }, readable: false, stored: false });
  assert.deepEqual(readIconsState('player-a', memoryStorage()), { layout: { ...defaults }, readable: true, stored: false });
});

function createMockSettingsPage() {
  const listeners = new Map();
  const makeEl = (extra = {}) => ({
    disabled: false,
    hidden: false,
    value: '',
    textContent: '',
    scrollTop: 0,
    clientWidth: 0,
    clientHeight: 0,
    dataset: {},
    style: {},
    onclick: null,
    addEventListener(type, fn) {
      if (!listeners.has(this)) listeners.set(this, new Map());
      listeners.get(this).set(type, fn);
    },
    dispatch(type, event) {
      listeners.get(this)?.get(type)?.(event);
    },
    querySelectorAll() { return []; },
    ...extra,
  });

  const keys = ['size', 'gap', 'distance', 'start'];
  const inputs = keys.map((key) => makeEl({ id: `layout-${key}`, dataset: { layoutKey: key } }));
  const outputs = new Map(keys.slice(0, 3).map((key) => [`output[for="layout-${key}"]`, makeEl()]));
  const fields = makeEl({
    querySelectorAll(sel) { return sel === '[data-layout-key]' ? inputs : []; },
    querySelector(sel) { return outputs.get(sel) ?? null; },
  });
  const elements = {
    '#room-fields': fields,
    '#layout-message': makeEl(),
    '#layout-save': makeEl(),
    '#layout-reset': makeEl(),
    '#layout-actions': makeEl(),
    '#layout-note': makeEl(),
    '#individual-effects': makeEl({ open: false }),
    '.layout-sample': makeEl(),
    '.settings-body': makeEl(),
  };
  return {
    page: {
      querySelector: (sel) => elements[sel] ?? null,
      querySelectorAll: () => [],
    },
    elements,
    inputs,
    fields,
  };
}

test('iconControls preserves unsaved-to-storage layout across show() when localStorage is blocked and supports sync()', async () => {
  const blocked = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  const broadcasts = [];
  const obr = {
    isAvailable: true,
    player: { id: 'player-1' },
    broadcast: {
      async sendMessage(channel, data, opts) { broadcasts.push({ channel, data, opts }); },
    },
  };
  const changes = [];
  const { page, elements, inputs, fields } = createMockSettingsPage();
  const ctrl = iconControls(page, obr, (layout) => changes.push(layout), blocked);

  // Host sync arriving before connect must not be clobbered by defaults under blocked storage.
  ctrl.sync({ size: 26, gap: 10, distance: 12, start: 90 });
  ctrl.connect();
  assert.equal(inputs[0].value, '26');
  assert.equal(elements['#layout-reset'].disabled, false);

  // User edits size to 30 and saves under blocked storage (persisted === false).
  inputs[0].value = '30';
  fields.dispatch('input', { target: inputs[0] });
  assert.equal(elements['#layout-save'].disabled, false);
  await elements['#layout-save'].onclick();
  assert.equal(broadcasts.length, 1);
  assert.equal(broadcasts[0].channel, ICON_CHANNEL);
  assert.equal(broadcasts[0].data.layout.size, 30);
  assert.match(elements['#layout-message'].textContent, /ใช้ชั่วคราว/);

  // Re-opening settings via show() must keep size=30 and leave Reset enabled.
  ctrl.show();
  assert.equal(inputs[0].value, '30');
  assert.equal(elements['#layout-reset'].disabled, false);
  assert.equal(elements['#layout-save'].disabled, true);

  // Syncing from UI_SYNC_CHANNEL updates saved/draft when user is not editing.
  ctrl.sync({ size: 24, gap: 8, distance: 14, start: 180 });
  assert.equal(inputs[0].value, '24');
  assert.equal(changes.at(-1).size, 24);
});
