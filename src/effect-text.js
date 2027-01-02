import { escapeHtml } from './html.js';

// One editorial heading for each effect paragraph in the source data.
export const headings = {
  blinded: ['การมองเห็น', 'การโจมตี'],
  charmed: ['ข้อจำกัด', 'การเข้าสังคม'],
  deafened: ['การได้ยิน'],
  exhaustion: ['การทอย', 'ความเร็วและชีวิต', 'การฟื้นตัว'],
  frightened: ['การทอย', 'การเคลื่อนที่'],
  grappled: ['ความเร็ว', 'การโจมตี', 'การลากหรืออุ้ม', 'สิ้นสุด'],
  incapacitated: ['การกระทำ', 'สมาธิและ Initiative'],
  invisible: ['Initiative', 'การมองเห็น', 'การโจมตี'],
  paralyzed: ['การเคลื่อนที่', 'การเซฟและการโจมตี', 'คริติคอล'],
  petrified: ['สภาพร่างกาย', 'การกระทำและการเซฟ', 'การป้องกัน'],
  poisoned: ['การทอย'],
  prone: ['การเคลื่อนที่', 'เมื่อโจมตี', 'เมื่อถูกโจมตี'],
  restrained: ['ความเร็ว', 'การโจมตี', 'การเซฟ'],
  stunned: ['การกระทำ', 'การเซฟ', 'เมื่อถูกโจมตี'],
  unconscious: ['สภาพร่างกาย', 'การรับรู้และการเซฟ', 'เมื่อถูกโจมตี'],
  concentration: ['เมื่อรับความเสียหาย', 'สิ้นสุด'],
  advantage: ['ผลการทอย', 'การหักล้าง', 'การทอยใหม่'],
  disadvantage: ['ผลการทอย', 'การหักล้าง', 'การทอยใหม่'],
  'ancestral-protectors': ['เป้าหมายและระยะเวลา', 'เมื่อโจมตีผู้อื่น'],
  'spiritual-protectors': ['เมื่อโจมตีโดน', 'Distract', 'Hinder', 'Strike'],
  'armor-of-agathys': ['เกราะและความเสียหาย', 'ระยะเวลา'],
  baned: ['การโจมตีและการเซฟ'],
  'bears-endurance': ['ความทนทาน'],
  'bleeding-out': ['Death Saving Throw', 'ผลสะสม', 'เมื่อรับความเสียหาย'],
  blessed: ['การโจมตีและการเซฟ'],
  blink: ['การข้ามระนาบ', 'การกลับมา', 'การรับรู้และปฏิสัมพันธ์'],
  blur: ['เมื่อถูกโจมตี'],
  'bulls-strength': ['การทดสอบพละกำลัง'],
  'cats-grace': ['การทดสอบความคล่องแคล่ว'],
  'cause-of-fear': ['ความกลัว', 'การเซฟซ้ำ'],
  'compelled-duel': ['การโจมตีและการเคลื่อนที่', 'ระยะเวลา'],
  confused: ['ต้นเทิร์น', 'ท้ายเทิร์น'],
  dead: ['การคืนชีพ', 'เมื่อกลับมามีชีวิต'],
  'divine-favor': ['ความเสียหายเพิ่ม'],
  'dodge-action': ['การป้องกัน'],
  'eagles-splendor': ['การทดสอบเสน่ห์'],
  entangled: ['พื้นที่และการเคลื่อนที่', 'การหลุดจากพันธนาการ'],
  flying: ['การตก'],
  'foxs-cunning': ['การทดสอบเชาวน์ปัญญา'],
  hasted: ['ความเร็วและการกระทำ', 'เมื่อเวทจบ'],
  hex: ['ความเสียหายเพิ่ม', 'การทดสอบความสามารถ', 'การย้ายคำสาป', 'ระยะเวลา'],
  'hexblades-curse': ['ความเสียหายเพิ่ม', 'คริติคอล', 'การฟื้น HP', 'ระยะเวลา'],
  highlighted: ['ผลบนแผนที่'],
  'holding-action': ['การตอบสนอง', 'การเตรียมเวท'],
  'insightful-fighting': ['Sneak Attack', 'ข้อจำกัดและระยะเวลา'],
  inspired: ['การทอยใหม่', 'ขีดจำกัด'],
  'mage-armor': ['การป้องกัน'],
  mark: ['ผลต่อเป้าหมาย'],
  'mirror-image': ['เมื่อถูกโจมตี', 'ข้อยกเว้นและระยะเวลา'],
  'on-fire': ['ความเสียหาย', 'การดับไฟ', 'ข้อยกเว้น'],
  'owls-wisdom': ['การทดสอบปัญญา'],
  possessed: ['การควบคุมร่าง'],
  raging: ['การต้านทาน', 'การทอย', 'ความเสียหายเพิ่ม', 'ข้อจำกัด', 'ระยะเวลา', 'Persistent Rage'],
  'reaction-used': ['ข้อจำกัด'],
  sanctuary: ['การคุ้มครอง', 'ระยะเวลา'],
  'shell-defense': ['การป้องกันและข้อจำกัด', 'การกระทำ'],
  'shield-of-faith': ['การป้องกัน'],
  shifted: ['ผลเมื่อแปลงร่าง', 'Beasthide', 'Longtooth', 'Swiftstride', 'Wildhunt'],
  'slayers-prey': ['ความเสียหายเพิ่ม'],
  'spirit-guardians': ['พื้นที่และการเซฟ', 'ความเสียหาย'],
  stabilized: ['การฟื้นตัว'],
  summoning: ['ผลต่อสิ่งอัญเชิญ'],
  'symbiotic-entity': ['ผลเสริม', 'สิ้นสุด'],
  truesight: ['การมองเห็น', 'ภาพลวงตา', 'ร่างจริงและระนาบ'],
  'warding-bond': ['การป้องกันและแบ่งความเสียหาย', 'ระยะเวลา'],
  wounded: ['เกณฑ์ HP'],
  slowed: ['ความเร็วและการป้องกัน', 'การกระทำ', 'การเซฟซ้ำ'],
  'death-ward': ['การป้องกันความตาย'],
  heroism: ['ความกลัว', 'พลังชีวิตชั่วคราว'],
  'frenzied-rage': ['ความเสียหายเพิ่ม'],
  'radiant-soul': ['ระยะเวลา', 'การบิน', 'ความเสียหายเพิ่ม'],
  'radiant-consumption': ['ระยะเวลา', 'แสง', 'ความเสียหายในรัศมี', 'ความเสียหายเพิ่ม'],
  'necrotic-shroud': ['ระยะเวลา', 'ความกลัว', 'ความเสียหายเพิ่ม'],
  disguised: ['รูปลักษณ์', 'การตรวจจับ'],
  wildshape: ['ระยะเวลา', 'ค่าสถิติ', 'ความชำนาญ', 'พลังชีวิต', 'การพูดและเวทมนตร์', 'อุปกรณ์'],
  bladesong: ['การป้องกันและความคล่องตัว', 'การโจมตี', 'สมาธิ', 'ระยะเวลา'],
  suffocating: ['ความอ่อนล้า'],
  shield: ['การป้องกัน'],
  'absorb-elements': ['การต้านทาน', 'ความเสียหายเพิ่ม'],
};

