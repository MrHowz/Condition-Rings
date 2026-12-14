import test from 'node:test';
import assert from 'node:assert/strict';
import { traceAlpha, tintMarker, tintCache, TINT_ID } from '../src/poison-tint.js';
import { STATUS_KEY } from '../src/model.js';
import { effectMarkers } from '../src/marker-layout.js';

function trace(rows) {
  const pixels = new Uint8Array(rows.length ** 2 * 4);
  rows.join('').split('').forEach((cell, i) => { pixels[4*i+3] = cell === '#' ? 255 : 0; });
  return traceAlpha(pixels, rows.length);
}

test('alpha contours close separately around holes and diagonal islands', () => {
  assert.equal(trace(['..', '..']), null);
  const mask = trace(['###..', '#.#..', '###..', '...#.', '....#']);
  assert.equal(mask.filter(([op]) => op === 0).length, 4);
  assert.equal(mask.filter(([op]) => op === 5).length, 4);
  for (const [,x,y] of mask.filter(([op]) => op !== 5)) {
    assert.ok(Math.abs(x) <= 2.5 && Math.abs(y) <= 2.5);
  }
});

test('one decode per active image, stale completion cannot reapply removed poison', async () => {
  let refreshes = 0;
  const pending = [];
  const cache = tintCache(() => refreshes++, () => new Promise(resolve => pending.push(resolve)));
  assert.equal(cache.get('a'), null);
  assert.equal(cache.get('a'), null);
  assert.equal(pending.length, 1);
  cache.retain(new Set());
  cache.get('a');
  pending[0]([[5]]);
  await Promise.resolve();
  assert.equal(refreshes, 0);
  const next = trace(['#']);
  pending[1](next);
  await Promise.resolve();
  assert.equal(refreshes, 1);
  assert.equal(cache.get('a'), next);
});

test('unreadable images never receive a rectangular substitute', async () => {
  let refreshed = false;
  const cache = tintCache(() => { refreshed = true; }, async () => { throw Error('CORS'); });
  cache.get('denied');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cache.get('denied'), null);
  assert.equal(refreshed, false);
});

test('tint follows flipped, rotated and offset art between wings and poison mist', () => {
  const token = {
    id: 'vael', position: {x: 40, y: 70}, scale: {x: -2, y: 1}, rotation: 90,
    grid: {offset: {x: 100, y: 50}, dpi: 200}, image: {width: 400, height: 200},
    visible: true, zIndex: 12, metadata: {[STATUS_KEY]: [{id: 'poisoned'}, {id: 'radiant-soul'}]},
  };
  const tint = tintMarker(token, 100, trace(['#']));
  const [wings, fog] = effectMarkers(token, 100, () => true);
  assert.equal(tint.status.id, TINT_ID);
  assert.deepEqual(tint.position, fog.position);
  assert.deepEqual(tint.scale, {x: -400/256, y: 100/256});
  assert.equal(tint.rotation, 90);
  assert.equal(wings.layer, 'PROP');
  assert.ok(tint.zIndex < fog.zIndex);
  assert.equal(fog.effect.intro, true);
  assert.equal(effectMarkers(token, 100, () => false)[1].effect.intro, false);
  assert.equal(effectMarkers(token, 100, () => true, 'static')[1].effect.staticOnly, true);
  assert.equal(effectMarkers(token, 100, () => true, 'animated', undefined, {poisoned:'off'}).length, 1);
});
