import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STATUS_KEY,
  canEditToken,
  clearStatuses,
  detailPlacement,
  isToken,
  restoreStatuses,
  ringLayout,
  statusesOf,
  tokenCircle,
  writeStatus,
} from '../src/model.js';
import { effectMarkers, sceneMarkers, tokenMarkers } from '../src/marker-layout.js';

const baseToken = (overrides = {}) => ({
  id: 'token-1',
  type: 'IMAGE',
  layer: 'CHARACTER',
  visible: true,
  createdUserId: 'player-1',
  position: { x: 100, y: 200 },
  zIndex: 1000,
  rotation: 0,
  scale: { x: 1, y: 1 },
  image: { width: 300, height: 300 },
  grid: { dpi: 150, offset: { x: 150, y: 150 } },
  metadata: {},
  ...overrides,
});

test('isToken accepts only IMAGE items on CHARACTER or MOUNT layers', () => {
  assert.equal(isToken(baseToken()), true);
  assert.equal(isToken(baseToken({ layer: 'MOUNT' })), true);
  assert.equal(isToken(baseToken({ layer: 'PROP' })), false);
  assert.equal(isToken(baseToken({ layer: 'ATTACHMENT' })), false);
  assert.equal(isToken(baseToken({ type: 'SHAPE' })), false);
  assert.equal(isToken(null), false);
});

test('canEditToken enforces GM, visibility, layer permissions, owner-only, and array guards', () => {
  const gm = { id: 'gm-1', role: 'GM' };
  const owner = { id: 'player-1', role: 'PLAYER' };
  const other = { id: 'player-2', role: 'PLAYER' };

  assert.equal(canEditToken(baseToken({ visible: false }), gm, []), true);
  assert.equal(canEditToken(baseToken({ visible: false }), owner, ['CHARACTER_UPDATE']), false);
  assert.equal(canEditToken(baseToken(), owner, []), false);
  assert.equal(canEditToken(baseToken(), owner, null), false);
  assert.equal(canEditToken(baseToken(), owner, 'CHARACTER_UPDATE'), false);
  assert.equal(canEditToken(baseToken(), owner, ['CHARACTER_UPDATE']), true);
  assert.equal(canEditToken(baseToken(), other, ['CHARACTER_UPDATE']), true);
  assert.equal(canEditToken(baseToken(), other, ['CHARACTER_UPDATE', 'CHARACTER_OWNER_ONLY']), false);
  assert.equal(canEditToken(baseToken(), owner, ['CHARACTER_UPDATE', 'CHARACTER_OWNER_ONLY']), true);
  assert.equal(
    canEditToken(baseToken({ layer: 'MOUNT' }), other, ['MOUNT_UPDATE', 'CHARACTER_OWNER_ONLY']),
    true,
  );
});

test('statusesOf, writeStatus, restoreStatuses, and clearStatuses manage metadata cleanly', () => {
  const token = baseToken({
    metadata: {
      [STATUS_KEY]: [
        { id: 'poisoned' },
        { id: 'unknown-condition' },
        { id: 'exhaustion', level: 99 },
        { id: 'poisoned' },
      ],
    },
  });

  assert.deepEqual(statusesOf(token), [
    { id: 'poisoned' },
    { id: 'exhaustion', level: 6 },
  ]);

  writeStatus(token, 'exhaustion', true, 3);
  assert.deepEqual(token.metadata[STATUS_KEY], [
    { id: 'poisoned' },
    { id: 'exhaustion', level: 3 },
  ]);

  writeStatus(token, 'not-real', true);
  assert.equal(token.metadata[STATUS_KEY].length, 2);

  writeStatus(token, 'blinded', true);
  assert.deepEqual(statusesOf(token).map((s) => s.id), ['poisoned', 'exhaustion', 'blinded']);

  writeStatus(token, 'poisoned', false);
  assert.deepEqual(statusesOf(token).map((s) => s.id), ['exhaustion', 'blinded']);

  const snapshot = statusesOf(token);
  clearStatuses(token);
  assert.equal(STATUS_KEY in token.metadata, false);
  assert.deepEqual(statusesOf(token), []);

  restoreStatuses(token, [...snapshot, { id: 'garbage' }, { id: 'blinded' }]);
  assert.deepEqual(token.metadata[STATUS_KEY], [
    { id: 'exhaustion', level: 3 },
    { id: 'blinded' },
  ]);

  restoreStatuses(token, []);
  assert.equal(STATUS_KEY in token.metadata, false);
});

test('tokenCircle and ringLayout place badges outside token without overlap', () => {
  const circle = tokenCircle(baseToken(), 150);
  assert.equal(circle.x, 100);
  assert.equal(circle.y, 200);
  assert.equal(circle.width, 300);
  assert.equal(circle.height, 300);
  assert.ok(circle.size > 0);

  const positions = ringLayout(circle, 24);
  assert.equal(positions.length, 24);
  for (const pos of positions) {
    const dist = Math.hypot(pos.x - circle.x, pos.y - circle.y);
    assert.ok(dist > circle.width / 2, 'badge center must be outside token radius');
  }
  const spacing = Math.hypot(positions[1].x - positions[0].x, positions[1].y - positions[0].y);
  assert.ok(spacing >= circle.size * 0.9, 'adjacent badges should not overlap');
});

