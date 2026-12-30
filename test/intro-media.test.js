import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as flush } from 'node:timers/promises';
import { createIntroMedia, warmupList } from '../src/intro-media.js';
import { effectArt } from '../src/status-effects.js';

const prefs = { effectMode: 'animated', effectQuality: 'high', pinned: ['dead', 'concentration'] };

test('idle preparation prioritizes pins and filters disabled, still and data-saving cases', () => {
  const list = warmupList({ ...prefs, effectOverrides: { dead:'off', stunned:'static' } });
  assert.equal(list[0], effectArt('concentration', 'high'));
  assert.ok(list.length > 0 && list.length <= 4);
  assert.ok(list.every(art => art.pixels === 1024 && !/dead|stunned/.test(art.intro)));
  for (const effectMode of ['off', 'static']) assert.deepEqual(warmupList({ ...prefs, effectMode }), []);
  assert.deepEqual(warmupList(prefs, { saveData: true }), []);
  assert.deepEqual(warmupList(prefs, { effectiveType: '2g' }), []);
});

test('idle preparation waits for foreground work, loads in order and stops on scene exit', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.window = { fetch() {}, FileReader: class {} };
  globalThis.document = { hidden: false };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });
  const reads = [];
  const media = createIntroMedia((url, signal, priority) => {
    const read = { ...Promise.withResolvers(), url, signal, priority };
    reads.push(read);
    return read.promise;
  });
  const active = media.acquire(effectArt('radiant-soul', 'high'));
  media.warm(prefs);
  t.mock.timers.tick(1500);
  assert.equal(reads.length, 1);
  reads[0].resolve('active');
  await active.done;
  t.mock.timers.tick(1000);
  assert.equal(reads.length, 2);
  assert.equal(reads[1].url, effectArt('dead', 'high').intro);
  assert.equal(reads[1].priority, 'low');
  reads[1].resolve('pinned');
  await flush();
  t.mock.timers.tick(500);
  assert.equal(reads.length, 4); // Both layers of the next pin, Concentration.
  media.warm(null);
  for (const read of reads.slice(2)) {
    assert.equal(read.signal.aborted, true);
    read.resolve('late');
  }
  await flush();
  t.mock.timers.tick(5000);
  assert.equal(reads.length, 4);
});

test('idle and foreground users share each download, including both Concentration layers', async () => {
  const reads = [];
  const media = createIntroMedia(async (url, signal) => {
    reads.push({url, signal});
    return 'loaded-' + url;
  });
  const art = effectArt('concentration', 'ultra');
  const speculative = media.acquire(art, true);
  const active = media.acquire(art);
  speculative.release();
  assert.deepEqual(await active.done, ['loaded-' + art.intro, 'loaded-' + art.underlay.intro]);
  assert.equal(reads.length, 2);
  assert.ok(reads.every(r => !r.signal.aborted));
  active.release();
  assert.deepEqual(await media.acquire(art).done, await active.done);
  assert.equal(reads.length, 2);
  await media.acquire(effectArt('concentration', 'performance')).done;
  assert.equal(reads.length, 4);
});

test('only the last user cancels a pending download and a stale result cannot replace a new one', async () => {
  const reads = [];
  const media = createIntroMedia((url, signal) => {
    const read = { ...Promise.withResolvers(), signal };
    reads.push(read);
    return read.promise;
  });
  const art = effectArt('stunned', 'high');
  const a = media.acquire(art);
  const b = media.acquire(art);
  a.release();
  assert.equal(reads[0].signal.aborted, false);
  b.release();
  assert.equal(reads[0].signal.aborted, true);
  const c = media.acquire(art);
  reads[1].resolve('new');
  await c.done;
  reads[0].resolve('old');
  await a.done;
  assert.deepEqual(await media.acquire(art).done, ['new']);
});

test('failed requests release the slot and fall back to normal URLs without poisoning the cache', async () => {
  let attempts = 0;
  const media = createIntroMedia(async () => {
    if (!attempts++) throw new Error('offline');
    return 'recovered';
  });
  const art = effectArt('stunned', 'high');
  assert.equal(await media.acquire(art).done, null);
  assert.deepEqual(await media.acquire(art).done, ['recovered']);
});
