import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit } from '../src/edits.js';
import { statusesOf } from '../src/model.js';
import { effectPreview } from '../src/effect-preview.js';

const token = (id = 'a') => ({ id, metadata: {} });
const op = (key, enabled, tokenId = 'a') => ({ key, tokenId, kind: 'set', id: 'stunned', enabled });
const committed = (...keys) => Promise.resolve(new Map(keys.map(k => [k, { committed: true }])));

test('rapid local toggles stay ahead of echoes without changing shared metadata', async () => {
  const t = token();
  const preview = effectPreview(() => {});
  const scene = new Map([[t.id, t]]);
  const first = op('1', true), last = op('2', false);
  preview.begin([first], committed('1'));
  await Promise.resolve();
  assert.deepEqual(statusesOf(preview.token(t)), [{ id: 'stunned' }]);
  assert.deepEqual(t.metadata, {});
  preview.begin([last], committed('2'));
  applyEdit(t, first);
  preview.reconcile(scene, new Set());
  assert.deepEqual(statusesOf(preview.token(t)), []);
  applyEdit(t, last);
  preview.reconcile(scene, new Set());
  assert.equal(preview.token(t), t);
});

test('partial batch failure rolls back only failed previews and late results respect scene reset', async () => {
  const invalidated = [];
  const preview = effectPreview(ids => invalidated.push([...ids]));
  const a = token(), b = token('b');
  preview.begin([op('1', true), op('2', true, 'b')], committed('1'));
  await Promise.resolve();
  assert.equal(preview.token(b), b);
  assert.equal(statusesOf(preview.token(a)).length, 1);
  assert.deepEqual(invalidated, [['a', 'b'], ['b']]);
  preview.begin([op('3', false)], Promise.reject(new Error('scene closed')));
  preview.reset();
  await Promise.resolve();
  assert.equal(preview.token(a), a);
  assert.equal(invalidated.length, 3);
});

test('clear rollback, missing echoes and token deletion cannot leave stale VFX', async () => {
  const t = token();
  applyEdit(t, op('1', true));
  const preview = effectPreview(() => {}, 5);
  preview.begin([{ kind: 'clear', key: '2', tokenId: t.id }], committed());
  assert.deepEqual(statusesOf(preview.token(t)), []);
  await Promise.resolve();
  assert.equal(preview.token(t), t);
  preview.begin([op('3', false)], committed('3'));
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(preview.token(t), t);
  preview.begin([op('4', false)], committed('4'));
  preview.reconcile(new Map(), new Set());
  assert.equal(preview.token(t), t);
});

test('reconcile clears preview immediately when concurrent edits already match target state', async () => {
  const t = token();
  const preview = effectPreview(() => {});
  const scene = new Map([[t.id, t]]);

  preview.begin([op('1', true)], committed('1'));
  await Promise.resolve();

  // Coalesced scene echo where another client also edited the token, overwriting metadata[EDIT].
  applyEdit(t, op('1', true));
  applyEdit(t, { key: 'other-client', tokenId: 'a', kind: 'set', id: 'poisoned', enabled: true });

  const changed = new Set();
  preview.reconcile(scene, changed);
  assert.equal(changed.has('a'), true);
  assert.equal(preview.token(t), t);

  // Clear preview also reconciles immediately if another client cleared the token.
  preview.begin([{ kind: 'clear', key: 'c1', tokenId: 'a' }], committed('c1'));
  applyEdit(t, { kind: 'clear', key: 'other-clear' });
  const clearedChanged = new Set();
  preview.reconcile(scene, clearedChanged);
  assert.equal(clearedChanged.has('a'), true);
  assert.equal(preview.token(t), t);
});

test('reconcile preserves un-echoed toggle pairs and handles missing metadata safely', () => {
  const t = { id: 'a' };
  const preview = effectPreview(() => {});
  const scene = new Map([[t.id, t]]);

  assert.equal(preview.token(undefined), undefined);

  preview.begin([op('1', true), op('2', false)], committed('1', '2'));
  const changed = new Set();
  preview.reconcile(scene, changed);
  assert.equal(changed.size, 0);
  // First op (stunned=true) has not landed yet, so neither pending op is dropped prematurely.
  assert.deepEqual(statusesOf(preview.token(t)), []);
});
