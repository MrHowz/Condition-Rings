import test from 'node:test';
import assert from 'node:assert/strict';
import { ICON_KEY, defaults, iconSettings, saveRoomIcons, watchRoomIcons } from '../src/room-icons.js';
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

test('GM-only partial updates are scoped to one room and skip outdated snapshots', async () => {
  const writes = [];
  let role = 'PLAYER';
  const room = { id: 'A', getMetadata: async () => ({ other: 'untouched' }), setMetadata: async patch => writes.push(patch) };
  const obr = { room, player: { getRole: async () => role } };
  const next = { ...defaults, size: 28 };
  await assert.rejects(saveRoomIcons(obr, 'A', defaults, next));
  role = 'GM';
  await assert.rejects(saveRoomIcons(obr, 'B', defaults, next));
  assert.equal((await saveRoomIcons(obr, 'A', next, defaults)).conflict, true);
  assert.equal(writes.length, 0);
  await saveRoomIcons(obr, 'A', defaults, next);
  assert.deepEqual(writes, [{ [ICON_KEY]: next }]);
  room.getMetadata = async () => ({ [ICON_KEY]: next });
  await saveRoomIcons(obr, 'A', next, defaults);
  assert.deepEqual(writes[1], { [ICON_KEY]: defaults });
});

test('late room reads and unrelated metadata events cannot revert a newer change', async () => {
  let emit;
  const received = [];
  const next = { ...defaults, gap: 20 };
  const room = {
    onMetadataChange(fn) { emit = fn; },
    async getMetadata() { emit({ [ICON_KEY]: next }); return {}; },
  };
  await watchRoomIcons(room, layout => received.push(layout));
  emit({ [ICON_KEY]: next, other: true });
  emit({});
  assert.deepEqual(received, [next, defaults]);
});

test('a failed initial room read retries and receives a later snapshot', async () => {
  let calls = 0;
  const received = [];
  const room = {
    onMetadataChange() {},
    async getMetadata() {
      if (++calls === 1) throw Error('temporary failure');
      return { [ICON_KEY]: { size: 28 } };
    },
  };
  await watchRoomIcons(room, layout => received.push(layout));
  assert.equal(calls, 2);
  assert.deepEqual(received, [{ ...defaults, size: 28 }]);
});
