import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit, projected, createQueue } from '../src/edits.js';
import { createOrder } from '../src/edit-order.js';
import { statusesOf, writeStatus } from '../src/model.js';
import { readPreferences, writePreferences } from '../src/preferences.js';

function fixture() {
  const token = { id: 't', metadata: { unrelated: 7 } };
  writeStatus(token, 'hex', true);
  writeStatus(token, 'exhaustion', true, 2);
  return token;
}

test('Undo preserves later additions and changed exhaustion levels', () => {
  const token = fixture();
  const entries = applyEdit(token, { kind: 'clear', key: 'clear1' });
  applyEdit(token, { kind: 'set', id: 'poisoned', enabled: true, key: 'a' });
  applyEdit(token, { kind: 'set', id: 'exhaustion', enabled: true, key: 'b' });
  applyEdit(token, { kind: 'undo', entries, key: 'c', clearKey: 'clear1' });
  assert.deepEqual(statusesOf(token), [{ id: 'poisoned' }, { id: 'exhaustion', level: 1 }, { id: 'hex' }]);
  assert.equal(token.metadata.unrelated, 7);
});

test('Undo skips re-added then removed status, and superseded clear', () => {
  const token = fixture();
  const entries = applyEdit(token, { kind: 'clear', key: 'clear1' });
  for (const enabled of [true, false]) applyEdit(token, { kind: 'set', id: 'hex', enabled, key: String(enabled) });
  const restore = { kind: 'undo', entries, key: 'u', clearKey: 'clear1' };
  assert.deepEqual(applyEdit(token, restore), [{ id: 'exhaustion', level: 2 }]);
  applyEdit(token, { kind: 'clear', key: 'clear2' });
  assert.deepEqual(applyEdit(token, restore), []);
  assert.deepEqual(statusesOf(token), []);
});

test('rapid projections reconcile early item events and roll back failed steps', () => {
  const token = fixture();
  const pending = [1, 2, 3].map(key => ({ kind: 'step', id: 'exhaustion', key, tokenId: 't', delta: 1 }));
  const level = () => statusesOf(projected(token, pending))[1].level;
  assert.equal(level(), 5);
  assert.equal(statusesOf(token)[1].level, 2);
  applyEdit(token, pending[0]);
  assert.equal(level(), 5);
  pending.splice(0, 2);
  assert.equal(level(), 4);
  token.id = 'other';
  assert.equal(level(), 3);
});

test('batch reserves its last token before async work while unrelated edits continue', async () => {
  const queue = createQueue();
  const ids = Array.from({ length: 50 }, (_, i) => 't' + i);
  const t = { id: ids.at(-1), metadata: {} };
  const log = [];
  let release;
  const pause = new Promise(resolve => { release = resolve; });
  const batch = queue(ids, async () => {
    await pause;
    applyEdit(t, { kind: 'set', id: 'stunned', enabled: true, key: 'add' });
    log.push('batch');
  });
  const remove = queue(t.id, () => {
    applyEdit(t, { kind: 'set', id: 'stunned', enabled: false, key: 'remove' });
    log.push('remove');
  });
  const overlap = queue([t.id, ids[0]], () => log.push('overlap'));
  await queue('other', () => log.push('other'));
  assert.deepEqual(log, ['other']);
  release();
  await Promise.all([batch, remove, overlap]);
  assert.deepEqual(log, ['other', 'batch', 'remove', 'overlap']);
  assert.deepEqual(statusesOf(t), []);
});

test('failed write does not block following requests', async () => {
  const queue = createQueue();
  const log = [];
  const first = queue('t', async () => { await Promise.resolve(); log.push(1); throw new Error('failed'); });
  const second = queue('t', () => log.push(2));
  await assert.rejects(first);
  await second;
  assert.deepEqual(log, [1, 2]);
});

