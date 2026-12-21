import test from 'node:test';
import assert from 'node:assert/strict';
import { editRecovery, prepareEdit } from '../src/edit-recovery.js';
import { EDIT, createQueue } from '../src/edits.js';
import { statusesOf } from '../src/model.js';

function token(id = 't') {
  return { id, type: 'IMAGE', layer: 'CHARACTER', visible: true, metadata: { other: 7 } };
}
const set = (key, id, enabled = true) => ({ kind: 'set', key, id, enabled });
const step = key => ({ kind: 'step', key, id: 'exhaustion', delta: 1 });

function room(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const scene = new Map();
  const ctx = { ready: true, version: 1, role: 'PLAYER', tokens: scene };
  const queue = createQueue();
  const writes = [];
  const items = {
    getItems: async ids => ids.map(id => scene.get(id)).filter(Boolean),
    async updateItems(items, update) {
      const drafts = structuredClone(items);
      update(drafts);
      writes.push(drafts.map(d => d.id));
      for (const draft of drafts) scene.set(draft.id, draft);
    },
  };
  const recovery = editRecovery(items, () => ctx, queue);
  t.after(recovery.reset);
  function local(base, op) {
    const { next, committed } = prepareEdit(base, op);
    assert.ok(committed);
    scene.set(base.id, next);
    recovery.committed(base, op, ctx.version);
    return next;
  }
  async function receive(...tokens) {
    for (const item of tokens) scene.set(item.id, item);
    recovery.observe(scene);
    t.mock.timers.tick(105);
    await queue([...scene.keys()], () => {});
  }
  return { scene, writes, local, receive, ctx, recovery, queue };
}

test('independent edits from the same snapshot merge and a later removal stays removed', async t => {
  const { scene, writes, local, receive } = room(t);
  const base = token();
  local(base, set('A', 'prone'));
  const remote = prepareEdit(base, set('B', 'blinded')).next;
  remote.metadata.other = 99;
  await receive(remote);
  const merged = scene.get('t');
  assert.deepEqual(statusesOf(merged), [{ id: 'blinded' }, { id: 'prone' }]);
  assert.equal(merged.metadata.other, 99);
  await receive(prepareEdit(merged, set('C', 'prone', false)).next);
  assert.deepEqual(statusesOf(scene.get('t')), [{ id: 'blinded' }]);
  assert.deepEqual(writes, [['t']]);
});

test('concurrent steps increment exactly once each, including a duplicated acknowledgement', async t => {
  const { scene, writes, local, receive } = room(t);
  const base = prepareEdit(token(), set('start', 'exhaustion')).next;
  local(base, step('A'));
  await receive(prepareEdit(base, step('B')).next);
  const merged = scene.get('t');
  await receive(merged);
  assert.equal(statusesOf(merged)[0].level, 3);
  assert.equal(prepareEdit(merged, step('B')).committed, false);
  assert.equal(writes.length, 1);
});

test('replay preserves the order of rapid edits and batches only conflicting tokens', async t => {
  const { scene, writes, local, receive } = room(t);
  const a = token('a'), b = token('b'), c = token('c');
  local(local(a, set('add', 'prone')), set('remove', 'prone', false));
  local(b, set('B', 'prone'));
  local(c, set('C', 'blinded'));
  await receive(prepareEdit(a, set('X', 'stunned')).next, prepareEdit(b, set('Y', 'stunned')).next);
  assert.deepEqual(writes, [['a', 'b']]);
  assert.deepEqual(statusesOf(scene.get('a')), [{ id: 'stunned' }]);
  assert.deepEqual(statusesOf(scene.get('b')), [{ id: 'stunned' }, { id: 'prone' }]);
  assert.equal(scene.get('c').metadata[EDIT], 'C');
});

test('hidden tokens, changed clear snapshots, expired edits and old scenes are not replayed', async t => {
  const { writes, local, receive, ctx, recovery, scene, queue } = room(t);
  const a = token('a'), b = prepareEdit(token('b'), set('first', 'prone')).next;
  local(a, set('A', 'prone'));
  local(b, { kind: 'clear', key: 'B', expected: statusesOf(b) });
  const conflict = prepareEdit(a, set('X', 'stunned')).next;
  await receive({ ...conflict, visible: false }, prepareEdit(b, set('Y', 'blinded')).next);
  t.mock.timers.tick(7000);
  await receive(conflict);
  local(a, set('A2', 'prone'));
  scene.set(a.id, conflict);
  recovery.observe(scene);
  ctx.version++;
  t.mock.timers.tick(105);
  await queue('a', () => {});
  assert.equal(writes.length, 0);
});
