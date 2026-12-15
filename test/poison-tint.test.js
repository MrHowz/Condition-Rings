import test from 'node:test';
import assert from 'node:assert/strict';
import {
  traceAlpha, tintMarker, tintCache, readOutline, PermanentMediaError, TINT_ID,
} from '../src/poison-tint.js';
import { fearMarkers } from '../src/fear-tint.js';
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

test('tintCache negative-caches permanent CORS/untraceable failures and caps transient retries', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const calls = { cors: 0, perm: 0, flaky: 0 };
  const cache = tintCache(() => {}, async (url) => {
    calls[url]++;
    if (url === 'cors') {
      const err = new Error('Tainted canvas');
      err.name = 'SecurityError';
      throw err;
    }
    if (url === 'perm') throw new PermanentMediaError('empty alpha');
    throw new Error('offline');
  }, { delays: [100, 200, 400, 800, 60000] });

  cache.get('cors');
  cache.get('perm');
  cache.get('flaky');
  await flush();

  // Permanent failures stop immediately and report isFailed(url) === true.
  assert.equal(calls.cors, 1);
  assert.equal(calls.perm, 1);
  assert.equal(cache.isFailed('cors'), true);
  assert.equal(cache.isFailed('perm'), true);

  // Transient error retries up to default maxRetries (4 retries = 5 total attempts), then stops permanently.
  assert.equal(calls.flaky, 1);
  assert.equal(cache.isFailed('flaky'), false);
  for (const delay of [100, 200, 400, 800]) {
    t.mock.timers.tick(delay);
    await flush();
  }
  assert.equal(calls.flaky, 5);
  assert.equal(cache.isFailed('flaky'), true);

  // No further retry loops after reaching maxRetries or permanent failure.
  t.mock.timers.tick(180000);
  await flush();
  assert.deepEqual(calls, { cors: 1, perm: 1, flaky: 5 });

  // Evicting via retain() clears negative-cache state.
  cache.retain(new Set());
  assert.equal(cache.isFailed('cors'), false);
  assert.equal(cache.isFailed('flaky'), false);
});

test('readOutline respects AbortSignal, uses willReadFrequently, resets canvas and flags empty alpha', async () => {
  const prevImage = globalThis.Image;
  const prevDocument = globalThis.document;
  const events = [];
  const createdCanvases = [];
  let imageMode = 'empty';
  let decodeResolve;

  globalThis.Image = class MockImage {
    constructor() {
      this.naturalWidth = 64;
      this.naturalHeight = 64;
      this._src = '';
    }
    set src(val) {
      this._src = val;
      events.push(['src', val]);
    }
    get src() { return this._src; }
    decode() {
      if (imageMode === 'hang') {
        return new Promise((resolve) => { decodeResolve = resolve; });
      }
      return Promise.resolve();
    }
  };
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      const canvas = {
        width: 0,
        height: 0,
        getContext(type, opts) {
          events.push(['getContext', type, opts]);
          return {
            drawImage() { events.push(['drawImage']); },
            getImageData(x, y, w, h) {
              events.push(['getImageData']);
              return { data: new Uint8Array(w * h * 4) };
            },
          };
        },
      };
      createdCanvases.push(canvas);
      return canvas;
    },
  };

  try {
    await assert.rejects(() => readOutline('https://example.test/empty.png'), (err) => err?.permanent === true);
    assert.equal(createdCanvases[0].width, 0);
    assert.equal(createdCanvases[0].height, 0);
    assert.deepEqual(
      events.find(([kind]) => kind === 'getContext'),
      ['getContext', '2d', { willReadFrequently: true }],
    );

    // Abort while decoding cancels image.src and skips getImageData completely.
    events.length = 0;
    imageMode = 'hang';
    const controller = new AbortController();
    const reading = readOutline('https://example.test/slow.png', controller.signal);
    controller.abort();
    decodeResolve();
    const res = await reading;
    assert.equal(res, null);
    assert.ok(events.some(([k, v]) => k === 'src' && v === ''));
    assert.equal(events.some(([k]) => k === 'getImageData'), false);
  } finally {
    if (prevImage === undefined) delete globalThis.Image; else globalThis.Image = prevImage;
    if (prevDocument === undefined) delete globalThis.document; else globalThis.document = prevDocument;
  }
});

test('tintMarker and fearMarkers guard against non-finite rotation and zIndex', () => {
  const token = {
    id: 'broken', position: { x: 10, y: 20 }, scale: { x: 1, y: 1 },
    rotation: Number.NaN, zIndex: undefined,
    grid: { offset: { x: 50, y: 50 }, dpi: 100 }, image: { width: 100, height: 100 },
    visible: true,
  };
  const tint = tintMarker(token, 100, trace(['#']));
  assert.equal(tint.rotation, 0);
  assert.equal(tint.zIndex, 9);

  const fear = fearMarkers(token, 100, trace(['#']));
  assert.equal(fear.length, 2);
  for (const layer of fear) {
    assert.equal(layer.rotation, 0);
    assert.equal(Number.isFinite(layer.zIndex), true);
  }
  assert.equal(fear[0].zIndex, 3);
  assert.equal(fear[1].zIndex, 4);
});
