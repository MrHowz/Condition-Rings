import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit } from '../src/edits.js';
import { statusesOf, writeStatus } from '../src/model.js';
import { planBatch, summarize, undoTasks } from '../src/selection.js';
import { demoSelection } from '../src/batch-panel.js';

const player = { id: 'me', role: 'PLAYER' };
const permissions = ['CHARACTER_UPDATE', 'CHARACTER_OWNER_ONLY'];
const group = tokens => summarize(tokens, tokens.length, player, permissions);
const ratio = tokens => group(tokens).statuses.find(s => s.id === 'poisoned')?.ratio;
const set = enabled => ({ kind: 'set', id: 'poisoned', enabled });
const step = delta => ({ kind: 'step', id: 'exhaustion', delta });

function execute(tokens, tasks) {
  return tasks.map(task => {
    const token = tokens.find(t => t.id === task.tokenId);
    const key = crypto.randomUUID();
    const affected = applyEdit(token, { ...task.change, key });
    return { ...task, reply: { key, affected } };
  });
}

test('editable counts exclude skipped tokens, partial fills only gaps then removal targets all', () => {
  const tokens = demoSelection();
  const initial = structuredClone(tokens);
  const selection = group(tokens);
  assert.deepEqual([selection.selected, selection.editable.length, selection.skipped], [6,4,2]);
  assert.equal(ratio(tokens), '2/4');
  const fill = planBatch(selection, set(true));
  assert.deepEqual(fill.map(t => t.tokenId), ['demo-1', 'demo-3']);
  const added = execute(tokens, fill);
  assert.equal(ratio(tokens), '4/4');
  assert.equal(planBatch(group(tokens), set(true)).length, 0);
  const removed = execute(tokens, planBatch(group(tokens), set(false)));
  assert.equal(removed.length, 4);
  assert.equal(ratio(tokens), undefined);
  execute(tokens, undoTasks(removed));
  assert.equal(ratio(tokens), '4/4');
  assert.deepEqual(tokens.slice(4), initial.slice(4));
  assert.ok(execute(tokens, undoTasks(added)).every(r => !r.reply.affected.length));
});

test('direct strip removal and undo touch only tokens that had the status', () => {
  const tokens = demoSelection();
  const remove = planBatch(group(tokens), set(false));
  assert.deepEqual(remove.map(t => t.tokenId), ['demo-0', 'demo-2']);
  const results = execute(tokens, remove);
  assert.equal(ratio(tokens), undefined);
  execute(tokens, undoTasks(results));
  assert.equal(ratio(tokens), '2/4');
});

test('mixed exhaustion applies independent steps, clamps at 6 and removes at 0', () => {
  const tokens = demoSelection();
  const run = delta => execute(tokens, planBatch(group(tokens), step(delta)));
  const up = run(1);
  assert.equal(up.length, 3);
  assert.deepEqual(group(tokens).levels, [1,3,5,6]);
  execute(tokens, undoTasks(up));
  assert.deepEqual(group(tokens).levels, [0,2,4,6]);
  run(-1);
  const down = run(-1);
  assert.deepEqual(group(tokens).levels, [0,0,2,4]);
  assert.ok(!statusesOf(tokens[1]).some(s => s.id === 'exhaustion'));
  execute(tokens, undoTasks(down));
  assert.deepEqual(group(tokens).levels, [0,1,3,5]);
});

test('only confirmed deltas revert, unrelated changes survive and later edits win', () => {
  const tokens = demoSelection();
  const [one, two] = planBatch(group(tokens), set(true));
  const results = [...execute(tokens, [one]), two];
  const reverse = undoTasks(results);
  assert.equal(reverse.length, 1);
  writeStatus(tokens[1], 'stunned', true);
  execute(tokens, reverse);
  assert.ok(statusesOf(tokens[1]).some(s => s.id === 'stunned'));
  const groupChange = execute(tokens, planBatch(group(tokens), step(1)));
  applyEdit(tokens[1], { ...step(1), key: 'other-client' });
  execute(tokens, undoTasks(groupChange));
  assert.deepEqual(group(tokens).levels, [0,4,4,6]);
});

test('clear confirmation covers only affected tokens and never clears a changed snapshot', () => {
  const tokens = demoSelection();
  const selection = group(tokens);
  assert.deepEqual([selection.affected, selection.total], [4,6]);
  const tasks = planBatch(selection, { kind: 'clear' });
  writeStatus(tokens[0], 'hex', true);
  const results = execute(tokens, tasks);
  assert.equal(results[0].reply.affected.length, 0);
  assert.deepEqual(statusesOf(tokens[0]), [{ id: 'poisoned' }, { id: 'hex' }]);
  writeStatus(tokens[1], 'blinded', true);
  execute(tokens, undoTasks(results));
  assert.equal(group(tokens).total, 8);
});

test('zero editable tokens yield no actions and invisible tokens never leak statuses', () => {
  const tokens = demoSelection();
  tokens[0].visible = false;
  writeStatus(tokens[0], 'invisible', true);
  const readOnly = summarize(tokens, 6, player, []);
  assert.equal(readOnly.editable.length, 0);
  assert.equal(readOnly.skipped, 6);
  assert.equal(readOnly.visible.length, 5);
  assert.ok(!readOnly.statuses.some(s => s.id === 'invisible'));
  assert.deepEqual(planBatch(readOnly, set(true)), []);
  assert.deepEqual(planBatch(readOnly, { kind: 'clear' }), []);
  assert.equal(summarize(tokens, 6, { role: 'GM' }, []).editable.length, 6);
});
