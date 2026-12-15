import test from 'node:test';
import assert from 'node:assert/strict';
import { tintCache, traceAlpha } from '../src/poison-tint.js';
import { rimCache } from '../src/paralyzed-rim.js';
import { settingsPage } from '../src/settings.js';

function sampleCommands() {
  const pixels = new Uint8Array(4);
  pixels[3] = 255;
  return traceAlpha(pixels, 1);
}

test('abandoned portrait reads cannot block a new scene or overwrite its cache', async () => {
  const started = [], refreshed = [];
  let finish;
  const cache = rimCache(url => refreshed.push(url), url => {
    started.push(url);
    if (url === 'old') return new Promise(resolve => { finish = resolve; });
    return Promise.resolve(sampleCommands());
  }, { concurrency: 1 });
  cache.get('old');
  cache.get('obsolete');
  cache.retain(new Set());
  cache.get('new');
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.deepEqual(started, ['old', 'new']);
  finish(sampleCommands());
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(refreshed, ['new']);
});

test('a stalled tint read releases its slot even without a retry policy', async () => {
  const cache = tintCache(() => {}, url => url === 'slow'
    ? new Promise(() => {}) : Promise.resolve(sampleCommands()), { concurrency: 1, timeoutMs: 5 });
  cache.get('slow');
  cache.get('next');
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.deepEqual(cache.get('next'), sampleCommands());
});

test('tintCache retains completed entries up to maxCompleted LRU and cancels pending ones', async () => {
  const pending = new Map();
  let reads = 0;
  let refreshes = 0;
  const cache = tintCache(
    () => refreshes++,
    (url) => new Promise((resolve) => {
      reads++;
      pending.set(url, resolve);
    }),
    { maxCompleted: 2 },
  );

  const cmdA = sampleCommands();
  const cmdB = sampleCommands();
  const cmdC = sampleCommands();

  assert.equal(cache.get('a'), null);
  assert.equal(cache.get('b'), null);
  assert.equal(cache.get('c'), null);
  assert.equal(cache.get('d'), null);
  assert.equal(reads, 4);

  pending.get('a')(cmdA);
  pending.get('b')(cmdB);
  pending.get('c')(cmdC);
  await Promise.resolve();
  assert.equal(refreshes, 3);

  // Touch 'a' so LRU order becomes b (oldest), c, a (newest). 'd' is still pending.
  assert.equal(cache.get('a'), cmdA);

  cache.retain(new Set());

  // Pending 'd' must be cancelled immediately so a late resolve cannot populate or refresh.
  pending.get('d')(sampleCommands());
  await Promise.resolve();
  assert.equal(refreshes, 3);

  // 'a' and 'c' survive in LRU without re-decoding; 'b' was evicted.
  assert.equal(cache.get('a'), cmdA);
  assert.equal(cache.get('c'), cmdC);
  assert.equal(reads, 4);

  assert.equal(cache.get('b'), null);
  assert.equal(reads, 5);
});

test('tintCache bounds concurrent decodes and skips queued items cancelled by retain()', async () => {
  const resolvers = new Map();
  const started = [];
  let active = 0;
  let maxActive = 0;
  let refreshes = 0;

  const cache = tintCache(
    () => refreshes++,
    (url) => {
      started.push(url);
      active++;
      maxActive = Math.max(maxActive, active);
      return new Promise((resolve) => {
        resolvers.set(url, (val) => {
          active--;
          resolve(val);
        });
      });
    },
    { concurrency: 2, maxCompleted: 8 },
  );

  cache.get('u1');
  cache.get('u2');
  cache.get('u3');
  cache.get('u4');

  assert.deepEqual(started, ['u1', 'u2']);
  assert.equal(maxActive, 2);

  // Cancel queued 'u3' before it ever starts.
  cache.retain(new Set(['u1', 'u2', 'u4']));

  const cmd = sampleCommands();
  resolvers.get('u1')(cmd);
  await new Promise((resolve) => setTimeout(resolve, 20));

  // 'u3' was skipped; 'u4' started once a slot opened.
  assert.deepEqual(started, ['u1', 'u2', 'u4']);
  assert.equal(maxActive, 2);

  resolvers.get('u2')(cmd);
  resolvers.get('u4')(cmd);
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.equal(refreshes, 3);
  assert.equal(cache.get('u4'), cmd);
});

test('rimCache forwards maxCompleted and concurrency options cleanly', async () => {
  let reads = 0;
  let refreshes = 0;
  const sample = [[0, 0, 0], [1, 10, 0], [5]];
  const cache = rimCache(
    () => refreshes++,
    async () => {
      reads++;
      return sample;
    },
    { maxCompleted: 2, concurrency: 1 },
  );

  assert.equal(cache.get('r1'), null);
  assert.equal(cache.get('r2'), null);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(reads, 2);
  assert.equal(refreshes, 2);

  // Survives scene switch via LRU.
  cache.retain(new Set());
  assert.equal(cache.get('r1'), sample);
  assert.equal(cache.get('r2'), sample);
  assert.equal(reads, 2);
});

test('settingsPage defers all badge images with data-src lazy loading', () => {
  const prevWindow = globalThis.window;
  globalThis.window = { location: { origin: 'https://example.test' } };
  try {
    const html = settingsPage();
    const imgs = html.match(/<img\b[^>]*>/g) ?? [];
    assert.ok(imgs.length >= 10, 'expected settings badge images');
    for (const tag of imgs) {
      assert.match(tag, /\bdata-src="/, `expected lazy data-src on ${tag}`);
      assert.doesNotMatch(tag, /\ssrc="/, `unexpected eager src on ${tag}`);
    }
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});

test('tintCache aborts in-flight AbortSignal on retain() cancellation and timeout', async () => {
  const signals = new Map();
  const cache = tintCache(() => {}, (url, signal) => {
    signals.set(url, signal);
    return new Promise(() => {});
  }, { concurrency: 2, timeoutMs: 25 });

  cache.get('cancel-me');
  cache.get('time-me-out');
  assert.equal(signals.get('cancel-me')?.aborted, false);
  assert.equal(signals.get('time-me-out')?.aborted, false);

  cache.retain(new Set(['time-me-out']));
  assert.equal(signals.get('cancel-me')?.aborted, true);
  assert.equal(signals.get('time-me-out')?.aborted, false);

  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(signals.get('time-me-out')?.aborted, true);
  assert.equal(cache.isFailed('time-me-out'), true);
});
