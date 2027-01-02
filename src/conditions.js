import { extraStatuses } from './extra-statuses.js';
import { extensionIconUrl } from './constants.js';

const basicRules = 'https://www.dndbeyond.com/sources/dnd/br-2024';
const glossary = `${basicRules}/rules-glossary`;
const play = `${basicRules}/playing-the-game`;
const spells = `${basicRules}/spell-descriptions`;
const classes = `${basicRules}/character-classes`;
const xanathar = 'https://www.dndbeyond.com/sources/dnd/xgte';
const multiverse = 'https://www.dndbeyond.com/sources/dnd/motm';
const aasimar = ['Player’s Handbook 2024 · Aasimar · หน้า 186', 'https://roll20.net/compendium/dnd5e/Races%3AAasimar?expansion=32231'];
const spellSections = {
  baned: 'Bane', blessed: 'Bless', blink: 'Blink', blur: 'Blur', confused: 'Confusion',
  'bulls-strength': 'EnhanceAbility', 'cats-grace': 'EnhanceAbility', 'eagles-splendor': 'EnhanceAbility',
  'foxs-cunning': 'EnhanceAbility', 'owls-wisdom': 'EnhanceAbility',
  'divine-favor': 'DivineFavor', entangled: 'Entangle', hasted: 'Haste', hex: 'Hex', 'mage-armor': 'MageArmor',
  'mirror-image': 'MirrorImage', sanctuary: 'Sanctuary', 'shield-of-faith': 'ShieldofFaith',
  'spirit-guardians': 'SpiritGuardians', 'warding-bond': 'WardingBond',
  slowed: 'Slow', 'death-ward': 'DeathWard', heroism: 'Heroism', disguised: 'DisguiseSelf', shield: 'Shield',
};

const sourceDetails = {
  'absorb-elements': ['Elemental Evil Player’s Companion · 2015', 'https://www.dndbeyond.com/spells/2368-absorb-elements'],
  bladesong: ['Heroes of Faerûn · 2025', 'https://www.dndbeyond.com/sources/dnd/frhof/character-options#BladesingerWizard'],
  'frenzied-rage': ['Path of the Berserker · 2024', `${classes}#Level3Frenzy`],
  'radiant-soul': aasimar,
  'radiant-consumption': aasimar,
  'necrotic-shroud': aasimar,
  suffocating: ['Rules Glossary · 2024', `${glossary}#SuffocationHazard`],
  wildshape: ['Druid · 2024', `${classes}#Level2WildShape`],
  advantage: ['Playing the Game · 2024', `${play}#AdvantageDisadvantage`],
  disadvantage: ['Playing the Game · 2024', `${play}#AdvantageDisadvantage`],
  'bleeding-out': ['Death Saving Throws · 2024', `${play}#DeathSavingThrows`],
  dead: ['Rules Glossary · 2024', `${glossary}#Dead`],
  'dodge-action': ['Rules Glossary · 2024', `${glossary}#DodgeAction`],
  flying: ['Rules Glossary · 2024', `${glossary}#Flying`],
  'holding-action': ['Rules Glossary · 2024', `${glossary}#ReadyAction`],
  inspired: ['Playing the Game · 2024', `${play}#HeroicInspiration`],
  'on-fire': ['Rules Glossary · 2024', `${glossary}#BurningHazard`],
  possessed: ['Rules Glossary · 2024', `${glossary}#Possession`],
  raging: ['Barbarian · 2024', `${classes}#Level1Rage`],
  'reaction-used': ['Rules Glossary · 2024', `${glossary}#Reaction`],
  stabilized: ['Stabilizing a Character · 2024', `${play}#StabilizingaCharacter`],
  truesight: ['Rules Glossary · 2024', `${glossary}#Truesight`],
  wounded: ['Rules Glossary · 2024', `${glossary}#Bloodied`],
  'armor-of-agathys': ['Player’s Handbook · 2024', 'https://roll20.net/compendium/dnd5e/Spells%3AArmor%20of%20Agathys?expansion=32231'],
  'compelled-duel': ['Player’s Handbook · 2024', 'https://roll20.net/compendium/dnd5e/Spells%3ACompelled%20Duel?expansion=32231'],
  'bears-endurance': ['Player’s Handbook · 2014', 'https://www.dndbeyond.com/spells/2083-enhance-ability'],
  'ancestral-protectors': ['Xanathar’s Guide to Everything · 2017', `${xanathar}/subclasses#PathoftheAncestralGuardian`],
  'spiritual-protectors': ['World of Warcraft · 2026', 'https://www.dndbeyond.com/posts/2254-ready-your-champion-all-9-world-of-warcraft'],
  'cause-of-fear': ['Xanathar’s Guide to Everything · 2017', 'https://www.dndbeyond.com/spells/14758-cause-fear'],
  'hexblades-curse': ['Xanathar’s Guide to Everything · 2017', `${xanathar}/subclasses#TheHexblade`],
  'insightful-fighting': ['Xanathar’s Guide to Everything · 2017', `${xanathar}/subclasses#Inquisitive`],
  'slayers-prey': ['Xanathar’s Guide to Everything · 2017', `${xanathar}/subclasses#MonsterSlayer`],
  'symbiotic-entity': ['Tasha’s Cauldron of Everything · 2020', 'https://www.dndbeyond.com/sources/dnd/tcoe/druid#CircleofSpores'],
  'shell-defense': ['Monsters of the Multiverse · 2022', `${multiverse}/fantastical-races-continued#Tortle`],
  shifted: ['Eberron: Forge of the Artificer · 2025', 'https://www.dndbeyond.com/species/2048554-shifter'],
};

