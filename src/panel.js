import OBR from '@owlbear-rodeo/sdk';
import { byId, conditions, extensionIconUrl } from './conditions.js';
import { PANEL, isToken, ringLayout, statusesOf, writeStatus } from './model.js';
import { badge, conditionCard } from './view.js';
import { followTheme } from './theme.js';
import './style.css';

const app = document.querySelector('#app');
const demo = !OBR.isAvailable;
const fixedToken = new URLSearchParams(location.search).get('token');
const example = { id: 'demo', name: 'นักเดินทางแห่ง Ten-Towns', metadata: {} };
const initialConditions = [['exhaustion', 2], ['poisoned'], ['concentration']];
const searchText = (text) => text.toLowerCase().replace(/[’']/g, '').trim();
for (const [id, level] of initialConditions) writeStatus(example, id, true, level);

const state = {
  token: demo ? example : undefined,
  sceneReady: demo,
  editable: demo,
  condition: demo ? 'exhaustion' : undefined,
  pending: false,
};

function setup() {
  document.body.classList.toggle('demo', demo);
  app.innerHTML = `
    ${demo ? `<section class="demo-board" aria-label="แผนที่จำลอง">
      <div class="board-heading"><p>Icewind Dale</p><h2>เส้นทางสู่ Ten-Towns</h2></div>
      <div class="map-grid" aria-label="Token ตัวอย่าง">
        <div class="demo-ring" id="demo-ring">
          <div class="demo-token" title="ลาก Token เพื่อย้ายทั้งวงไอคอน"><span aria-hidden="true">W</span></div>
          <span class="token-caption">นักเดินทาง</span>
          <div class="markers" id="markers"></div>
        </div>
        <div class="map-help">ชี้เพื่อดูผลย่อ · คลิกเพื่ออ่านกฎ · ลากตรงกลางเพื่อขยับ Token</div>
      </div>
    </section>` : ''}
    <section class="panel" aria-label="แผงสถานะ">
      <header class="panel-header">
        <img width="38" height="38" alt="" src="${extensionIconUrl()}">
        <div><h1>Condition Rings</h1><p>${demo ? 'เดโมแผนที่ · D&D 2024' : 'สถานะบน Token · D&D 2024'}</p></div>
        ${fixedToken ? '<button class="close" type="button" aria-label="ปิดแผง">×</button>' : ''}
      </header>
      <div class="selection">
        <span id="token-name"></span><span id="count" class="count"></span>
      </div>
      <div class="panel-content" id="panel-content">
        <div class="search-bar" id="search-bar">
          <label class="sr-only" for="search">ค้นหาสถานะ</label>
          <input id="search" type="search" placeholder="ค้นหาสถานะ ไทย / English" autocomplete="off">
        </div>
        <div id="example-card" aria-live="polite"></div>
        <div id="conditions" class="conditions" aria-label="รายการสถานะ"></div>
      </div>
      <p id="message" class="message" role="status" hidden></p>
      <footer class="panel-footer">
        <a href="/credits.txt" target="_blank" rel="noopener noreferrer">SRD 5.2.1 · เครดิต</a>
      </footer>
    </section>`;

  document.querySelector('#search').addEventListener('input', renderCatalog);
  app.addEventListener('click', handleClick);
  if (demo) setupDrag();
  render();
}

function render() {
  const focused = document.activeElement;
  const { read, toggle, delta } = focused.dataset;
  const keyboardFocus = focused.matches(':focus-visible');
  const active = statusesOf(state.token);
  document.querySelector('#token-name').textContent = state.token?.name || (state.token ? 'Token' : state.sceneReady ? 'เลือก Token หนึ่งตัวบนแผนที่' : 'เปิดฉากใน Owlbear Rodeo ก่อน');
  const count = document.querySelector('#count');
  count.hidden = !state.token;
  count.textContent = `${active.length} สถานะ`;
  document.querySelector('#search-bar').hidden = !state.token;

  const detail = document.querySelector('#example-card');
  const condition = byId.get(state.condition);
  const conditionStatus = active.find(({ id }) => id === state.condition);
  detail.hidden = !condition || !state.token;
  detail.innerHTML = detail.hidden ? '' : conditionCard(condition, conditionStatus);
  if (conditionStatus?.level && state.editable) {
    detail.insertAdjacentHTML('beforeend', `<div class="stepper" aria-label="ปรับระดับอ่อนล้า">
      <span>ระดับอ่อนล้า</span>
      <button type="button" data-delta="-1" aria-label="ลดระดับอ่อนล้า" ${conditionStatus.level === 1 ? 'disabled' : ''} ${state.pending ? 'aria-disabled="true"' : ''}>−</button>
      <b>${conditionStatus.level}</b>
      <button type="button" data-delta="1" aria-label="เพิ่มระดับอ่อนล้า" ${conditionStatus.level === 6 ? 'disabled' : ''} ${state.pending ? 'aria-disabled="true"' : ''}>+</button>
    </div>`);
  }

  renderCatalog();
  if (demo) renderMap(active);
  if (!focused.isConnected) {
    const replacement = read ? app.querySelector(`[data-read="${read}"]`)
      : toggle ? app.querySelector(`[data-toggle="${toggle}"]`) ?? app.querySelector(`[data-read="${toggle}"]`)
      : delta ? app.querySelector(`[data-delta="${delta}"]:enabled`) ?? app.querySelector('[data-delta]:enabled') ?? app.querySelector('[data-read="exhaustion"]')
      : undefined;
    if (replacement) replacement.focus({ preventScroll: !keyboardFocus });
  }
}

function renderCatalog() {
  const list = document.querySelector('#conditions');
  if (!state.token) {
    list.replaceChildren();
    return;
  }
  const query = searchText(document.querySelector('#search').value);
  const active = new Map(statusesOf(state.token).map((status) => [status.id, status]));
  const matches = conditions.filter((condition) => searchText(`${condition.name} ${condition.thai}`).includes(query));
  matches.sort((left, right) => Number(active.has(right.id)) - Number(active.has(left.id)));
  list.innerHTML = matches.length ? matches.map((condition) => {
    const status = active.get(condition.id);
    const label = `${status ? 'นำออก' : 'เพิ่ม'} ${condition.thai}`;
    return `<div class="condition-row ${status ? 'active' : ''}">
      <button type="button" class="read" data-read="${condition.id}" aria-controls="example-card" aria-expanded="${state.condition === condition.id}">
        ${badge(condition.id, status)}
        <span><strong>${condition.thai}</strong><small>${condition.name}</small></span>
      </button>
      ${state.editable ? `<button type="button" class="toggle" data-toggle="${condition.id}" aria-label="${label}" title="${label}" ${state.pending ? 'aria-disabled="true"' : ''}>${status ? '−' : '+'}</button>` : (status ? '<span class="active-dot" aria-label="กำลังติดสถานะ"></span>' : '')}
    </div>`;
  }).join('') : '<p class="empty">ไม่พบสถานะที่ตรงกับคำค้น</p>';
}

function renderMap(active) {
  const markers = document.querySelector('#markers');
  const positions = ringLayout({ x: 0, y: 0, width: 112, height: 112, size: 21 }, active.length);
  const buttons = [...markers.children];
  const existing = new Map(buttons.map((button) => [button.dataset.map, button]));
  for (const button of buttons) {
    if (!active.some(({ id }) => id === button.dataset.map)) button.remove();
  }
  active.forEach((status, index) => {
    const condition = byId.get(status.id);
    const position = positions[index];
    let button = existing.get(status.id);
    if (!button) {
      button = document.createElement('button');
      button.className = 'map-marker';
      button.type = 'button';
      button.dataset.map = status.id;
      markers.append(button);
    }
    const selected = state.condition === status.id;
    const title = `${condition.name}${status.level ? ` ${status.level}` : ''} · ${condition.summary}`;
    button.setAttribute('aria-label', title);
    button.setAttribute('aria-pressed', String(selected));
    button.style.setProperty('--mx', `${position.x}px`);
    button.style.setProperty('--my', `${position.y}px`);
    const image = button.querySelector('img');
    if (!image || button.dataset.level !== String(status.level)) {
      button.innerHTML = `${badge(status.id, status)}<span class="map-tooltip" aria-hidden="true">${title}</span>`;
      button.dataset.level = String(status.level);
    }
  });
}

function setupDrag() {
  const token = document.querySelector('.demo-token');
  const ring = document.querySelector('#demo-ring');
  const map = document.querySelector('.map-grid');
  let drag;
  let x = 0;
  let y = 0;

  token.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX - x, y: event.clientY - y };
    token.setPointerCapture(event.pointerId);
  });
  token.addEventListener('pointermove', (event) => {
    if (drag?.id !== event.pointerId) return;
    const xLimit = Math.max(0, map.clientWidth / 2 - 114);
    const yLimit = Math.max(0, map.clientHeight / 2 - 115);
    x = Math.max(-xLimit, Math.min(xLimit, event.clientX - drag.x));
    y = Math.max(-yLimit, Math.min(yLimit, event.clientY - drag.y));
    ring.style.setProperty('--tx', `${x}px`);
    ring.style.setProperty('--ty', `${y}px`);
  });
  token.addEventListener('lostpointercapture', () => { drag = undefined; });
}

