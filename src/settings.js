import project from '../package.json' with { type: 'json' };
import { defaults, directions, ranges, sameLayout, saveRoomIcons, watchRoomIcons } from './room-icons.js';
import { ringLayout } from './model.js';
import { statusEffects, supportsAnimation } from './status-effects.js';
import { byId } from './conditions.js';
import { escapeHtml } from './html.js';
import { badge } from './view.js';

const labels = { size: 'ขนาดไอคอน', gap: 'ช่องไฟระหว่างไอคอน', distance: 'ระยะจากขอบโทเคน' };
const samples = ['poisoned', 'restrained', 'hex', 'blinded', 'frightened', 'prone'];

export function settingsPage() {
  return `<section id="settings-page" aria-label="ตั้งค่า" hidden>
    <header>
      <button type="button" id="settings-back" aria-label="กลับไปยังรายการสถานะ">‹ กลับ</button>
      <h2>ตั้งค่า</h2>
      <small class="app-version">เวอร์ชัน ${escapeHtml(project.version)}</small>
    </header>
    <div class="settings-body">
      <section>
        <h3>ทั่วไป <small>เฉพาะเครื่องนี้</small></h3>
        <label class="setting-toggle">
          <input type="checkbox" id="hide-legacy">
          <span>ซ่อนสถานะ Legacy 2014</span>
        </label>
      </section>
      <section>
        <h3 id="effect-mode-label">เอฟเฟกต์บนแผนที่ <small>เฉพาะเครื่องนี้</small></h3>
        <div class="segmented" role="group" aria-labelledby="effect-mode-label">
          <button type="button" data-effect-mode="animated">แอนิเมชัน</button>
          <button type="button" data-effect-mode="static">ภาพนิ่ง</button>
          <button type="button" data-effect-mode="off">ปิด</button>
        </div>
        <details id="individual-effects">
          <summary>ตั้งค่ารายเอฟเฟกต์ <span id="effect-count"></span></summary>
          <p id="effect-limit"></p>
          ${[...statusEffects].map(([id, art]) => `<label class="effect-option">
            ${badge(id, undefined, { lazy: true })}<span>${escapeHtml(byId.get(id).name)}</span>
            <select data-effect-id="${id}">
              ${supportsAnimation(art) ? '<option value="animated">แอนิเมชัน</option>' : '<option value="auto">เฉพาะโหมดภาพนิ่ง</option>'}
              <option value="static">ภาพนิ่ง</option><option value="off">ปิด</option>
            </select>
          </label>`).join('')}
          <button id="reset-effects" type="button">คืนค่าเอฟเฟกต์ทั้งหมด</button>
        </details>
      </section>
      <section class="room-section">
        <h3>ไอคอนสถานะ <small>ทั้งห้อง · GM</small></h3>
        <p id="layout-note"></p>
        <div class="layout-sample" aria-label="ตัวอย่างการจัดวางไอคอน">
          <div class="sample-token" aria-hidden="true">W</div>
          <div class="sample-icons" aria-hidden="true">${samples.map(id => badge(id, undefined, { lazy: true })).join('')}</div>
        </div>
        <fieldset id="room-fields" disabled>
          <legend class="sr-only">รูปแบบไอคอนของห้อง</legend>
          ${Object.entries(ranges).map(([key, [min, max]]) =>
            `<label for="layout-${key}">${labels[key]}<output for="layout-${key}"></output></label>
             <input type="range" min="${min}" max="${max}" id="layout-${key}" data-layout-key="${key}">`).join('')}
          <label for="layout-start">ตำแหน่งเริ่มต้น
            <select id="layout-start" data-layout-key="start">
              ${directions.map((name, index) => `<option value="${index * 45}">${name}</option>`).join('')}
            </select>
          </label>
        </fieldset>
        <p class="layout-units">ขนาดเทียบกับด้านสั้นของโทเคน ช่องไฟและระยะจากขอบเทียบกับขนาดไอคอน</p>
      </section>
    </div>
    <footer>
      <p id="layout-message" role="status"></p>
      <div id="layout-actions" hidden>
        <button id="layout-reset" type="button">คืนค่าเริ่มต้น</button>
        <button id="layout-save" type="button">บันทึกทั้งห้อง</button>
      </div>
    </footer>
  </section>`;
}

function preview(page, draft) {
  const width = 100;
  const size = width * (draft.size / 100);
  const slots = ringLayout({ x: 0, y: 0, width, height: width, size }, samples.length, draft);
  const sample = page.querySelector('.layout-sample');
  const scale = Math.min(1,
    (sample.clientWidth / 2 - 4) / Math.max(...slots.map(p => Math.abs(p.x) + size / 2)),
    (sample.clientHeight / 2 - 4) / Math.max(...slots.map(p => Math.abs(p.y) + size / 2)));
  if (scale <= 0) return;
  page.querySelector('.sample-token').style.transform = `translate(-50%, -50%) scale(${scale})`;
  page.querySelectorAll('.sample-icons img').forEach((img, i) => {
    img.style.width = img.style.height = size * scale + 'px';
    img.style.transform = `translate(-50%, -50%) translate(${slots[i].x * scale}px, ${slots[i].y * scale}px)`;
  });
}

