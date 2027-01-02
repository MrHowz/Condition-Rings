import { conditions } from './conditions.js';

// Keep shortcuts explicit. Descriptions and internal artwork IDs are not names.
export const aliases = {
  advantage: ['adv'], disadvantage: ['dis'], 'hexblades-curse': ['hbc'],
  'shield-of-faith': ['sof'], 'armor-of-agathys': ['aoa'], 'spirit-guardians': ['sg'],
  'mage-armor': ['ma'], 'absorb-elements': ['ae'], 'death-ward': ['dw'],
  'divine-favor': ['df'], 'mirror-image': ['mi'], 'warding-bond': ['wb'],
  'radiant-soul': ['hw', 'radiant soul'], 'radiant-consumption': ['inner radiance', 'radiant consumption'],
  concentration: ['conc'], exhaustion: ['exh'], 'holding-action': ['ready'],
  'cause-of-fear': ['cause of fear'], 'on-fire': ['burning'], wounded: ['bloodied'],
  inspired: ['heroic inspiration'], disguised: ['disguise self'], confused: ['confusion'],
  slowed: ['slow'], hasted: ['haste'], entangled: ['entangle'], baned: ['bane'],
  blessed: ['bless'], raging: ['rage'], wildshape: ['ws'], shifted: ['shifting', 'shifter'],
  'ancestral-protectors': ['ancestral guardian'],
  'spiritual-protectors': ['spiritual guardian', 'distract', 'hinder'],
};

export function normalize(text) {
  return text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
}

const index = conditions.map(condition => ({
  condition,
  names: [normalize(condition.name), normalize(condition.thai)],
  shortcuts: (aliases[condition.id] ?? []).map(normalize),
}));

export function searchCatalog(input, { category, hideLegacy, pinned, active }) {
  const query = normalize(input);
  const ranks = [[], [], [], [], [], []];
  for (const { condition, names, shortcuts } of index) {
    const { id, legacy, kind } = condition;
    if (hideLegacy && legacy && !active.has(id)) continue;
    if (category === 'active' ? !active.has(id)
      : category === 'pinned' ? !pinned.has(id)
      : category !== 'all' && category !== kind) continue;
    if (!query) {
      if (!input.trim()) ranks[0].push(condition);
    } else if (names.includes(query)) ranks[0].push(condition);
    else if (shortcuts.includes(query)) ranks[1].push(condition);
    else if (names.some(name => name.startsWith(query))) ranks[2].push(condition);
    else if (shortcuts.some(shortcut => shortcut.startsWith(query))) ranks[3].push(condition);
    else if (!/^[a-z]{1,2}$/.test(query) && names.some(name => name.includes(query))) ranks[4].push(condition);
    else if (query.length >= 3 && shortcuts.some(shortcut => shortcut.includes(query))) ranks[5].push(condition);
  }
  return ranks.flat();
}