function announce(text) {
  const message = document.querySelector('#message');
  message.textContent = text;
  message.hidden = !text;
}

async function changeCondition(id, enabled, level) {
  if (!state.token || !state.editable || state.pending) return;
  const tokenId = state.token.id;
  if (demo) {
    writeStatus(example, id, enabled, level);
  } else {
    state.pending = true;
    render();
    announce('');
    try {
      await OBR.scene.items.updateItems([tokenId], (items) => {
        for (const item of items) {
          if (isToken(item)) writeStatus(item, id, enabled, level);
        }
      });
      const [updated] = await OBR.scene.items.getItems([tokenId]);
      if (state.token?.id === tokenId) state.token = isToken(updated) ? updated : undefined;
    } catch (error) {
      console.error('Condition Rings', error);
      announce('บันทึกสถานะไม่ได้ ลองใหม่อีกครั้ง');
    } finally {
      state.pending = false;
    }
  }
  if (state.token?.id === tokenId && enabled) state.condition = id;
  render();
}

function handleClick(event) {
  const button = event.target.closest('button');
  if (!button || button.getAttribute('aria-disabled') === 'true') return;
  const { read, map, toggle, delta } = button.dataset;
  if (read || map) {
    state.condition = state.condition === read ? undefined : read || map;
    render();
    if (state.condition && (map || event.detail > 0)) {
      document.querySelector('#example-card').scrollIntoView({ block: 'nearest' });
    }
  } else if (toggle) {
    const enabled = !statusesOf(state.token).some(({ id }) => id === toggle);
    void changeCondition(toggle, enabled);
  } else if (delta) {
    const status = statusesOf(state.token).find(({ id }) => id === 'exhaustion');
    if (status) void changeCondition(status.id, true, Math.max(1, Math.min(6, status.level + Number(delta))));
  } else if (button.classList.contains('close')) {
    void OBR.popover.close(PANEL);
  }
}

