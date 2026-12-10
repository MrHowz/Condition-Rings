import OBR from '@owlbear-rodeo/sdk';
import { byId, conditions, extensionIconUrl, mapBadgeImageUrl } from './conditions.js';
import { MARKER_CONDITION_KEY, MARKER_KEY, PANEL, canEditToken, isToken, namespace, ringLayout, statusesOf, writeStatus } from './model.js';
import { tokenMarkers, markerItem, markerChanges } from './map-markers.js';
import { badge, conditionCard } from './view.js';
import { followTheme } from './theme.js';
import './style.css';

const app = document.querySelector('#app');
const demo = !OBR.isAvailable;
const fixedToken = new URLSearchParams(location.search).get('token');
const example = { id: 'demo', name: 'นักเดินทางแห่ง Ten-Towns', metadata: {} };
const initialConditions = [['exhaustion', 2], ['poisoned'], ['concentration']];
let catalogImages;
const searchText = (text) => text.toLowerCase().replace(/[’']/g, '').trim();
for (const [id, level] of initialConditions) writeStatus(example, id, true, level);

const state = {
  token: demo ? example : undefined,
  sceneReady: demo,
  editable: demo,
  condition: undefined,
  activeOnly: false,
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
      <div class="panel-controls" id="panel-controls">
        <div class="search-bar">
          <label class="sr-only" for="search">ค้นหาสถานะ</label>
          <input id="search" type="search" placeholder="ค้นหาสถานะ ไทย / English" autocomplete="off">
        </div>
        <div class="catalog-filters" role="group" aria-label="กรองสถานะ">
          <button type="button" data-filter="all" aria-pressed="true">ทั้งหมด</button>
          <button type="button" data-filter="active" aria-pressed="false">ติดอยู่</button>
        </div>
      </div>
      <p id="read-only" class="message" hidden>อ่านได้อย่างเดียว · การแก้สถานะขึ้นอยู่กับสิทธิ์ของโทเคนในห้อง</p>
      <div class="panel-content" id="panel-content" role="region" aria-label="รายการสถานะ" tabindex="0">
        <div id="conditions" class="conditions"></div>
      </div>
      <p id="message" class="message" role="status" hidden></p>
      <footer class="panel-footer">
        <a href="/credits.txt" target="_blank" rel="noopener noreferrer">SRD 5.2.1 · เครดิต</a>
      </footer>
    </section>`;

  document.querySelector('#search').addEventListener('input', () => {
    renderCatalog();
    document.querySelector('#panel-content').scrollTop = 0;
  });
  app.addEventListener('click', handleClick);
  if ('IntersectionObserver' in window) {
    catalogImages = new IntersectionObserver((entries, observer) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting || !target.isConnected) continue;
        target.src = target.dataset.src;
        delete target.dataset.src;
        observer.unobserve(target);
      }
    }, { root: document.querySelector('#panel-content'), rootMargin: '112px 0px' });
  }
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
  document.querySelector('#panel-controls').hidden = !state.token;
  document.querySelector('#read-only').hidden = !state.token || state.editable;

  renderCatalog();
  if (demo) renderMap(active);
  if (!focused.isConnected) {
    const replacement = read ? app.querySelector(`[data-read="${read}"]`)
      : toggle ? app.querySelector(`[data-toggle="${toggle}"]`) ?? app.querySelector(`[data-read="${toggle}"]`) ?? app.querySelector('[data-filter="active"]')
      : delta ? app.querySelector(`[data-delta="${delta}"]:enabled`) ?? app.querySelector('[data-delta]:enabled') ?? app.querySelector('[data-read="exhaustion"]')
      : undefined;
    replacement?.focus({ preventScroll: !keyboardFocus || state.pending });
  }
}

function renderCatalog() {
  const list = document.querySelector('#conditions');
  catalogImages?.disconnect();
  if (!state.token) {
    list.replaceChildren();
    return;
  }
  const query = searchText(document.querySelector('#search').value);
  const words = query ? query.split(/\s+/) : [];
  const active = new Map(statusesOf(state.token).map((status) => [status.id, status]));
  const matches = conditions.filter(({ id, name, thai }) => {
    if (state.activeOnly && !active.has(id)) return false;
    const label = searchText(`${name} ${thai} ${id}`);
    return words.every((word) => label.includes(word));
  });
  const activeMatches = matches.filter(({ id }) => active.has(id));
  const availableMatches = matches.filter(({ id }) => !active.has(id));
  const group = (title, entries) => entries.length ? `
    <section class="catalog-group">
      <h2>${title}</h2>
      ${entries.map((condition) => catalogRow(condition, active.get(condition.id))).join('')}
    </section>` : '';
  list.innerHTML = matches.length
    ? group('ติดอยู่บนโทเคน', activeMatches) + group(state.editable ? 'เพิ่มสถานะ' : 'สถานะอื่น ๆ', availableMatches)
    : `<p class="empty">${query ? 'ไม่พบสถานะที่ตรงกับคำค้น' : 'โทเคนนี้ยังไม่มีสถานะ'}</p>`;
  if (catalogImages) {
    for (const image of list.querySelectorAll('img[data-src]')) catalogImages.observe(image);
  }
}

function catalogRow(condition, status) {
  const { id, name, thai } = condition;
  const expanded = state.condition === id;
  const label = `${status ? 'นำออก' : 'เพิ่ม'} ${thai}`;
  const disabled = state.pending ? 'aria-disabled="true"' : '';
  return `<div class="catalog-entry">
    <div class="condition-row ${status ? 'active' : ''}">
      <button type="button" class="read" data-read="${id}" aria-controls="info-${id}" aria-expanded="${expanded}">
        ${badge(id, status, { lazy: Boolean(catalogImages) && !status })}
        <span><strong lang="en">${name}</strong><small>${thai}${status?.level ? ` · ระดับ ${status.level}` : ''}</small></span>
        <span class="row-chevron" aria-hidden="true"></span>
      </button>
      ${state.editable ? `<button type="button" class="toggle" data-toggle="${id}" aria-label="${label}" title="${label}" ${disabled}>${status ? '−' : '+'}</button>` : ''}
    </div>
    <div id="info-${id}" class="inline-detail" ${expanded ? '' : 'hidden'}>
      ${expanded ? conditionCard(condition, status) : ''}
      ${expanded && status?.level && state.editable ? `<div class="stepper" aria-label="ปรับระดับอ่อนล้า">
        <span>ระดับอ่อนล้า</span>
        <button type="button" data-delta="-1" aria-label="ลดระดับอ่อนล้า" ${status.level === 1 ? 'disabled' : ''} ${disabled}>−</button>
        <b>${status.level}</b>
        <button type="button" data-delta="1" aria-label="เพิ่มระดับอ่อนล้า" ${status.level === 6 ? 'disabled' : ''} ${disabled}>+</button>
      </div>` : ''}
    </div>
  </div>`;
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
      button.innerHTML = `<img class="badge" src="${mapBadgeImageUrl(status)}" alt="" draggable="false"><span class="map-tooltip" aria-hidden="true">${title}</span>`;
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

function setSaving(pending) {
  state.pending = pending;
  for (const button of app.querySelectorAll('[data-toggle], [data-delta]')) {
    if (pending) button.setAttribute('aria-disabled', 'true');
    else button.removeAttribute('aria-disabled');
  }
}

function canWriteAttachment(operation) {
  return player?.role === 'GM' || permissions.includes(`ATTACHMENT_${operation}`);
}

async function saveWithBadge(tokenId, id, enabled, level, version) {
  const current = () => version === refreshVersion && state.sceneReady && canEditToken(state.token, player, permissions);
  const [token] = await OBR.scene.items.getItems([tokenId]);
  if (!current() || !canEditToken(token, player, permissions)) return false;
  const operation = !enabled ? 'DELETE' : statusesOf(token).some((s) => s.id === id) ? 'UPDATE' : 'CREATE';
  const context = canWriteAttachment(operation) && Promise.all([
    cachedDpi ?? OBR.scene.grid.getDpi(), tokenAttachments ?? OBR.scene.items.getItemAttachments([tokenId]),
  ]).catch(() => null);
  const next = { ...token, metadata: { ...token.metadata } };
  writeStatus(next, id, enabled, level);
  await OBR.scene.items.updateItems([token], ([draft]) => writeStatus(draft, id, enabled, level));
  // The saved token is authoritative. The GM also reconciles missed or rejected badge writes.
  if (!context) return true;
  const snapshot = await context;
  if (!snapshot || !current()) return true;
  try {
    const [dpi, attachments] = snapshot;
    const owned = attachments.filter((item) => item.type === 'IMAGE' && item.layer === 'ATTACHMENT'
      && item.attachedTo === tokenId && item.metadata[MARKER_KEY] === true);
    const desired = new Map(tokenMarkers(next, dpi).map((marker) => [marker.status.id, marker]));
    const match = owned.filter((item) => item.metadata[MARKER_CONDITION_KEY] === id);
    const badge = enabled && !match.length && desired.has(id) && canWriteAttachment('CREATE')
      ? await markerItem(desired.get(id)) : undefined;
    if (!current()) return true;
    const writes = [];
    if (badge && canWriteAttachment('CREATE')) writes.push(OBR.scene.items.addItems([badge]));
    if (!enabled && match.length && canWriteAttachment('DELETE')) {
      writes.push(OBR.scene.items.deleteItems(match.map((item) => item.id)));
    }
    if (canWriteAttachment('UPDATE')) {
      const changed = owned.filter((item) => desired.has(item.metadata[MARKER_CONDITION_KEY]) &&
        Object.keys(markerChanges(item, desired.get(item.metadata[MARKER_CONDITION_KEY]))).length);
      if (changed.length) writes.push(OBR.scene.items.updateItems(changed, (drafts) => {
        for (const draft of drafts) Object.assign(draft, markerChanges(draft, desired.get(draft.metadata[MARKER_CONDITION_KEY])));
      }));
    }
    await Promise.all(writes);
  } catch (error) {
    console.warn('Condition Rings: background will reconcile saved status', error);
  }
  return true;
}

async function changeCondition(id, enabled, level) {
  if (!state.token || !state.editable || state.pending) return;
  const tokenId = state.token.id;
  if (demo) {
    writeStatus(example, id, enabled, level);
    render();
  } else {
    setSaving(true);
    announce('กำลังบันทึกสถานะ…');
    try {
      const version = refreshVersion;
      const save = () => saveWithBadge(tokenId, id, enabled, level, version);
      const canSave = navigator.locks ? await navigator.locks.request(`${namespace}/edit/${tokenId}`, save) : await save();
      announce(canSave ? '' : 'โทเคนไม่อยู่ในฉากแล้ว หรือคุณไม่มีสิทธิ์แก้ไข');
    } catch (error) {
      console.error('Condition Rings', error);
      announce('บันทึกสถานะไม่ได้ ลองใหม่อีกครั้ง');
    } finally {
      setSaving(false);
    }
  }
}

function handleClick(event) {
  const button = event.target.closest('button');
  if (!button || button.getAttribute('aria-disabled') === 'true') return;
  const { read, map, toggle, delta, filter } = button.dataset;
  if (read || map) {
    if (map) {
      document.querySelector('#search').value = '';
      setFilter(true);
    }
    const id = read || map;
    state.condition = state.condition === id ? undefined : id;
    render();
    if (state.condition) app.querySelector(`[data-read="${state.condition}"]`)?.scrollIntoView({ block: 'nearest' });
  } else if (filter) {
    setFilter(filter === 'active');
    renderCatalog();
    document.querySelector('#panel-content').scrollTop = 0;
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

function setFilter(activeOnly) {
  state.activeOnly = activeOnly;
  app.querySelector('[data-filter="active"]').setAttribute('aria-pressed', String(activeOnly));
  app.querySelector('[data-filter="all"]').setAttribute('aria-pressed', String(!activeOnly));
}

let latestToken;
let cachedDpi;
let tokenAttachments;
let itemsRevision = 0;
let refreshVersion = 0;
let lastRenderedSceneReady = false;
let player;
let permissions = [];

function applyToken() {
  const token = state.sceneReady && isToken(latestToken)
    && (latestToken.visible || player?.role === 'GM') ? latestToken : undefined;
  const previous = state.token;
  const editable = canEditToken(token, player, permissions);
  const sceneReadyChanged = lastRenderedSceneReady !== state.sceneReady;
  if (token?.id !== previous?.id) state.condition = undefined;
  const shouldRender = sceneReadyChanged || token?.id !== previous?.id || token?.name !== previous?.name
    || editable !== state.editable || JSON.stringify(statusesOf(token)) !== JSON.stringify(statusesOf(previous));
  state.token = token;
  state.editable = editable;
  lastRenderedSceneReady = state.sceneReady;
  if (shouldRender) render();
}

async function refreshScene(active) {
  const version = ++refreshVersion;
  const revision = itemsRevision;
  state.sceneReady = active;
  cachedDpi = undefined;
  tokenAttachments = undefined;
  if (active && fixedToken) {
    void OBR.scene.grid.getDpi().then((dpi) => {
      if (version === refreshVersion && cachedDpi === undefined) cachedDpi = dpi;
    }).catch(() => {});
    void OBR.scene.items.getItemAttachments([fixedToken]).then((items) => {
      if (version === refreshVersion && tokenAttachments === undefined) tokenAttachments = items;
    }).catch(() => {});
    const [token] = await OBR.scene.items.getItems([fixedToken]);
    if (version !== refreshVersion) return;
    if (revision === itemsRevision) latestToken = token;
  } else latestToken = undefined;
  applyToken();
}

async function connect() {
  let receivedPermissions = false;
  OBR.player.onChange((currentPlayer) => {
    player = currentPlayer;
    applyToken();
  });
  OBR.room.onPermissionsChange((currentPermissions) => {
    receivedPermissions = true;
    permissions = currentPermissions;
    applyToken();
  });
  OBR.scene.items.onChange((items) => {
    itemsRevision++;
    latestToken = items.find(({ id }) => id === fixedToken);
    tokenAttachments = items.filter((item) => item.attachedTo === fixedToken);
    applyToken();
  });
  OBR.scene.grid.onChange((grid) => { cachedDpi = grid.dpi; });
  OBR.scene.onReadyChange((active) => void refreshScene(active).catch(connectionError));
  const version = refreshVersion;
  const [role, initialPermissions] = await Promise.all([
    OBR.player.getRole(), OBR.room.getPermissions(),
    OBR.scene.isReady().then((ready) => version === refreshVersion ? refreshScene(ready) : undefined),
  ]);
  player ??= { id: OBR.player.id, role };
  if (!receivedPermissions) permissions = initialPermissions;
  applyToken();
}

function connectionError(error) {
  console.error('Condition Rings', error);
  announce('เชื่อมกับฉากไม่ได้ ลองเปิดแผงใหม่อีกครั้ง');
}

followTheme();
setup();
if (!demo) OBR.onReady(() => void connect().catch(connectionError));
