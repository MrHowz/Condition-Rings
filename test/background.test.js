import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { setImmediate as flush } from 'node:timers/promises';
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
        for (const item of items) local.set(item.id, item);
        events.added.resolve();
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
  for (const key of ['read', 'adding', 'allowAdd', 'added', 'removed']) {
    events[key] = Promise.withResolvers();
  }
}

test('scene load and local badge writes reconcile the latest full snapshot', { timeout: 4000 }, async t => {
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
});