let latestItems = [];
let refreshVersion = 0;

function applyToken() {
  const token = state.sceneReady ? latestItems.find((item) => item.id === fixedToken && isToken(item) && (item.visible || state.editable)) : undefined;
  if (token?.id !== state.token?.id) state.condition = undefined;
  state.token = token;
  render();
}

async function refreshScene(active) {
  const version = ++refreshVersion;
  state.sceneReady = active;
  if (active) {
    const items = await OBR.scene.items.getItems();
    if (version !== refreshVersion) return;
    latestItems = items;
  } else latestItems = [];
  applyToken();
}

async function connect() {
  const [role, ready] = await Promise.all([OBR.player.getRole(), OBR.scene.isReady()]);
  state.editable = role === 'GM';
  OBR.player.onChange((player) => {
    state.editable = player.role === 'GM';
    applyToken();
  });
  OBR.scene.items.onChange((items) => {
    latestItems = items;
    applyToken();
  });
  OBR.scene.onReadyChange((active) => void refreshScene(active).catch(connectionError));
  await refreshScene(ready);
}

function connectionError(error) {
  console.error('Condition Rings', error);
  announce('เชื่อมกับฉากไม่ได้ ลองเปิดแผงใหม่อีกครั้ง');
}

followTheme();
setup();
if (!demo) OBR.onReady(() => void connect().catch(connectionError));