test('GM and two clients serialize 90 edits under delayed messages, without forwarding token contents', async () => {
  const clients = new Map();
  const token = fixture();
  let concurrent = 0;
  const log = [];
  for (const id of ['gm', 'a', 'b']) {
    const send = async data => {
      assert.ok(!('metadata' in data));
      await new Promise(resolve => setTimeout(resolve, 1));
      clients.get(data.to).receive({ data, connectionId: id });
    };
    clients.set(id, createOrder(send, () => id, () => 'gm'));
  }
  const jobs = Array.from({ length: 90 }, (_, i) => {
    const client = clients.get(['gm', 'a', 'b'][i % 3]);
    return client.run('lane', String(i), async () => {
      const snapshot = structuredClone(token);
      assert.equal(++concurrent, 1);
      await new Promise(resolve => setTimeout(resolve, 1));
      const op = i % 3 === 0 ? { kind: 'step', id: 'exhaustion', delta: 1 }
        : { kind: 'set', id: i % 3 === 1 ? 'poisoned' : 'restrained', enabled: true };
      applyEdit(snapshot, { ...op, key: String(i) });
      token.metadata = snapshot.metadata;
      log.push(i);
      concurrent--;
    });
  });
  await Promise.all(jobs);
  assert.equal(new Set(log).size, 90);
  assert.deepEqual(statusesOf(token).map(s => s.id).sort(), ['exhaustion','hex','poisoned','restrained']);
  assert.equal(statusesOf(token)[1].level, 6);
});

test('lost request and grant recover once, even if a retry arrives after completion', async () => {
  let requests = 0, grants = 0, writes = 0, delayed;
  const gm = createOrder(async data => {
    if (++grants > 1) player.receive({ data, connectionId: 'gm' });
  }, () => 'gm', () => 'gm');
  const player = createOrder(async data => {
    if (data.type === 'request') {
      delayed = data;
      if (++requests === 1) return;
    }
    gm.receive({ data, connectionId: 'player' });
  }, () => 'player', () => 'gm', [5, 15]);
  await player.run('mirabelle', 'add', () => {
    writes++;
    return { committed: true };
  });
  gm.receive({ data: delayed, connectionId: 'player' });
  assert.deepEqual([requests, grants, writes], [3, 2, 1]);
  await gm.run('mirabelle', 'next', previous => assert.equal(previous, 'add'));
});

test('retries cannot take the lane away from a writer still saving', async () => {
  const log = [];
  const gm = createOrder(async data => player.receive({ data, connectionId: 'gm' }), () => 'gm', () => 'gm');
  const player = createOrder(async data => gm.receive({ data, connectionId: 'player' }),
    () => 'player', () => 'gm', [2, 5]);
  const first = gm.run('token', 'first', async () => {
    await new Promise(resolve => setTimeout(resolve, 20));
    log.push('first');
    return { committed: true };
  });
  const second = player.run('token', 'second', previous => log.push(previous + '-then-second'));
  await Promise.all([first, second]);
  assert.deepEqual(log, ['first', 'first-then-second']);
});

test('without GM the originating client can still run through its own queue', async () => {
  const order = createOrder(() => assert.fail(), () => 'a', () => undefined);
  assert.equal(await order.run('lane', 'one', () => 7), 7);
});

test('two players retain the last committed receipt across failures and no-ops without a GM', async () => {
  const clients = new Map();
  for (const id of ['a', 'b']) {
    const send = async data => clients.get(data.to).receive({ data, connectionId: id });
    clients.set(id, createOrder(send, () => id, () => 'a'));
  }
  const a = clients.get('a'), b = clients.get('b');
  await b.run('token', 'first', () => ({ committed: true }));
  await assert.rejects(a.run('token', 'second', () => { throw Error('denied'); }));
  await a.run('token', 'third', previous => {
    assert.equal(previous, 'first');
    return { committed: false };
  });
  await b.run('token', 'fourth', previous => assert.equal(previous, 'first'));
  await b.run('other', 'fifth', previous => assert.equal(previous, undefined));
});

test('same condition uses processed order, repeated enable preserves the current level', () => {
  const token = fixture();
  for (const [i, enabled] of [false, true, true, false].entries()) {
    applyEdit(token, { kind: 'set', id: 'hex', enabled, key: String(i) });
  }
  applyEdit(token, { kind: 'set', id: 'exhaustion', enabled: true, key: 'repeat' });
  assert.deepEqual(statusesOf(token), [{ id: 'exhaustion', level: 2 }]);
});

