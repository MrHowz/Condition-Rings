import test from 'node:test';
import assert from 'node:assert/strict';
import { byId, conditions } from '../src/conditions.js';
import { aliases, searchCatalog } from '../src/catalog.js';
import { headings, sections, emphasize } from '../src/effect-text.js';
import { conditionCard } from '../src/view.js';

function find(input, overrides) {
  return searchCatalog(input, { category: 'all', active: new Set(), pinned: new Set(), ...overrides })
    .map(c => c.id);
}

test('every English and Thai name matches its status, all registered shortcuts resolve first', () => {
  assert.equal(conditions.length, 79);
  assert.equal(byId.size, conditions.length);
  for (const c of conditions) {
    assert.equal(find(c.name)[0], c.id, c.name);
    assert.equal(find(c.thai)[0], c.id, c.thai);
  }
  for (const [id, shortcuts] of Object.entries(aliases)) {
    for (const text of shortcuts) assert.equal(find(text)[0], id, text);
  }
});

test('rank exact name ahead of pins, active matches and partial names', () => {
  const pinned = new Set(['hexblades-curse']);
  assert.deepEqual(find('hex', { pinned, active: pinned }), ['hex', 'hexblades-curse']);
  for (const q of ["Hexblade's Curse", 'hexblade’s-curse', 'H.B.C.', 'H B C']) {
    assert.equal(find(q)[0], 'hexblades-curse');
  }
  assert.equal(find('SoF')[0], 'shield-of-faith');
  assert.equal(find('ADV')[0], 'advantage');
  assert.equal(find('DIS')[0], 'disadvantage');
  assert.ok(!find('AC').includes('incapacitated'));
  assert.deepEqual(find('....'), []);
  assert.deepEqual(find('no matching result'), []);
  assert.deepEqual(find('curse'), ['hexblades-curse']);
});

test('pinned and legacy filters retain accessible active entries', () => {
  const pinned = new Set(['hex','blessed']);
  assert.deepEqual(find('', { category: 'pinned', pinned }), ['blessed','hex']);
  assert.deepEqual(find('HBC', { category: 'pinned', pinned }), []);
  assert.deepEqual(conditions.filter(c => c.legacy).map(c => c.id), ['bears-endurance']);
  const spells = { category: 'spell', hideLegacy: true };
  assert.deepEqual(find('ae', spells), ['absorb-elements']);
  assert.deepEqual(find('Cause Fear', spells), ['cause-of-fear']);
  assert.deepEqual(find('Bear’s Endurance', spells), []);
  const active = new Set(['bears-endurance']);
  assert.deepEqual(find('', { category: 'active', hideLegacy: true, active }), ['bears-endurance']);
});

test('updated rules keep existing IDs and separate the two guardian features', () => {
  assert.equal(find('Shifter')[0], 'shifted');
  assert.match(byId.get('shifted').source.label, /Forge of the Artificer.*2025/);
  assert.deepEqual(headings.shifted.slice(1), ['Beasthide', 'Longtooth', 'Swiftstride', 'Wildhunt']);
  assert.doesNotMatch(byId.get('necrotic-shroud').effects.join(' '), /มองเห็น/);
  assert.match(byId.get('ancestral-protectors').source.label, /2017/);
  assert.match(byId.get('spiritual-protectors').source.label, /2026/);
  assert.deepEqual(headings['spiritual-protectors'].slice(1), ['Distract', 'Hinder', 'Strike']);
  assert.deepEqual(find('protectors', { category: 'feature' }).sort(),
    ['ancestral-protectors', 'spiritual-protectors']);
});

test('all cards keep every effect, a mechanic heading, both names and the source across views', () => {
  globalThis.window = { location: { origin: 'https://demo.invalid' } };
  try {
    assert.equal(Object.keys(headings).length, conditions.length);
    for (const c of conditions) {
      assert.equal(headings[c.id].length, c.effects.length, c.id);
      const groups = sections(c);
      assert.ok(groups.every(g => g.title && g.text.every(t => t.trim())));
      assert.deepEqual(groups.flatMap(g => g.text).sort(), c.effects.flatMap(t => t.split(' · ')).sort());
      const panel = conditionCard(c);
      const detail = conditionCard(c, undefined, { headingTag: 'h1' });
      assert.equal(detail.replace('<h1 ', '<h2 ').replace('</h1>', '</h2>'), panel);
      assert.ok(panel.includes(c.thai) && panel.includes(c.name) && panel.includes(c.source.label));
      assert.equal(panel.includes('legacy-tag'), c.legacy);
    }
    assert.match(conditionCard(byId.get('exhaustion'), { id: 'exhaustion', level: 6 }), /เสียชีวิต/);
  } finally { delete globalThis.window; }
});

test('keywords remain escaped and distinguish bonuses, penalties, damage, defenses and dice', () => {
  const html = emphasize('<i>Disadvantage Advantage Resistance Fire Critical Hit 1d6</i>');
  assert.ok(!html.includes('<i>'));
  for (const tone of ['positive', 'negative', 'defense', 'damage', 'critical', 'number']) {
    assert.ok(html.includes('rule-' + tone), tone);
  }
  assert.match(html, /rule-negative">Disadvantage/);
  assert.match(html, /rule-critical">Critical Hit/);
  assert.match(html, /rule-number">1d6/);
  assert.doesNotMatch(emphasize('Poisoned'), /strong/);
});

test('searchCatalog supports alias prefix and >=3-char substring matches without breaking short queries', () => {
  assert.ok(find('read').includes('holding-action'));
  assert.ok(find('radiant').includes('radiant-soul'));
  assert.ok(find('radiant').includes('radiant-consumption'));
  assert.ok(find('burn').includes('on-fire'));
  assert.ok(find('blood').includes('wounded'));
  assert.ok(find('heroic').includes('inspired'));

  // Substring match inside aliases works for >= 3 characters.
  assert.ok(find('inspiration').includes('inspired'));
  assert.ok(find('radiance').includes('radiant-consumption'));
  assert.ok(find('fear').includes('cause-of-fear'));

  // 1-2 character queries must not spuriously match mid-word substrings.
  assert.ok(!find('AC').includes('incapacitated'));
  assert.ok(!find('ur').includes('on-fire'));
  assert.ok(!find('ur').includes('hexblades-curse'));

  // Exact shortcuts remain ahead of prefix matches.
  assert.equal(find('dis')[0], 'disadvantage');
  assert.equal(find('ma')[0], 'mage-armor');
});
