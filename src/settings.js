import project from '../package.json' with { type: 'json' };
import {
  defaults, directions, ranges, sameLayout, ICON_CHANNEL, iconSettings, readIconsState, saveIcons,
} from './room-icons.js';
import { ringLayout } from './model.js';
import { effectQualities, statusEffects, supportsAnimation } from './status-effects.js';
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
        <h3 id="effect-quality-label">ความละเอียดเอฟเฟกต์ <small>เฉพาะเครื่องนี้</small></h3>
        <div class="segmented effect-quality" role="group" aria-labelledby="effect-quality-label">
          ${[...effectQualities].map(([key, { label, pixels }]) =>
            `<button type="button" data-effect-quality="${key}">${label}<span>${pixels} px</span></button>`
          ).join('')}
        </div>
        <p class="quality-note">หากภาพกระตุก ลองลดความละเอียดเป็น 1024 หรือ 512 px</p>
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
        <h3>ไอคอนสถานะ <small>เฉพาะฉัน</small></h3>
        <p id="layout-note"></p>
        <div class="layout-sample" aria-label="ตัวอย่างการจัดวางไอคอน">
          <div class="sample-token" aria-hidden="true">W</div>
          <div class="sample-icons" aria-hidden="true">${samples.map(id => badge(id, undefined, { lazy: true })).join('')}</div>
        </div>
        <fieldset id="room-fields" disabled>
          <legend class="sr-only">รูปแบบไอคอนของคุณ</legend>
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
        <button id="layout-save" type="button">บันทึกสำหรับฉัน</button>
      </div>
    </footer>
  </section>`;
}

function preview(page, draft) {
  const sample = page.querySelector('.layout-sample');
  if (!sample || !sample.clientWidth || !sample.clientHeight) return;
  const width = 100;
  const size = width * (draft.size / 100);
  const slots = ringLayout({ x: 0, y: 0, width, height: width, size }, samples.length, draft);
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

export function iconControls(page, obr, changed, storage) {
  const demo = !obr.isAvailable;
  let playerId = demo ? 'demo' : undefined;
  let persisted = true;
  let syncedFromHost = false;
  let saved = defaults;
  if (demo) {
    const initial = readIconsState(playerId, storage);
    if (!initial.readable) persisted = false;
    saved = initial.layout;
  }
  let draft = { ...saved };
  const fields = page.querySelector('#room-fields');
  const message = page.querySelector('#layout-message');
  const save = page.querySelector('#layout-save');
  const reset = page.querySelector('#layout-reset');
  const inputs = [...fields.querySelectorAll('[data-layout-key]')];

  function paint() {
    fields.disabled = !playerId;
    page.querySelector('#layout-actions').hidden = !playerId;
    save.disabled = sameLayout(saved, draft);
    reset.disabled = sameLayout(defaults, draft);
    page.querySelector('#layout-note').textContent = 'มีผลเฉพาะคุณในเบราว์เซอร์นี้ทุกห้อง';
    for (const input of inputs) {
      const value = draft[input.dataset.layoutKey];
      input.value = String(value);
      const output = fields.querySelector(`output[for="${input.id}"]`);
      if (output) output.value = value + '%';
    }
    preview(page, draft);
  }

  function connect(id) {
    playerId = demo ? 'demo' : (id ?? obr.player.id);
    const { layout, readable, stored } = readIconsState(playerId, storage);
    if (!readable) persisted = false;
    if (readable && (stored || !syncedFromHost)) {
      saved = layout;
      draft = { ...saved };
      changed(saved);
    } else if (!syncedFromHost && persisted) {
      saved = layout;
      draft = { ...saved };
      changed(saved);
    }
    paint();
  }

  function sync(layout) {
    if (!layout || typeof layout !== 'object') return;
    const clean = iconSettings(layout);
    syncedFromHost = true;
    const dirty = !sameLayout(saved, draft);
    saved = clean;
    if (!dirty) draft = { ...saved };
    changed(saved);
    paint();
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
    message.textContent = sameLayout(draft, saved) ? '' : 'กดบันทึกเพื่อใช้ค่าเริ่มต้นของคุณ';
    paint();
  };
  save.onclick = async () => {
    if (fields.disabled || sameLayout(saved, draft)) return;
    const { layout, persisted: ok } = saveIcons(playerId, draft, storage);
    persisted = ok;
    saved = layout;
    changed(layout);
    paint();
    message.textContent = persisted ? 'บันทึกสำหรับคุณแล้ว' : 'ใช้ชั่วคราว เบราว์เซอร์ไม่อนุญาตให้บันทึก';
    if (!demo) {
      try {
        await obr.broadcast.sendMessage(ICON_CHANNEL, { playerId, layout }, { destination: 'LOCAL' });
      } catch {
        message.textContent = persisted ? 'บันทึกแล้ว หากไอคอนไม่เปลี่ยนให้โหลดหน้าใหม่' : 'ใช้ค่าไม่ได้ กรุณาลองอีกครั้ง';
      }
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
  if (typeof ResizeObserver !== 'undefined' && sampleBox) {
    new ResizeObserver(() => preview(page, draft)).observe(sampleBox);
  }
  paint();
  return {
    connect,
    sync,
    show() {
      if (playerId && persisted) connect();
      hydrate(sampleBox ?? page);
      if (details?.open) hydrate(details);
      draft = { ...saved };
      message.textContent = '';
      paint();
      const body = page.querySelector('.settings-body');
      if (body) body.scrollTop = 0;
    },
  };
}
