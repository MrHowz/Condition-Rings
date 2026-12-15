import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEAD_PORTRAIT_ID, DEAD_SHADE_COLOR, DEAD_SHADE_OPACITY, deadPortraitMarker,
} from '../src/dead-portrait.js';
import { STATUS_KEY } from '../src/model.js';
import { effectMarkers, tokenMarkers } from '../src/marker-layout.js';

const sampleCommands = [[0, -64, -64], [1, 64, -64], [1, 64, 64], [1, -64, 64], [5]];

test('Dead shade path tracks an offset flipped token beneath the red stamp in both modes', () => {
  const token = {
    id: 'medium', position: { x: 30, y: 60 }, scale: { x: -1, y: 1.5 }, rotation: 30,
    grid: { dpi: 512, offset: { x: 100, y: 128 } }, image: { width: 512, height: 256 },
    visible: true, zIndex: 3, metadata: { [STATUS_KEY]: [{ id: 'dead' }] },
  };
  const shade = deadPortraitMarker(token, 112, sampleCommands);
  assert.equal(shade.status.id, DEAD_PORTRAIT_ID);
  assert.equal(shade.color, DEAD_SHADE_COLOR);
  assert.equal(shade.opacity, DEAD_SHADE_OPACITY);
  assert.equal(shade.tintName, 'Dead · Shade');
  assert.deepEqual(shade.commands, sampleCommands);
  assert.equal(shade.gradient, undefined);
  assert.deepEqual(shade.scale, { x: -112 / 256, y: 84 / 256 });
  assert.equal(shade.rotation, 30);

  for (const mode of ['animated', 'static']) {
    const [stamp] = effectMarkers(token, 112, () => true, mode);
    assert.equal(stamp.effect.intro, mode === 'animated');
    assert.deepEqual(shade.position, stamp.position);
    assert.ok(shade.zIndex < stamp.zIndex && stamp.zIndex < tokenMarkers(token, 112)[0].zIndex);
  }
  assert.deepEqual(effectMarkers(token, 112, () => true, 'off'), []);
  assert.deepEqual(effectMarkers(token, 112, () => true, 'animated', undefined, { dead: 'off' }), []);
  assert.deepEqual(effectMarkers({ ...token, metadata: {} }, 112), []);
});

test('deadPortraitMarker returns null without outline commands and guards non-finite fields', () => {
  const token = {
    id: 'broken', position: { x: 0, y: 0 }, scale: { x: 1, y: 1 },
    rotation: Number.NaN, zIndex: undefined,
    grid: { dpi: 100, offset: { x: 50, y: 50 } }, image: { width: 100, height: 100 },
    visible: true,
  };
  assert.equal(deadPortraitMarker(token, 100, null), null);
  assert.equal(deadPortraitMarker(token, 100, []), null);
  const marker = deadPortraitMarker(token, 100, sampleCommands);
  assert.equal(marker.rotation, 0);
  assert.equal(marker.zIndex, 0.5);
});
