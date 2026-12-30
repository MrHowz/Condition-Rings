import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { setImmediate as flush, setTimeout as wait } from 'node:timers/promises';
import { MARKER_CONDITION_KEY, STATUS_KEY } from '../src/constants.js';

// Stand in for the SDK at the module boundary. Run the actual background
// listeners and renderer, controlling the order of scene and local responses.
const noop = () => {};
const local = new Map();
const events = {};
export default {
  onReady: callback => callback(),
  broadcast: { onMessage: noop },
  contextMenu: { create: async () => {} },
  player: {
    id: 'me', getConnectionId: async () => 'connection', getRole: async () => 'PLAYER',
    getSelection: async () => [], onChange: noop,
  },
  scene: {
    isReady: async () => true,
    onReadyChange: fn => { events.ready = fn; },
    grid: { getDpi: async () => 150, onChange: noop },
    items: {
      getItems: async () => [token()],
      onChange: fn => { events.items = fn; },
    },
    local: {
      getItems: () => events.read.promise,
      async addItems(items) {
        events.adding.resolve();
        await events.allowAdd.promise;
        events.beforeAdd?.(items);
        for (const item of items) local.set(item.id, item);
        events.added.resolve();
        events.onWrite?.(items);
      },
      async updateItems(items, change) {
        const drafts = structuredClone(items);
        change(drafts);
        for (const item of drafts) local.set(item.id, item);
        events.onWrite?.(drafts);
      },
      async deleteItems(ids) {
        for (const id of ids) local.delete(id);
        events.removed.resolve();
      },
    },
  },
};

export function buildImage(image, grid) {
  const item = { type: 'IMAGE', image, grid };
  return new Proxy({ build: () => item }, {
    get(target, key, builder) {
      return target[key] ?? (value => { item[key] = value; return builder; });
    },
  });
}
export const buildPath = () => assert.fail('No paths expected');

function token(...ids) {
  return {
    id: 'token', layer: 'CHARACTER', visible: true, type: 'IMAGE',
    grid: { dpi: 150 }, image: { width: 150, height: 150 }, scale: { x: 1, y: 1 },
    position: { x: 0, y: 0 }, metadata: { [STATUS_KEY]: ids.map(id => ({ id })) },
  };
}

function reset() {
  local.clear();
  events.beforeAdd = undefined;
  events.onWrite = undefined;
  for (const key of ['read', 'adding', 'allowAdd', 'added', 'removed']) {
    events[key] = Promise.withResolvers();
  }
}

