import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { byId, categories, conditions } from '../src/conditions.js';
import { effectArt, statusEffects, stillImages } from '../src/status-effects.js';
import { shadowImage } from '../src/fear-tint.js';

const publicDir = path.resolve('public');
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function readPngSize(filePath) {
  const header = Buffer.alloc(24);
  const fd = fs.openSync(filePath, 'r');
  try {
    fs.readSync(fd, header, 0, 24, 0);
  } finally {
    fs.closeSync(fd);
  }
  assert.equal(header.subarray(0, 8).equals(PNG_SIGNATURE), true, `Invalid PNG signature: ${filePath}`);
  return {
    width: header.readUInt32BE(16),
    height: header.readUInt32BE(20),
  };
}

test('conditions catalog has unique IDs, valid categories, clean URLs, and required fields', () => {
  assert.ok(conditions.length >= 79);
  const validKinds = new Set(['condition', 'spell', 'feature', 'roll', 'marker']);
  const seen = new Set();
  for (const condition of conditions) {
    assert.equal(seen.has(condition.id), false, `Duplicate condition id: ${condition.id}`);
    seen.add(condition.id);
    assert.ok(condition.name?.trim(), `Missing name for ${condition.id}`);
    assert.ok(condition.thai?.trim(), `Missing thai label for ${condition.id}`);
    assert.ok(condition.summary?.trim(), `Missing summary for ${condition.id}`);
    assert.ok(Array.isArray(condition.effects) && condition.effects.length > 0, `Missing effects for ${condition.id}`);
    assert.ok(condition.color?.startsWith('#'), `Invalid color for ${condition.id}`);
    assert.equal(validKinds.has(condition.kind), true, `Invalid kind for ${condition.id}: ${condition.kind}`);
    assert.equal(typeof condition.legacy, 'boolean', `Missing legacy flag for ${condition.id}`);
    if (condition.source?.url) {
      assert.equal(condition.source.url.includes('iframe=true'), false, `Unexpected iframe=true in ${condition.id}`);
    }
  }
  assert.ok(categories.some((c) => c.id === 'all'));
  assert.ok(categories.some((c) => c.id === 'active'));
  for (const kind of validKinds) {
    assert.ok(categories.some((c) => c.id === kind), `Missing category chip for ${kind}`);
  }
});

test('all condition badge images exist in v2 (150x150) and framed without orphans', () => {
  const expectedV2 = new Set();
  const expectedFramed = new Set();

  for (const { id } of conditions) {
    if (id === 'exhaustion') {
      expectedV2.add('exhaustion.png');
      expectedFramed.add('exhaustion.png');
      for (let level = 1; level <= 6; level++) {
        expectedV2.add(`exhaustion-${level}.png`);
        expectedFramed.add(`exhaustion-${level}.png`);
      }
    } else {
      expectedV2.add(`${id}.png`);
      expectedFramed.add(`${id}.png`);
    }
  }

  const v2Dir = path.join(publicDir, 'badges/v2');
  const framedDir = path.join(publicDir, 'badges/framed');
  const actualV2 = new Set(fs.readdirSync(v2Dir));
  const actualFramed = new Set(fs.readdirSync(framedDir));

  for (const file of expectedV2) {
    assert.equal(actualV2.has(file), true, `Missing public/badges/v2/${file}`);
    const { width, height } = readPngSize(path.join(v2Dir, file));
    assert.equal(width, 150, `Expected 150px width for v2/${file}, got ${width}`);
    assert.equal(height, 150, `Expected 150px height for v2/${file}, got ${height}`);
  }
  for (const file of expectedFramed) {
    assert.equal(actualFramed.has(file), true, `Missing public/badges/framed/${file}`);
  }
  assert.deepEqual([...actualV2].filter((f) => !expectedV2.has(f)), []);
  assert.deepEqual([...actualFramed].filter((f) => !expectedFramed.has(f)), []);
});