test('blocked localStorage property does not interrupt initialization or edits', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw Error('blocked'); } });
    assert.deepEqual(readPreferences().pinned, []);
    assert.deepEqual(writePreferences({ pinned: ['hex'] }).pinned, ['hex']);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
});

test('unresponsive remote coordinator falls back to direct save and marks leader unresponsive', async () => {
  const unresponsive = [];
  const player = createOrder(
    async () => {}, // Coordinator tab is asleep / unreachable
    () => 'player',
    () => 'gm',
    { retryAt: [5, 10], ackTimeoutMs: 25, onUnresponsive: (id) => unresponsive.push(id) },
  );
  let ranWith;
  const result = await player.run('lane', 'k1', (previous) => {
    ranWith = previous;
    return { ok: true, committed: true };
  });
  assert.deepEqual(result, { ok: true, committed: true });
  assert.equal(ranWith, undefined);
  assert.deepEqual(unresponsive, ['gm']);
});

test('split-brain peer replies redirect so requester falls back immediately', async () => {
  const unresponsive = [];
  let playerOrder;
  const wrongLeader = createOrder(
    async (data) => playerOrder.receive({ data, connectionId: 'peer-a' }),
    () => 'peer-a',
    () => 'other-gm', // Disagrees with player about who is leader
  );
  playerOrder = createOrder(
    async (data) => wrongLeader.receive({ data, connectionId: 'player' }),
    () => 'player',
    () => 'peer-a',
    { retryAt: [50], ackTimeoutMs: 500, onUnresponsive: (id) => unresponsive.push(id) },
  );
  const start = Date.now();
  const res = await playerOrder.run('lane', 'k2', () => ({ ok: true, committed: true }));
  assert.deepEqual(res, { ok: true, committed: true });
  assert.deepEqual(unresponsive, ['peer-a']);
  assert.ok(Date.now() - start < 200, 'redirect should resolve well before ackTimeoutMs');
});

test('queued ACK extends wait beyond ackTimeoutMs while active writer finishes', async () => {
  const log = [];
  const unresponsive = [];
  let player;
  const gm = createOrder(
    async (data) => player.receive({ data, connectionId: 'gm' }),
    () => 'gm',
    () => 'gm',
    { leaseMs: 500 },
  );
  player = createOrder(
    async (data) => gm.receive({ data, connectionId: 'player' }),
    () => 'player',
    () => 'gm',
    { retryAt: [5], ackTimeoutMs: 20, queueTimeoutMs: 500, onUnresponsive: (id) => unresponsive.push(id) },
  );
  const first = gm.run('lane', 'first', async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
    log.push('first');
    return { committed: true };
  });
  const second = player.run('lane', 'second', (previous) => {
    log.push(`second:${previous}`);
    return { committed: true };
  });
  await Promise.all([first, second]);
  assert.deepEqual(log, ['first', 'second:first']);
  assert.deepEqual(unresponsive, []);
});

test('dropped done message releases lane via leaseMs before next waiter times out', async () => {
  let player1;
  let player2;
  const gm = createOrder(
    async (data) => {
      if (data.to === 'p1') player1.receive({ data, connectionId: 'gm' });
      if (data.to === 'p2') player2.receive({ data, connectionId: 'gm' });
    },
    () => 'gm',
    () => 'gm',
    { leaseMs: 35 },
  );
  player1 = createOrder(
    async (data) => {
      if (data.type === 'done') return; // Drop done packet!
      gm.receive({ data, connectionId: 'p1' });
    },
    () => 'p1',
    () => 'gm',
  );
  player2 = createOrder(
    async (data) => gm.receive({ data, connectionId: 'p2' }),
    () => 'p2',
    () => 'gm',
    { ackTimeoutMs: 25, queueTimeoutMs: 200 },
  );

  await player1.run('lane', 'k1', () => ({ committed: true }));
  let ran = false;
  await player2.run('lane', 'k2', () => {
    ran = true;
    return { committed: true };
  });
  assert.equal(ran, true);
});