test('scene load and local badge writes reconcile the latest full snapshot', { timeout: 8000 }, async t => {
  globalThis.window = { location: { origin: 'https://example.org' }, addEventListener: noop };
  globalThis.document = { addEventListener: noop };
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: null });
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (name === '@owlbear-rodeo/sdk') return { shortCircuit: true, url: import.meta.url };
      return next(name, context);
    },
  });
  t.after(() => {
    hooks.deregister();
    delete globalThis.window;
    delete globalThis.document;
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else delete globalThis.localStorage;
  });
  reset();
  await import('../src/background.js');
  await flush();

  await t.test('quality switches preserve the displayed size and center of both concentration layers', async () => {
    const { effectMarkers, markerItem, markerChanges } = await import('../src/map-markers.js');
    const layers = effectMarkers(token('concentration'), 150);
    assert.equal(layers.length, 2);
    for (const marker of layers) {
      marker.effect.quality = 'performance';
      const item = await markerItem(marker);
      assert.equal(item.image.width, 512);
      for (const [quality, pixels] of [['high', 1024], ['ultra', 1536]]) {
        marker.effect.quality = quality;
        const changes = markerChanges(item, marker);
        assert.equal(changes.image.width, pixels);
        assert.ok(changes.image.url.includes(`/effects/${pixels}/concentration-`));
        const displayedSize = changes.image.width * marker.sceneDpi / changes.grid.dpi;
        assert.ok(Math.abs(displayedSize - marker.size) < 1e-9);
        assert.deepEqual(changes.grid.offset, { x: pixels / 2, y: pixels / 2 });
        assert.equal(changes.position, undefined);
      }
    }
  });

  await t.test('a newer change during loading wins over the initial read', async () => {
    events.items([token('deafened')]);
    events.items([token('prone')]);
    events.read.resolve([]);
    events.allowAdd.resolve();
    await events.added.promise;
    assert.deepEqual([...local.values()].map(i => i.metadata[MARKER_CONDITION_KEY]), ['prone']);
    await flush();
  });

  for (const [action, next] of [
    ['remove', [token()]],
    ['hide', [{ ...token('prone'), visible: false }]],
    ['delete', []],
  ]) {
    await t.test(action + ' during add leaves no stale badge', async () => {
      events.ready(false);
      reset();
      events.ready(true);
      events.read.resolve([]);
      await flush();
      events.items([token('prone')]);
      await events.adding.promise;
      events.items(next);
      events.allowAdd.resolve();
      await events.removed.promise;
      assert.equal(local.size, 0);
      await flush();
    });
  }

  const downloads = [];
  window.navigator = { connection: { saveData: true } }; // Only fetch requested intros.
  window.fetch = (url, { signal }) => {
    const request = Promise.withResolvers();
    downloads.push({ url, signal, finish: () => request.resolve({
      ok: true, headers: { get: () => 'video/webm' }, blob: async () => ({ size: 100, url }),
    }) });
    return request.promise;
  };
  window.FileReader = class {
    readAsDataURL(blob) {
      this.result = 'data:video/webm;base64,' + Buffer.from(blob.url).toString('base64');
      this.onload();
    }
  };
  async function begin(id) {
    events.ready(false);
    downloads.length = 0;
    reset();
    events.ready(true);
    events.read.resolve([]);
    events.allowAdd.resolve();
    await flush();
    events.items([token(id)]);
    await events.added.promise;
    await flush();
    assert.deepEqual([...local.values()].map(i => i.metadata[MARKER_CONDITION_KEY]), [id]);
  }

  await t.test('deleting a condition while loading keeps a late intro out of the scene', async () => {
    await begin('stunned');
    assert.equal(downloads.length, 1);
    events.items([token()]);
    await events.removed.promise;
    assert.equal(downloads[0].signal.aborted, true);
    downloads[0].finish();
    await flush();
    assert.equal(local.size, 0);
  });

  await t.test('leaving the scene cancels outstanding preparation', async () => {
    await begin('hexblades-curse');
    events.ready(false);
    assert.equal(downloads[0].signal.aborted, true);
    downloads[0].finish();
    await flush();
    assert.equal(local.size, 1);
  });

  await t.test('a host rejecting embedded video retries the intro with its original URL', async t => {
    await begin('stunned');
    const error = new Error('Unsupported media URL');
    const errors = t.mock.method(console, 'error', noop);
    const retry = Promise.withResolvers();
    events.read = { promise: Promise.resolve([...local.values()]) };
    events.beforeAdd = items => {
      if (items.some(item => item.image.url.startsWith('data:'))) throw error;
    };
    events.onWrite = items => retry.resolve(items);
    downloads[0].finish();
    const [item] = await retry.promise;
    assert.equal(errors.mock.calls[0].arguments[1], error);
    assert.match(item.image.url, /\/effects\/1024\/stunned-intro\.webm/);
    assert.equal(local.size, 2);
    events.ready(false);
  });

  await t.test('both intro layers wait for media, then get the full animation time', async () => {
    await begin('concentration');
    const intro = Promise.withResolvers();
    const loop = Promise.withResolvers();
    events.onWrite = items => {
      if (items.some(item => item.image.url.startsWith('data:'))) intro.resolve(items);
      else loop.resolve(items);
    };
    assert.equal(downloads.length, 2);
    downloads[0].finish();
    await wait(1500); // Longer than the original 1400 ms intro clock.
    assert.equal(local.size, 1);
    const start = performance.now();
    downloads[1].finish();
    const layers = await intro.promise;
    assert.equal(layers.length, 2);
    assert.ok(layers.every(item => item.image.url.startsWith('data:video/webm;base64,')));
    assert.notEqual(layers[0].image.url, layers[1].image.url);
    const loops = await loop.promise;
    assert.ok(performance.now() - start >= 1380);
    assert.equal(loops.length, 2);
    assert.ok(loops.every(item => item.image.url.includes('-active.webm')));
    events.ready(false);
  });
});