export function roomControls(page, obr, changed) {
  const demo = !obr.isAvailable;
  let role = demo ? 'GM' : undefined;
  let loaded = demo;
  let loadFailed = false;
  let busy = false;
  let roomId;
  let saved = defaults;
  let draft = { ...saved };
  const fields = page.querySelector('#room-fields');
  const message = page.querySelector('#layout-message');
  const save = page.querySelector('#layout-save');
  const reset = page.querySelector('#layout-reset');
  const inputs = [...fields.querySelectorAll('[data-layout-key]')];

  function paint() {
    const allowed = loaded && role === 'GM';
    fields.disabled = !allowed || busy;
    page.querySelector('#layout-actions').hidden = !allowed;
    save.disabled = busy || sameLayout(saved, draft);
    reset.disabled = busy || sameLayout(defaults, draft);
    page.querySelector('#layout-note').textContent = loadFailed ? 'โหลดค่าห้องไม่ได้ ลองเปิดแผงใหม่'
      : !loaded ? 'กำลังโหลดค่าของห้อง…'
      : demo ? 'ทดลองในเดโมเท่านั้น โหลดหน้าใหม่เพื่อเริ่มต้นใหม่'
      : allowed ? 'ตรวจตัวอย่างก่อนบันทึก การเปลี่ยนแปลงมีผลกับทุกคน'
      : 'ดูค่าได้ทุกคน เฉพาะ GM ที่แก้ไขได้';
    for (const input of inputs) {
      const value = draft[input.dataset.layoutKey];
      input.value = String(value);
      const output = fields.querySelector(`output[for="${input.id}"]`);
      if (output) output.value = value + '%';
    }
    preview(page, draft);
  }

  function receive(layout) {
    const conflict = loaded && !sameLayout(saved, draft) && !sameLayout(draft, layout);
    loadFailed = false;
    loaded = true;
    saved = layout;
    draft = { ...saved };
    message.textContent = conflict ? 'ค่าห้องเปลี่ยนแล้ว กรุณาตรวจค่าใหม่' : '';
    changed(saved);
    paint();
  }

  function connect() {
    if (demo) return;
    roomId = obr.room.id;
    void watchRoomIcons(obr.room, receive).catch(() => {
      loadFailed = true;
      paint();
    });
  }

  fields.addEventListener('input', event => {
    const key = event.target.dataset.layoutKey;
    if (fields.disabled || !key) return;
    draft[key] = Number(event.target.value);
    message.textContent = sameLayout(draft, saved) ? '' : 'หากกดกลับ ค่าที่ยังไม่บันทึกจะถูกยกเลิก';
    paint();
  });
  reset.onclick = () => {
    draft = { ...defaults };
    message.textContent = sameLayout(draft, saved) ? '' : 'กดบันทึกเพื่อใช้ค่าเริ่มต้นทั้งห้อง';
    paint();
  };
  save.onclick = async () => {
    if (busy || !loaded || role !== 'GM' || sameLayout(saved, draft)) return;
    busy = true;
    message.textContent = 'กำลังบันทึก…';
    paint();
    const pending = draft;
    const previous = saved;
    try {
      const result = demo ? { layout: pending } : await saveRoomIcons(obr, roomId, previous, pending);
      if (result.conflict) {
        receive(result.layout);
        message.textContent = 'ค่าห้องเปลี่ยนแล้ว กรุณาตรวจค่าใหม่';
      } else if (previous === saved || sameLayout(saved, pending)) {
        receive(result.layout);
        message.textContent = demo ? 'อัปเดตเดโมแล้ว' : 'บันทึกทั้งห้องแล้ว';
      }
    } catch {
      message.textContent = 'บันทึกไม่ได้ ตรวจสิทธิ์แล้วลองอีกครั้ง';
    } finally {
      busy = false;
      paint();
    }
  };
  const details = page.querySelector('#individual-effects');
  const sampleBox = page.querySelector('.layout-sample');
  const hydrate = (root) => {
    if (!root) return;
    for (const img of root.querySelectorAll('img[data-src]')) {
      img.src = img.dataset.src;
      delete img.dataset.src;
    }
  };
  details?.addEventListener('toggle', () => {
    if (details.open) hydrate(details);
  });
  new ResizeObserver(() => preview(page, draft)).observe(sampleBox);
  paint();
  return {
    connect,
    role(next) {
      if (role === next) return;
      role = next;
      draft = { ...saved };
      message.textContent = '';
      paint();
    },
    show() {
      hydrate(sampleBox ?? page);
      if (details?.open) hydrate(details);
      draft = { ...saved };
      message.textContent = '';
      paint();
      page.querySelector('.settings-body').scrollTop = 0;
    },
  };
}