function statusSource(id) {
  const details = sourceDetails[id];
  if (details) return { label: details[0], url: details[1] };
  if (spellSections[id]) return { label: 'Spell Descriptions · 2024', url: `${spells}#${spellSections[id]}` };
  return { label: 'เครื่องหมายช่วยติดตามในแอป' };
}

const coreConditions = [
  ['blinded', 'Blinded', 'ตาบอด', '#8ebcf8', 'มองไม่เห็น', [
    'มองไม่เห็น และพลาด Ability Check ที่ต้องอาศัยการมองเห็นโดยอัตโนมัติ',
    'คุณโจมตีด้วย Disadvantage ส่วนการโจมตีใส่คุณได้ Advantage',
  ]],
  ['charmed', 'Charmed', 'ถูกเสน่ห์', '#f6a3ba', 'โจมตีผู้ใช้เสน่ห์ไม่ได้', [
    'โจมตีผู้ที่ทำให้คุณติดสถานะนี้ไม่ได้ และเลือกเขาเป็นเป้าหมายของความสามารถหรือผลเวทมนตร์ที่สร้างความเสียหายไม่ได้',
    'ผู้ใช้เสน่ห์ได้ Advantage ใน Ability Check ที่ใช้ปฏิสัมพันธ์ทางสังคมกับคุณ',
  ]],
  ['deafened', 'Deafened', 'หูหนวก', '#b6bff2', 'ไม่ได้ยินเสียง', [
    'ไม่ได้ยิน และพลาด Ability Check ที่ต้องอาศัยการได้ยินโดยอัตโนมัติ',
  ]],
  ['exhaustion', 'Exhaustion', 'อ่อนล้า', '#ffb66d', 'ผลสะสมตามระดับ', [
    'หักผล D20 Test (Ability Check, Attack Roll และ Saving Throw) ลง 2 ต่อระดับ',
    'Speed ลดลง 5 ฟุตต่อระดับ และเสียชีวิตเมื่อถึงระดับ 6',
    'จบ Long Rest ลดลง 1 ระดับ เมื่อเหลือ 0 สถานะนี้สิ้นสุด',
  ]],
  ['frightened', 'Frightened', 'หวาดกลัว', '#e3a6f3', 'เข้าใกล้ต้นเหตุโดยสมัครใจไม่ได้', [
    'มี Disadvantage ใน Attack Roll และ Ability Check ตราบที่ต้นเหตุของความกลัวอยู่ในแนวสายตา',
    'เคลื่อนที่เข้าใกล้ต้นเหตุโดยสมัครใจไม่ได้',
  ]],
  ['grappled', 'Grappled', 'ถูกจับกุมตัว', '#f8bf82', 'Speed 0 · โจมตีคนอื่นเสียเปรียบ', [
    'Speed เป็น 0 และเพิ่มขึ้นไม่ได้',
    'ทอย Attack Roll ด้วย Disadvantage เมื่อโจมตีเป้าหมายอื่นที่ไม่ใช่ผู้จับคุณ',
    'ผู้จับลากหรืออุ้มคุณได้ โดยเสียการเคลื่อนที่เพิ่ม 1 ฟุตต่อทุกฟุต เว้นแต่คุณเป็น Tiny หรือเล็กกว่าผู้จับอย่างน้อย 2 ขนาด',
    'สถานะสิ้นสุดเมื่อคุณหลุดจากการจับ ผู้จับปล่อยหรือติด Incapacitated หรือทั้งคู่อยู่ห่างกันเกินระยะจับ',
  ]],
  ['incapacitated', 'Incapacitated', 'หมดความสามารถ', '#ff9f91', 'ใช้ Action หรือ Reaction ไม่ได้', [
    'ใช้ Action, Bonus Action หรือ Reaction ไม่ได้ และพูดไม่ได้',
    'Concentration สิ้นสุด และทอย Initiative ด้วย Disadvantage หากติดสถานะนี้ขณะทอย',
  ]],
  ['invisible', 'Invisible', 'ล่องหน', '#8eddec', 'ผู้อื่นอาจรู้ตำแหน่งคุณแม้มองไม่เห็น', [
    'ได้ Advantage หากติดสถานะนี้ขณะทอย Initiative',
    'ตัวคุณและอุปกรณ์ที่สวมหรือถืออยู่ถูกบดบัง ผลที่ต้องเห็นเป้าหมายใช้กับคุณไม่ได้ เว้นแต่ผู้สร้างผลจะมองเห็นคุณ',
    'คุณโจมตีด้วย Advantage และการโจมตีใส่คุณมี Disadvantage สิทธิ์นี้ใช้เมื่ออีกฝ่ายมองไม่เห็นคุณ',
  ]],
  ['paralyzed', 'Paralyzed', 'อัมพาต', '#f2a3b6', 'ขยับไม่ได้ · Critical ในระยะ 5 ฟุต', [
    'ติด Incapacitated และ Speed เป็น 0 ซึ่งเพิ่มขึ้นไม่ได้',
    'พลาด Strength และ Dexterity Saving Throw อัตโนมัติ การโจมตีใส่คุณได้ Advantage',
    'การโจมตีที่โดนคุณเป็น Critical Hit หากผู้โจมตีอยู่ในระยะ 5 ฟุต',
  ]],
  ['petrified', 'Petrified', 'กลายเป็นหิน', '#b5c4cf', 'กลายเป็นวัตถุแข็ง · ต้านดาเมจ', [
    'แปรสภาพเป็นวัตถุแข็งพร้อมอุปกรณ์ธรรมดาที่สวมหรือถืออยู่ น้ำหนักเพิ่มเป็น 10 เท่า และหยุดแก่',
    'ติด Incapacitated และ Speed เป็น 0 ซึ่งเพิ่มขึ้นไม่ได้ พลาด Strength และ Dexterity Saving Throw อัตโนมัติ',
    'การโจมตีใส่คุณได้ Advantage คุณต้านทานความเสียหายทุกชนิดและมีภูมิคุ้มกันต่อสถานะ Poisoned',
  ]],
  ['poisoned', 'Poisoned', 'ติดพิษ', '#aee3a2', 'โจมตีและ Ability Check เสียเปรียบ', [
    'ทอย Attack Roll และ Ability Check ด้วย Disadvantage',
  ]],
  ['prone', 'Prone', 'ล้มคว่ำ', '#f5ca88', 'คลานหรือลุก · โจมตีเสียเปรียบ', [
    'ขณะล้มเคลื่อนที่ได้ด้วยการคลาน การลุกใช้การเคลื่อนที่ครึ่งหนึ่งของ Speed (ปัดลง) และสิ้นสุดสถานะ ลุกเองไม่ได้ถ้า Speed เป็น 0',
    'การโจมตีของคุณมี Disadvantage',
    'ผู้โจมตีที่อยู่ในระยะ 5 ฟุตได้ Advantage เมื่อโจมตีใส่คุณ ผู้โจมตีที่ไกลกว่านั้นมี Disadvantage',
  ]],
  ['restrained', 'Restrained', 'ถูกพันธนาการ', '#f2b292', 'Speed 0 · เซฟ DEX เสียเปรียบ', [
    'Speed เป็น 0 และเพิ่มขึ้นไม่ได้',
    'คุณโจมตีด้วย Disadvantage ส่วนการโจมตีใส่คุณได้ Advantage',
    'ทอย Dexterity Saving Throw ด้วย Disadvantage',
  ]],
  ['stunned', 'Stunned', 'มึนงง', '#f5df8c', 'หมดความสามารถ · พลาดเซฟ STR และ DEX', [
    'ติด Incapacitated',
    'พลาด Strength และ Dexterity Saving Throw อัตโนมัติ',
    'การโจมตีใส่คุณได้ Advantage',
  ]],
  ['unconscious', 'Unconscious', 'หมดสติ', '#c0b6ff', 'หมดสติและล้มคว่ำ', [
    'ติด Incapacitated และ Prone ทำของที่ถืออยู่ตก Speed เป็น 0 และเพิ่มขึ้นไม่ได้ เมื่อฟื้นสติยังคง Prone',
    'ไม่รับรู้สิ่งรอบตัว และพลาด Strength กับ Dexterity Saving Throw อัตโนมัติ',
    'ผู้โจมตีได้ Advantage และถ้าอยู่ห่างจากคุณไม่เกิน 5 ฟุต การโจมตีที่โดนจะเป็น Critical Hit · ถ้าอยู่ไกลกว่า 5 ฟุตและคุณยัง Prone ผล Disadvantage จาก Prone จะหักล้าง Advantage นี้',
  ]],
  ['concentration', 'Concentration', 'กำลังคงสมาธิ', '#88e9d4', 'เสียหายแล้วต้องทอยเซฟ CON', [
    'เมื่อรับความเสียหาย แม้ Temporary HP จะรับไว้ทั้งหมด ต้องทอย Constitution Saving Throw เพื่อคงสมาธิ ใช้ค่าที่สูงกว่าระหว่าง 10 กับครึ่งหนึ่งของความเสียหาย (ปัดลง) สูงสุด DC 30',
    'สมาธิเดิมสิ้นสุดทันทีที่เริ่มร่ายเวทหรือเริ่มใช้ความสามารถอื่นที่ต้องคงสมาธิ · เมื่อพลาดเซฟคงสมาธิ ติด Incapacitated เสียชีวิต หรือยุติสมาธิเอง ผลที่ต้องคงสมาธิจะสิ้นสุดลง',
  ]],
].map(([id, name, thai, color, summary, effects]) => ({
  id, name, thai, color, summary, effects, kind: 'condition', legacy: false,
  source: { label: 'Rules Glossary · 2024', url: `${glossary}#${name}${id === 'concentration' ? '' : 'Condition'}` },
}));