const keywords = /\b(?:Disadvantage|Advantage|Resistance|Immunity|Vulnerability|Temporary HP|Critical Hit|Acid|Bludgeoning|Cold|Fire|Force|Lightning|Necrotic|Piercing|Poison|Psychic|Radiant|Slashing|Thunder)\b|เสียเปรียบ|ได้เปรียบ|ต้านทาน|ภูมิคุ้มกัน|(?<![a-zA-Z0-9])[+−-]?(?:\d*[dD]\d+|\d+(?:–\d+)?)(?![a-zA-Z0-9])/g;
function tone(word) {
  if (/\d/.test(word)) return 'number';
  if (['Advantage', 'ได้เปรียบ', 'Temporary HP'].includes(word)) return 'positive';
  if (['Disadvantage', 'เสียเปรียบ', 'Vulnerability'].includes(word)) return 'negative';
  if (['Resistance', 'Immunity', 'ต้านทาน', 'ภูมิคุ้มกัน'].includes(word)) return 'defense';
  return word === 'Critical Hit' ? 'critical' : 'damage';
}

export function emphasize(text) {
  let start = 0;
  let html = '';
  for (const match of text.matchAll(keywords)) {
    html += escapeHtml(text.slice(start, match.index));
    html += `<strong class="rule-${tone(match[0])}">${escapeHtml(match[0])}</strong>`;
    start = match.index + match[0].length;
  }
  return html + escapeHtml(text.slice(start));
}

export function sections(condition) {
  const result = [];
  const durations = [];
  condition.effects.forEach((effect, i) => {
    const parts = effect.split(' · ');
    const text = [];
    for (const part of parts) {
      if (parts.length > 1 && /^(Concentration สูงสุด|เวทอยู่ได้)/.test(part)) durations.push(part);
      else text.push(part);
    }
    if (text.length) result.push({ title: headings[condition.id][i], text });
  });
  if (durations.length) result.push({ title: 'ระยะเวลา', text: durations });
  return result;
}
