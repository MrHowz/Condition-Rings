import test from 'node:test';
import assert from 'node:assert/strict';
import { ICON_CHANNEL, defaults, iconKey, iconSettings, readIcons, saveIcons, sameLayout } from '../src/room-icons.js';
import { ringLayout, writeStatus } from '../src/model.js';
import { tokenMarkers } from '../src/marker-layout.js';
import { panelSize } from '../src/panel-layout.js';

test('settings fit the current screen and malformed room values are bounded', () => {
  assert.deepEqual(panelSize('settings', 800, 900), { width: 380, height: 620 });
  assert.deepEqual(panelSize('settings', 300, 400), { width: 284, height: 384 });
  assert.deepEqual(iconSettings(), defaults);
  assert.deepEqual(iconSettings({ size: '100', distance: NaN, gap: Infinity, start: 360 }), defaults);
  assert.deepEqual(iconSettings({ size: 0, gap: -1, distance: 120, start: 90 }),
    { size: 12, gap: 0, distance: 100, start: 90 });
});

test('default locations retain the old origin, angular pitch and 19% size', () => {
  const circle = { x: 0, y: 0, width: 200, height: 200, size: 38 };
  for (const n of [1, 4, 22, 30]) {
    const step = 2 * Math.PI / Math.max(22, n);
    const radius = Math.max(100 + 38 * 0.56, n > 1 ? 38 * 0.91 / (2 * Math.sin(step / 2)) : 0);
    ringLayout(circle, n).forEach(({ x, y }, i) => {
      const angle = -3 * Math.PI / 4 - step * i;
      assert.ok(Math.abs(x - radius * Math.cos(angle)) < 1e-8);
      assert.ok(Math.abs(y - radius * Math.sin(angle)) < 1e-8);
    });
  }
});

test('position, spacing and distance are independent on a sparse ring', () => {
  const circle = { x: 0, y: 0, width: 100, height: 100, size: 19 };
  const ring = settings => ringLayout(circle, 3, { ...defaults, ...settings });
  const right = ring({ start: 90 });
  assert.equal(right[0].y, 0);
  assert.ok(right[0].x > 50);
  assert.ok(ring({ start: 90, distance: 50 })[0].x > right[0].x);
  const wide = ring({ start: 90, gap: 40 });
  assert.ok(Math.abs(wide[0].x - right[0].x) < 0.1);
  assert.ok(wide[1].y < right[1].y);
});

test('dense and rotated rings maintain minimum adjacent artwork spacing including the final gap', () => {
  for (const width of [60, 150, 450]) {
    for (const size of [12, 19, 36]) {
      for (const gap of [0, 5, 60]) {
        const layout = { ...defaults, size, gap };
        const circle = { x: 15, y: 4, width, height: width * 1.6, rotation: 0.88, size: width * size / 100 };
        for (const count of [2, 6, 12, 22, 40, 78]) {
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
    assert.equal(tokenMarkers(token, 150)[0].size, 19);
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
});