test('tokenCircle handles rotation, flipped scale, zero scale, non-square images, and bad dpi', () => {
  const rotated = tokenCircle(baseToken({
    rotation: 90,
    grid: { dpi: 150, offset: { x: 0, y: 150 } },
  }), 150);
  assert.ok(Math.abs(rotated.x - 100) < 0.01);
  assert.ok(Math.abs(rotated.y - 350) < 0.01);

  const flipped = tokenCircle(baseToken({ scale: { x: -1.5, y: -1 } }), 150);
  assert.equal(flipped.width, 450);
  assert.equal(flipped.height, 300);
  assert.equal(flipped.size, 300 * 0.19);

  const zeroScale = tokenCircle(baseToken({ scale: { x: 1, y: 0 } }), 150);
  assert.equal(zeroScale.size, 0);

  const nonSquare = tokenCircle(baseToken({ image: { width: 600, height: 300 } }), 150);
  assert.equal(nonSquare.size, 300 * 0.19);

  assert.equal(tokenCircle(baseToken({ grid: { dpi: 0, offset: { x: 0, y: 0 } } }), 150).size, 0);
  assert.equal(tokenCircle(baseToken(), 0).size, 0);
  assert.equal(tokenCircle(baseToken(), Number.NaN).size, 0);
});

test('detailPlacement keeps card inside viewport margins for edge and off-screen positions', () => {
  const cases = [
    { point: { x: 20, y: 20 }, width: 1200, height: 800 },
    { point: { x: 1180, y: 780 }, width: 1200, height: 800 },
    { point: { x: 180, y: 200 }, width: 360, height: 600 },
    { point: { x: -200, y: 100 }, width: 1200, height: 800 },
    { point: { x: 1500, y: 900 }, width: 1200, height: 800 },
    { point: { x: -50, y: -50 }, width: 360, height: 600 },
  ];
  for (const { point, width, height } of cases) {
    const placement = detailPlacement(point, 20, width, height);
    assert.ok(placement.width <= width - 16);
    assert.ok(placement.height <= height - 16);
    assert.ok(placement.anchorPosition.left >= 8, `left out of bounds: ${placement.anchorPosition.left}`);
    assert.ok(placement.anchorPosition.left + placement.width <= width - 8 + 0.01);
    const actualTop = placement.transformOrigin.vertical === 'TOP'
      ? placement.anchorPosition.top
      : placement.anchorPosition.top - placement.height;
    assert.ok(actualTop >= 8 - 0.01, `top out of bounds: ${actualTop}`);
    assert.ok(actualTop + placement.height <= height - 8 + 0.01);
  }
});

test('effectMarkers orders aura < overlay < badges and respects static and off modes', () => {
  const token = baseToken({
    zIndex: 5000,
    metadata: {
      [STATUS_KEY]: [
        { id: 'frightened' },
        { id: 'poisoned' },
        { id: 'restrained' },
        { id: 'hexblades-curse' },
        { id: 'radiant-soul' },
        { id: 'charmed' },
        { id: 'exhaustion', level: 1 },
      ],
    },
  });

  const markers = sceneMarkers(token, 150, () => true, 'animated');
  const badges = markers.filter((m) => !m.effect);
  const effects = markers.filter((m) => m.effect);
  assert.equal(badges.length, 7);
  assert.equal(effects.length, 6);

  const byEffectId = new Map(effects.map((m) => [m.effect.id, m]));
  assert.equal(byEffectId.get('radiant-soul').layer, 'PROP');
  for (const marker of effects.filter(m => m.effect.id !== 'radiant-soul')) {
    assert.equal(marker.layer, 'ATTACHMENT');
  }
  assert.ok(byEffectId.get('hexblades-curse').zIndex < byEffectId.get('restrained').zIndex);
  assert.ok(byEffectId.get('restrained').zIndex < byEffectId.get('poisoned').zIndex);
  assert.ok(byEffectId.get('poisoned').zIndex < byEffectId.get('frightened').zIndex);
  assert.ok(byEffectId.get('frightened').zIndex < byEffectId.get('charmed').zIndex);
  assert.equal(byEffectId.get('charmed').effect.intro, true);
  for (const badge of badges) {
    for (const effect of effects) {
      assert.ok(badge.zIndex > effect.zIndex, 'condition badge zIndex must be higher than effect zIndex');
    }
  }
  assert.equal(byEffectId.get('radiant-soul').effect.intro, true);
  assert.equal(byEffectId.get('poisoned').effect.intro, true);

  const staticEffects = effectMarkers(token, 150, () => true, 'static');
  assert.equal(staticEffects.length, 6);
  assert.ok(staticEffects.some(m => m.effect.id === 'charmed'));
  assert.equal(staticEffects.find(m => m.effect.id === 'radiant-soul').layer, 'PROP');
  for (const effect of staticEffects) {
    assert.equal(effect.effect.intro, false);
    assert.equal(effect.effect.staticOnly, true);
  }

  assert.deepEqual(effectMarkers(token, 150, () => true, 'off'), []);
  assert.equal(tokenMarkers(token, 150).length, 7);
});