test('status effects reference valid conditions, valid metadata, static assets, and zero orphans', () => {
  const maxBytes = 1.5 * 1024 * 1024;
  const referencedEffectFiles = new Set();

  for (const [id, effect] of statusEffects) {
    assert.equal(byId.has(id), true, `Effect references unknown condition: ${id}`);
    assert.ok(effect.slot === 'aura' || effect.slot === 'overlay', `Invalid slot for ${id}: ${effect.slot}`);
    assert.equal(Number.isFinite(effect.priority), true, `Missing numeric priority for ${id}`);
    assert.ok(effect.resting, `Effect missing resting asset: ${id}`);
    assert.ok(effect.static, `Effect missing static fallback asset: ${id}`);
    assert.equal(effect.static.split('?')[0].endsWith('.png'), true, `Static asset must be PNG for ${id}`);
    if (effect.intro) {
      assert.ok(Number.isFinite(effect.duration) && effect.duration > 0, `Intro effect missing duration > 0: ${id}`);
    }

    const shadow = id === 'frightened' ? shadowImage.url : undefined;
    const underlay = effect.underlay ? Object.values(effect.underlay) : [];
    const still = stillImages.get(id);
    if (still) assert.deepEqual(readPngSize(path.join(publicDir, still.url.split('?')[0])),
      {width:still.width,height:still.height});
    for (const rawUrl of [effect.intro, effect.resting, effect.static, shadow, still?.url, ...underlay].filter(Boolean)) {
      const relativePath = rawUrl.split('?')[0].replace(/^\//, '');
      const filePath = path.join(publicDir, relativePath);
      assert.equal(fs.existsSync(filePath), true, `Missing effect asset: ${relativePath}`);
      const { size } = fs.statSync(filePath);
      assert.ok(size <= maxBytes, `Effect asset too large (${Math.round(size / 1024)} KB): ${relativePath}`);
      if (relativePath.startsWith('effects/')) {
        referencedEffectFiles.add(path.basename(relativePath));
      }
    }
  }

  const actualEffectFiles = fs.readdirSync(path.join(publicDir, 'effects'));
  referencedEffectFiles.add('1024');
  referencedEffectFiles.add('1536');
  assert.deepEqual(
    actualEffectFiles.filter((file) => !referencedEffectFiles.has(file)),
    [],
    'Unexpected orphan files in public/effects/',
  );
});

function checkEffectVariants(quality, pixels, maxMiB) {
  const dir = path.join(publicDir, 'effects', String(pixels));
  const files = new Set();
  for (const [id, base] of statusEffects) {
    assert.equal(effectArt(id, 'performance'), base);
    const art = effectArt(id, quality);
    if (!base.pixels) {
      assert.equal(art, base);
      continue;
    }
    assert.equal(art.scale, base.scale);
    assert.equal(art.duration, base.duration);
    for (const [original, variant] of [[base, art], [base.underlay, art.underlay]]) {
      if (!original) continue;
      assert.equal(variant.pixels, pixels);
      for (const key of ['intro', 'resting', 'static']) {
        const name = path.basename(original[key].split('?')[0]);
        assert.equal(variant[key].split('?')[0], `/effects/${pixels}/${name}`);
        assert.ok(variant[key].endsWith('-' + pixels), variant[key]);
        files.add(name);
        const file = path.join(dir, name);
        const size = fs.statSync(file).size;
        assert.ok(size > 0 && size <= maxMiB * 1024 * 1024, name);
        if (name.endsWith('.png')) assert.deepEqual(readPngSize(file), { width: pixels, height: pixels });
      }
    }
  }
  assert.deepEqual(new Set(fs.readdirSync(dir)), files);
}

test('High covers all generated effects and underlays', () => checkEffectVariants('high', 1024, 4));
test('Ultra covers all generated effects and underlays', () => checkEffectVariants('ultra', 1536, 6));

test('manifest.json is valid and icon asset exists', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(publicDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 1);
  assert.ok(manifest.name);
  assert.ok(manifest.background_url);
  const iconPath = path.join(publicDir, manifest.icon.split('?')[0].replace(/^\//, ''));
  assert.equal(fs.existsSync(iconPath), true, `Missing manifest icon: ${manifest.icon}`);
});
