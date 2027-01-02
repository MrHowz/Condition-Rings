import test from 'node:test';
import assert from 'node:assert/strict';
import { panelSize, stripLayout } from '../src/panel-layout.js';
import { conditions } from '../src/conditions.js';
import { readPreferences, writePreferences } from '../src/preferences.js';

test('compact list is the default and grid persists locally', () => {
  const storage = { getItem() { return this.value; }, setItem(key, value) { this.value = value; } };
  assert.equal(readPreferences(undefined, storage).view, 'list');
  writePreferences({ view: 'grid', pinned: ['hex'] }, undefined, storage);
  assert.equal(readPreferences(undefined, storage).view, 'grid');
  assert.deepEqual(readPreferences(undefined, storage).pinned, ['hex']);
  writePreferences({ view: 'unsupported' }, undefined, storage);
  assert.equal(readPreferences(undefined, storage).view, 'list');
});

test('each layout fits inside the viewport with margins', () => {
  assert.deepEqual(panelSize('list', 800, 900), { width: 380, height: 560 });
  assert.deepEqual(panelSize('grid', 800, 900), { width: 340, height: 460 });
  assert.deepEqual(panelSize('list', 300, 400), { width: 284, height: 384 });
  assert.deepEqual(panelSize('grid', 360, 320), { width: 340, height: 304 });
});

test('strip reserves one cell only when the two-row capacity is exceeded', () => {
  for (const width of [252, 276, 316, 356]) {
    const { columns } = stripLayout(width, 0, false);
    for (let count = 0; count <= conditions.length; count++) {
      const layout = stripLayout(width, count, false);
      assert.equal(layout.overflow, count > columns * 2);
      assert.ok(layout.shown + Number(layout.overflow) <= 2 * columns);
      assert.equal(layout.shown + layout.hidden, count);
      assert.equal(stripLayout(width, count, true).shown, count);
    }
  }
});