const categoryColors = {
  roll: '#abd8ff',
  feature: '#f1c478',
  spell: '#bfb5ff',
  legacy: '#e7b0f0',
  marker: '#a1dfc9',
};

export const categories = [
  { id: 'all', label: 'ทั้งหมด' },
  { id: 'active', label: 'ติดอยู่' },
  { id: 'pinned', label: 'ปักหมุด' },
  { id: 'condition', label: 'Condition' },
  { id: 'spell', label: 'เวท' },
  { id: 'feature', label: 'ความสามารถ' },
  { id: 'roll', label: 'ทอยเต๋า' },
  { id: 'marker', label: 'เครื่องหมาย' },
];

export const conditions = [
  ...coreConditions,
  ...extraStatuses.map(([id, name, thai, kind, summary, ...effects]) => ({
    id, name, thai, summary, kind: kind === 'legacy' ? 'spell' : kind, legacy: kind === 'legacy',
    color: categoryColors[kind], effects, source: statusSource(id),
  })),
];

export const byId = new Map(conditions.map((condition) => [condition.id, condition]));
export { extensionIconUrl };
const statusArtworkVersions = new Map([
  'absorb-elements', 'death-ward', 'disguised', 'frenzied-rage',
  'heroism', 'necrotic-shroud', 'radiant-consumption',
  'radiant-soul', 'shield', 'slowed', 'suffocating', 'wildshape',
].map(id => [id, 'status-artwork-33']));
statusArtworkVersions.set('hexblades-curse', 'status-artwork-40');
statusArtworkVersions.set('bladesong', 'status-artwork-39');
const iconVersions = new Map([
  ['charmed', 'uncropped'],
  ['frightened', 'uncropped'],
  ['unconscious', 'uncropped'],
  ['dead', 'mono-skull'],
  ...statusArtworkVersions,
]);
export const iconUrl = (id) => new URL(`/badges/v2/${id}.png?v=${iconVersions.get(id) ?? 'original150'}`, window.location.origin).href;
const badgeId = ({ id, level }) => id === 'exhaustion' && level ? `${id}-${level}` : id;
export const badgeImageUrl = (status) => iconUrl(badgeId(status));
export const mapBadgeImageUrl = (status) => new URL(`/badges/framed/${badgeId(status)}.png?v=frameless-384-${statusArtworkVersions.get(status.id) ?? 'original'}`, window.location.origin).href;
