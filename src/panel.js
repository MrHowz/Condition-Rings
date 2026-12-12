import OBR from '@owlbear-rodeo/sdk';
import { byId, categories, conditions, mapBadgeImageUrl } from './conditions.js';
import {
  MARKER_CONDITION_KEY, MARKER_KEY, PANEL, PREFS_CHANNEL, PREFS_STORAGE_KEY,
  extensionIconUrl, namespace,
} from './constants.js';
import { escapeAttr, escapeHtml, escapeSelector } from './html.js';
import {
  canEditToken, clearStatuses, isToken, restoreStatuses, ringLayout, statusesOf, writeStatus,
} from './model.js';
import { markerChanges, markerItem, tokenMarkers } from './map-markers.js';
import { readPreferences, writePreferences } from './preferences.js';
import { statusEffects } from './status-effects.js';
import { badge, conditionCard } from './view.js';
import { followTheme } from './theme.js';
import './style.css';

const app = document.querySelector('#app');
const demo = !OBR.isAvailable;
const fixedToken = new URLSearchParams(location.search).get('token');
const validConditionIds = new Set(byId.keys());
const example = { id: 'demo', name: 'นักเดินทางแห่ง Ten-Towns', metadata: {} };
const preview = new URLSearchParams(location.search).get('preview');
const initialConditions = demo && statusEffects.has(preview) ? [[preview]]
  : [['exhaustion', 2], ['poisoned'], ['concentration'], ['hexblades-curse']];
const SLOT_ORDER = { aura: 0, overlay: 1 };
let catalogImages;
let undoClear;
let noticeTimer;
let autoFocused = false;

const searchText = (text) => text.toLowerCase().replace(/[’']/g, '').trim();
for (const [id, level] of initialConditions) writeStatus(example, id, true, level);

const state = {
  token: demo ? example : undefined,
  sceneReady: demo,
  connecting: !demo,
  editable: demo,
  condition: undefined,
  category: 'all',
  pending: false,
  settingsOpen: false,
  prefs: readPreferences(validConditionIds),
};

function setup() {
  document.body.classList.toggle('demo', demo);
  app.innerHTML = `
    ${demo ? `<section class="demo-board" aria-label="แผนที่จำลอง">
      <div class="board-heading"><p>Icewind Dale</p><h2>เส้นทางสู่ Ten-Towns</h2></div>
      <div class="map-grid" aria-label="โทเคนตัวอย่าง">
        <div class="demo-ring" id="demo-ring">
          <div class="demo-token" title="ลากโทเคนเพื่อย้ายทั้งวงไอคอน"><span aria-hidden="true">W</span></div>
          <span class="token-caption">นักเดินทาง</span>
          <div id="demo-effects" aria-hidden="true"></div>
          <div class="markers" id="markers"></div>
        </div>
        <div class="map-help">ชี้เพื่อดูผลย่อ · คลิกเพื่ออ่านกฎ · ลากตรงกลางเพื่อขยับโทเคน</div>
      </div>
    </section>` : ''}
    <section class="panel" aria-label="แผงสถานะ">
      <header class="panel-header">
        <img width="36" height="36" alt="" src="${escapeAttr(extensionIconUrl())}">
        <div><h1>Condition Rings</h1><p>${demo ? 'เดโมแผนที่ · D&D 2024' : 'สถานะบนโทเคน · D&D 2024'}</p></div>
        <div class="header-actions">
          <button class="icon-btn settings-toggle" id="settings-toggle" type="button" aria-expanded="false" aria-controls="settings-drawer" aria-label="ตั้งค่า" title="ตั้งค่า">
            <span aria-hidden="true">⚙</span>
          </button>
          ${fixedToken ? '<button class="icon-btn close" type="button" aria-label="ปิดแผง" title="ปิดแผง">×</button>' : ''}
        </div>
      </header>
      <section class="settings-drawer" id="settings-drawer" aria-label="ตั้งค่าเฉพาะเครื่องนี้" hidden>
        <div class="setting-row">
          <span class="setting-label" id="effect-mode-label">เอฟเฟกต์บนแผนที่ <small>(เฉพาะเครื่องนี้)</small></span>
          <div class="segmented" role="group" aria-labelledby="effect-mode-label">
            <button type="button" data-effect-mode="animated" aria-pressed="false">แอนิเมชัน</button>
            <button type="button" data-effect-mode="static" aria-pressed="false">ภาพนิ่ง</button>
            <button type="button" data-effect-mode="off" aria-pressed="false">ปิด</button>
          </div>
        </div>
        <label class="setting-toggle">
          <input type="checkbox" id="hide-legacy">
          <span>ซ่อนสถานะ Legacy 2014</span>
        </label>
      </section>
      <div class="selection">
        <span id="token-name"></span>
        <div class="selection-meta">
          <span id="count" class="count"></span>
          <button type="button" id="clear-all" class="clear-all-btn" data-clear="all" hidden>ล้างทั้งหมด</button>
        </div>
      </div>
      <div class="panel-controls" id="panel-controls">
        <div class="search-bar">
          <label class="sr-only" for="search">ค้นหาสถานะ</label>
          <input id="search" type="search" placeholder="ค้นหาสถานะ ไทย / English / คำย่อ" autocomplete="off">
        </div>
        <div class="catalog-filters category-chips" role="group" aria-label="กรองสถานะ">
          ${categories.map(({ id, label }) => `<button type="button" data-filter="${escapeAttr(id)}" aria-pressed="${id === 'all'}">${escapeHtml(label)}</button>`).join('')}
        </div>
      </div>
      <p id="read-only" class="message" hidden>อ่านได้อย่างเดียว · การแก้สถานะขึ้นอยู่กับสิทธิ์ของโทเคนในห้อง</p>
      <div class="panel-content" id="panel-content" role="region" aria-label="รายการสถานะ" tabindex="0">
        <div id="conditions" class="conditions"></div>
      </div>
      <div id="message" class="message" role="status" aria-live="polite" hidden></div>
      <footer class="panel-footer">
        <a href="/credits.txt" target="_blank" rel="noopener noreferrer">SRD 5.2.1 · เครดิต</a>
      </footer>
    </section>`;

  const searchInput = document.querySelector('#search');
  searchInput.addEventListener('input', () => {
    renderCatalog();
    document.querySelector('#panel-content').scrollTop = 0;
  });
  searchInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    if (!searchInput.value.trim() || !state.token || !state.editable || state.pending) return;
    const firstToggle = app.querySelector('#conditions [data-toggle]');
    if (!firstToggle) return;
    event.preventDefault();
    const id = firstToggle.dataset.toggle;
    const enabled = !statusesOf(state.token).some((status) => status.id === id);
    void changeCondition(id, enabled);
  });

  document.querySelector('#hide-legacy').addEventListener('change', (event) => {
    savePreferences({ hideLegacy: event.target.checked });
    renderCatalog();
  });

  document.addEventListener('keydown', handleKeydown);
  window.addEventListener('storage', (event) => {
    if (event.key !== PREFS_STORAGE_KEY && event.key !== null) return;
    state.prefs = readPreferences(validConditionIds);
    syncSettingsUi();
    renderCatalog();
    if (demo) renderEffects(statusesOf(state.token));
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
  syncSettingsUi();
  render();
}

function handleKeydown(event) {
  if (event.key !== 'Escape') return;
  if (state.settingsOpen) {
    event.preventDefault();
    state.settingsOpen = false;
    syncSettingsUi();
    document.querySelector('#settings-toggle')?.focus();
    return;
  }
  const search = document.querySelector('#search');
  if (document.activeElement === search && search.value) {
    event.preventDefault();
    search.value = '';
    renderCatalog();
    return;
  }
  if (!demo && fixedToken) {
    event.preventDefault();
    void OBR.popover.close(PANEL);
  }
}

function savePreferences(patch) {
  state.prefs = writePreferences({ ...state.prefs, ...patch }, validConditionIds);
  syncSettingsUi();
  if (!demo && OBR.isAvailable) {
    void OBR.broadcast.sendMessage(PREFS_CHANNEL, state.prefs, { destination: 'LOCAL' }).catch(() => {});
  }
}

function syncSettingsUi() {
  const toggle = document.querySelector('#settings-toggle');
  const drawer = document.querySelector('#settings-drawer');
  if (toggle) toggle.setAttribute('aria-expanded', String(state.settingsOpen));
  if (drawer) drawer.hidden = !state.settingsOpen;
  for (const btn of app.querySelectorAll('[data-effect-mode]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.effectMode === state.prefs.effectMode));
  }
  const hideLegacy = document.querySelector('#hide-legacy');
  if (hideLegacy) hideLegacy.checked = state.prefs.hideLegacy;
}

function tokenStatusHeading() {
  if (state.token) return state.token.name || 'โทเคน';
  if (state.connecting) return 'กำลังเชื่อมต่อฉาก…';
  if (!state.sceneReady) return 'เปิดฉากใน Owlbear Rodeo ก่อน';
  if (fixedToken) return 'ไม่พบโทเคนนี้ในฉากแล้ว';
  return 'เลือกโทเคนหนึ่งตัวบนแผนที่';
}

function render() {
  const focused = document.activeElement;
  const { read, toggle, delta, pin } = focused?.dataset ?? {};
  const keyboardFocus = Boolean(focused?.matches?.(':focus-visible'));
  const active = statusesOf(state.token);

  document.querySelector('#token-name').textContent = tokenStatusHeading();
  const count = document.querySelector('#count');
  count.hidden = !state.token;
  count.textContent = `${active.length} สถานะ`;
  document.querySelector('#panel-controls').hidden = !state.token;
  document.querySelector('#clear-all').hidden = !state.token || !state.editable || !active.length;
  document.querySelector('#read-only').hidden = !state.token || state.editable || state.connecting;

  renderCatalog();
  if (demo) renderMap(active);

  if (state.token && !autoFocused) {
    autoFocused = true;
    if (!focused || focused === document.body) {
      document.querySelector('#search')?.focus({ preventScroll: true });
      return;
    }
  }

  if (focused && !focused.isConnected) {
    const replacement = read ? app.querySelector(`[data-read="${escapeSelector(read)}"]`)
      : pin ? app.querySelector(`[data-pin="${escapeSelector(pin)}"]`) ?? app.querySelector(`[data-read="${escapeSelector(pin)}"]`)
      : toggle ? app.querySelector(`[data-toggle="${escapeSelector(toggle)}"]`) ?? app.querySelector(`[data-read="${escapeSelector(toggle)}"]`) ?? app.querySelector(`[data-filter="${escapeSelector(state.category)}"]`)
      : delta ? app.querySelector(`[data-delta="${escapeSelector(delta)}"]:enabled`) ?? app.querySelector('[data-delta]:enabled') ?? app.querySelector('[data-read="exhaustion"]')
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
  const pinnedSet = new Set(state.prefs.pinned);

  const matches = conditions.filter((condition) => {
    const isActive = active.has(condition.id);
    if (state.prefs.hideLegacy && condition.legacy && !isActive) return false;
    if (state.category === 'active' && !isActive) return false;
    if (state.category !== 'all' && state.category !== 'active' && condition.kind !== state.category) return false;
    if (!words.length) return true;
    const label = searchText(`${condition.name} ${condition.thai} ${condition.id} ${condition.summary}`);
    return words.every((word) => label.includes(word));
  });

  const activeMatches = matches.filter(({ id }) => active.has(id));
  const pinnedMatches = matches.filter(({ id }) => !active.has(id) && pinnedSet.has(id));
  const availableMatches = matches.filter(({ id }) => !active.has(id) && !pinnedSet.has(id));

  const group = (title, entries) => entries.length ? `
    <section class="catalog-group">
      <h2>${escapeHtml(title)}</h2>
      ${entries.map((condition) => catalogRow(condition, active.get(condition.id), pinnedSet.has(condition.id))).join('')}
    </section>` : '';

  const emptyText = query
    ? 'ไม่พบสถานะที่ตรงกับคำค้น'
    : state.category === 'active'
      ? 'โทเคนนี้ยังไม่มีสถานะ'
      : 'ไม่มีสถานะในหมวดหมู่นี้';

  list.innerHTML = matches.length
    ? group('ติดอยู่บนโทเคน', activeMatches)
      + group('ปักหมุด', pinnedMatches)
      + group(state.editable ? 'เพิ่มสถานะ' : 'สถานะอื่น ๆ', availableMatches)
    : `<p class="empty">${escapeHtml(emptyText)}</p>`;

  if (catalogImages) {
    for (const image of list.querySelectorAll('img[data-src]')) catalogImages.observe(image);
  }
}

function catalogRow(condition, status, pinned) {
  const { id, name, thai } = condition;
  const safeId = escapeAttr(id);
  const expanded = state.condition === id;
  const label = `${status ? 'นำออก' : 'เพิ่ม'} ${thai}`;
  const pinLabel = `${pinned ? 'เลิกปักหมุด' : 'ปักหมุด'} ${thai}`;
  const disabled = state.pending ? 'aria-disabled="true"' : '';
  return `<div class="catalog-entry">
    <div class="condition-row ${status ? 'active' : ''}">
      <button type="button" class="read" data-read="${safeId}" aria-controls="info-${safeId}" aria-expanded="${expanded}">
        ${badge(id, status, { lazy: Boolean(catalogImages) && !status })}
        <span><strong lang="en">${escapeHtml(name)}</strong><small>${escapeHtml(thai)}${status?.level ? ` · ระดับ ${status.level}` : ''}</small></span>
        <span class="row-chevron" aria-hidden="true"></span>
      </button>
      <button type="button" class="pin-btn ${pinned ? 'pinned' : ''}" data-pin="${safeId}" aria-pressed="${pinned}" aria-label="${escapeAttr(pinLabel)}" title="${escapeAttr(pinned ? 'เลิกปักหมุด' : 'ปักหมุด')}">${pinned ? '★' : '☆'}</button>
      ${state.editable ? `<button type="button" class="toggle" data-toggle="${safeId}" aria-label="${escapeAttr(label)}" title="${escapeAttr(label)}" ${disabled}>${status ? '−' : '+'}</button>` : ''}
    </div>
    <div id="info-${safeId}" class="inline-detail" ${expanded ? '' : 'hidden'}>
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

function createStaticEffectElement(id, src, px, mode) {
  const image = document.createElement('img');
  image.className = 'status-effect';
  image.style.width = image.style.height = px;
  image.dataset.effect = id;
  image.dataset.mode = mode;
  image.alt = '';
  image.src = src;
  return image;
}

function renderEffects(active) {
  const container = document.querySelector('#demo-effects');
  if (!container) return;
  const mode = state.prefs.effectMode;
  if (mode === 'off') {
    container.replaceChildren();
    return;
  }

  const ordered = active
    .filter(({ id }) => statusEffects.has(id))
    .map(({ id }) => ({ id, art: statusEffects.get(id) }))
    .sort((a, b) => {
      const slotDiff = (SLOT_ORDER[a.art.slot] ?? 1) - (SLOT_ORDER[b.art.slot] ?? 1);
      if (slotDiff !== 0) return slotDiff;
      const priorityDiff = (a.art.priority ?? 100) - (b.art.priority ?? 100);
      return priorityDiff !== 0 ? priorityDiff : a.id.localeCompare(b.id);
    });

  const activeIds = new Set(ordered.map(({ id }) => id));
  const existing = new Map();
  for (const child of [...container.children]) {
    if (!activeIds.has(child.dataset.effect) || child.dataset.mode !== mode) {
      child.remove();
    } else {
      existing.set(child.dataset.effect, child);
    }
  }

  for (const { id, art } of ordered) {
    const px = `${Math.round(112 * (art.scale ?? 1.8))}px`;
    const current = existing.get(id);
    if (current) {
      container.append(current);
      continue;
    }

    const staticSrc = art.static ?? art.resting;
    if (mode === 'static') {
      container.append(createStaticEffectElement(id, staticSrc, px, mode));
      continue;
    }

    const initialSrc = art.intro ?? art.resting;
    if (!new URL(initialSrc, location.origin).pathname.endsWith('.webm')) {
      container.append(createStaticEffectElement(id, initialSrc, px, mode));
      continue;
    }

    const video = document.createElement('video');
    video.className = 'status-effect';
    video.style.width = video.style.height = px;
    video.dataset.effect = id;
    video.dataset.mode = mode;
    video.muted = video.autoplay = video.playsInline = true;
    video.src = initialSrc;
    video.addEventListener('error', () => {
      if (!video.isConnected) return;
      video.replaceWith(createStaticEffectElement(id, staticSrc, px, mode));
    }, { once: true });
    if (art.intro) {
      video.addEventListener('ended', () => {
        if (!video.isConnected) return;
        if (new URL(art.resting, location.origin).pathname.endsWith('.png')) {
          video.replaceWith(createStaticEffectElement(id, art.resting, px, mode));
        } else {
          video.loop = true;
          video.src = art.resting;
        }
      }, { once: true });
    } else {
      video.loop = true;
    }
    container.append(video);
  }
}

function renderMap(active) {
  renderEffects(active);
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
      button.innerHTML = `<img class="badge" src="${escapeAttr(mapBadgeImageUrl(status))}" alt="" draggable="false"><span class="map-tooltip" aria-hidden="true">${escapeHtml(title)}</span>`;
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

  const applyPosition = () => {
    const xLimit = Math.max(0, map.clientWidth / 2 - 114);
    const yLimit = Math.max(0, map.clientHeight / 2 - 115);
    x = Math.max(-xLimit, Math.min(xLimit, x));
    y = Math.max(-yLimit, Math.min(yLimit, y));
    ring.style.setProperty('--tx', `${x}px`);
    ring.style.setProperty('--ty', `${y}px`);
  };

  token.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX - x, y: event.clientY - y };
    token.setPointerCapture(event.pointerId);
  });
  token.addEventListener('pointermove', (event) => {
    if (drag?.id !== event.pointerId) return;
    x = event.clientX - drag.x;
    y = event.clientY - drag.y;
    applyPosition();
  });
  token.addEventListener('lostpointercapture', () => { drag = undefined; });
  window.addEventListener('resize', applyPosition);
}

function clearUndoBanner() {
  if (undoClear?.timer) clearTimeout(undoClear.timer);
  undoClear = undefined;
}

function announce(text, { tone = 'info', undoLabel = '', autoClearMs = 0 } = {}) {
  clearTimeout(noticeTimer);
  noticeTimer = undefined;
  if (!undoLabel) clearUndoBanner();

  const message = document.querySelector('#message');
  if (!text) {
    message.replaceChildren();
    message.hidden = true;
    message.classList.remove('error');
    message.setAttribute('role', 'status');
    return;
  }

  message.classList.toggle('error', tone === 'error');
  message.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  message.innerHTML = `<span>${escapeHtml(text)}</span>${undoLabel ? `<button type="button" class="undo-btn" data-undo="clear">${escapeHtml(undoLabel)}</button>` : ''}`;
  message.hidden = false;

  if (autoClearMs > 0) {
    noticeTimer = setTimeout(() => announce(''), autoClearMs);
  }
}

function showUndoClear(tokenId, previousStatuses) {
  clearUndoBanner();
  const timer = setTimeout(() => {
    undoClear = undefined;
    announce('');
  }, 5000);
  undoClear = { tokenId, statuses: previousStatuses, timer };
  announce(`ล้าง ${previousStatuses.length} สถานะแล้ว`, { undoLabel: 'เลิกทำ (Undo)' });
}

function setSaving(pending) {
  state.pending = pending;
  for (const button of app.querySelectorAll('[data-toggle], [data-delta], [data-clear], [data-undo]')) {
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
    const badgeItem = enabled && !match.length && desired.has(id) && canWriteAttachment('CREATE')
      ? await markerItem(desired.get(id)) : undefined;
    if (!current()) return true;
    const writes = [];
    if (badgeItem && canWriteAttachment('CREATE')) writes.push(OBR.scene.items.addItems([badgeItem]));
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
  clearUndoBanner();
  const tokenId = state.token.id;
  if (demo) {
    writeStatus(example, id, enabled, level);
    announce('');
    render();
  } else {
    setSaving(true);
    announce('กำลังบันทึกสถานะ…');
    try {
      const version = refreshVersion;
      const save = () => saveWithBadge(tokenId, id, enabled, level, version);
      const canSave = navigator.locks ? await navigator.locks.request(`${namespace}/edit/${tokenId}`, save) : await save();
      announce(canSave ? '' : 'โทเคนไม่อยู่ในฉากแล้ว หรือคุณไม่มีสิทธิ์แก้ไข', { tone: canSave ? 'info' : 'error' });
    } catch (error) {
      console.error('Condition Rings', error);
      announce('บันทึกสถานะไม่ได้ ลองใหม่อีกครั้ง', { tone: 'error' });
    } finally {
      setSaving(false);
    }
  }
}

async function saveClearAll(tokenId, version) {
  const current = () => version === refreshVersion && state.sceneReady && canEditToken(state.token, player, permissions);
  const [token] = await OBR.scene.items.getItems([tokenId]);
  if (!current() || !canEditToken(token, player, permissions)) return false;
  const attachmentsPromise = canWriteAttachment('DELETE')
    ? Promise.resolve(tokenAttachments ?? OBR.scene.items.getItemAttachments([tokenId])).catch(() => null)
    : null;
  await OBR.scene.items.updateItems([token], ([draft]) => clearStatuses(draft));
  if (!attachmentsPromise) return true;
  const attachments = await attachmentsPromise;
  if (!attachments || !current()) return true;
  try {
    const owned = attachments.filter((item) => item.type === 'IMAGE' && item.layer === 'ATTACHMENT'
      && item.attachedTo === tokenId && item.metadata[MARKER_KEY] === true);
    if (owned.length && canWriteAttachment('DELETE')) {
      await OBR.scene.items.deleteItems(owned.map((item) => item.id));
    }
  } catch (error) {
    console.warn('Condition Rings: background will reconcile cleared statuses', error);
  }
  return true;
}

async function saveRestoreAll(tokenId, statuses, version) {
  const current = () => version === refreshVersion && state.sceneReady && canEditToken(state.token, player, permissions);
  const [token] = await OBR.scene.items.getItems([tokenId]);
  if (!current() || !canEditToken(token, player, permissions)) return false;
  const context = canWriteAttachment('CREATE')
    ? Promise.all([
      cachedDpi ?? OBR.scene.grid.getDpi(),
      tokenAttachments ?? OBR.scene.items.getItemAttachments([tokenId]),
    ]).catch(() => null)
    : null;
  const next = { ...token, metadata: { ...token.metadata } };
  restoreStatuses(next, statuses);
  await OBR.scene.items.updateItems([token], ([draft]) => restoreStatuses(draft, statuses));
  if (!context) return true;
  const snapshot = await context;
  if (!snapshot || !current()) return true;
  try {
    const [dpi, attachments] = snapshot;
    const owned = new Set(attachments
      .filter((item) => item.type === 'IMAGE' && item.layer === 'ATTACHMENT'
        && item.attachedTo === tokenId && item.metadata[MARKER_KEY] === true)
      .map((item) => item.metadata[MARKER_CONDITION_KEY]));
    const missing = tokenMarkers(next, dpi).filter((marker) => !owned.has(marker.status.id));
    if (missing.length && canWriteAttachment('CREATE')) {
      const added = await Promise.all(missing.map(markerItem));
      if (current()) await OBR.scene.items.addItems(added);
    }
  } catch (error) {
    console.warn('Condition Rings: background will reconcile restored statuses', error);
  }
  return true;
}

async function clearAllConditions() {
  if (!state.token || !state.editable || state.pending) return;
  const previousStatuses = statusesOf(state.token).map((status) => ({ ...status }));
  if (!previousStatuses.length) return;
  const tokenId = state.token.id;
  if (demo) {
    clearStatuses(example);
    state.condition = undefined;
    render();
    document.querySelector('#search')?.focus({ preventScroll: true });
    showUndoClear(tokenId, previousStatuses);
  } else {
    setSaving(true);
    announce('กำลังล้างสถานะทั้งหมด…');
    try {
      const version = refreshVersion;
      const save = () => saveClearAll(tokenId, version);
      const canSave = navigator.locks ? await navigator.locks.request(`${namespace}/edit/${tokenId}`, save) : await save();
      if (canSave) {
        state.condition = undefined;
        render();
        document.querySelector('#search')?.focus({ preventScroll: true });
        showUndoClear(tokenId, previousStatuses);
      } else {
        announce('โทเคนไม่อยู่ในฉากแล้ว หรือคุณไม่มีสิทธิ์แก้ไข', { tone: 'error' });
      }
    } catch (error) {
      console.error('Condition Rings', error);
      announce('ล้างสถานะไม่ได้ ลองใหม่อีกครั้ง', { tone: 'error' });
    } finally {
      setSaving(false);
    }
  }
}

async function undoClearAll() {
  if (!undoClear || !state.token || !state.editable || state.pending) return;
  if (undoClear.tokenId !== state.token.id) {
    announce('');
    return;
  }
  const { tokenId, statuses } = undoClear;
  clearUndoBanner();
  if (demo) {
    restoreStatuses(example, statuses);
    render();
    announce(`กู้คืน ${statuses.length} สถานะแล้ว`, { autoClearMs: 2500 });
  } else {
    setSaving(true);
    announce('กำลังกู้คืนสถานะ…');
    try {
      const version = refreshVersion;
      const save = () => saveRestoreAll(tokenId, statuses, version);
      const canSave = navigator.locks ? await navigator.locks.request(`${namespace}/edit/${tokenId}`, save) : await save();
      announce(canSave ? `กู้คืน ${statuses.length} สถานะแล้ว` : 'โทเคนไม่อยู่ในฉากแล้ว หรือคุณไม่มีสิทธิ์แก้ไข', {
        tone: canSave ? 'info' : 'error',
        autoClearMs: canSave ? 2500 : 0,
      });
    } catch (error) {
      console.error('Condition Rings', error);
      announce('กู้คืนสถานะไม่ได้ ลองใหม่อีกครั้ง', { tone: 'error' });
    } finally {
      setSaving(false);
    }
  }
}

function togglePin(id) {
  if (!validConditionIds.has(id)) return;
  const pinned = state.prefs.pinned.includes(id)
    ? state.prefs.pinned.filter((item) => item !== id)
    : [...state.prefs.pinned, id];
  savePreferences({ pinned });
  renderCatalog();
}

function handleClick(event) {
  const button = event.target.closest('button');
  if (!button || button.getAttribute('aria-disabled') === 'true') return;
  const { read, map, toggle, delta, filter, clear, undo, pin, effectMode } = button.dataset;
  if (button.id === 'settings-toggle') {
    state.settingsOpen = !state.settingsOpen;
    syncSettingsUi();
  } else if (effectMode) {
    savePreferences({ effectMode });
    if (demo) renderEffects(statusesOf(state.token));
  } else if (undo === 'clear') {
    void undoClearAll();
  } else if (pin) {
    togglePin(pin);
  } else if (read || map) {
    if (map) {
      document.querySelector('#search').value = '';
      setFilter('active');
    }
    const id = read || map;
    state.condition = state.condition === id ? undefined : id;
    render();
    if (state.condition) app.querySelector(`[data-read="${escapeSelector(state.condition)}"]`)?.scrollIntoView({ block: 'nearest' });
  } else if (filter) {
    setFilter(filter);
    renderCatalog();
    document.querySelector('#panel-content').scrollTop = 0;
  } else if (clear) {
    void clearAllConditions();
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

function setFilter(category) {
  state.category = category;
  for (const button of app.querySelectorAll('[data-filter]')) {
    button.setAttribute('aria-pressed', String(button.dataset.filter === category));
  }
}

let latestToken;
let cachedDpi;
let tokenAttachments;
let itemsRevision = 0;
let refreshVersion = 0;
let lastRenderedSceneReady = false;
let lastRenderedConnecting = !demo;
let player;
let permissions = [];

function applyToken() {
  if (state.connecting) return;
  const token = state.sceneReady && isToken(latestToken)
    && (latestToken.visible || player?.role === 'GM') ? latestToken : undefined;
  const previous = state.token;
  const editable = canEditToken(token, player, permissions);
  const sceneReadyChanged = lastRenderedSceneReady !== state.sceneReady;
  const connectingChanged = lastRenderedConnecting !== state.connecting;
  if (token?.id !== previous?.id) {
    state.condition = undefined;
    clearUndoBanner();
    if (!state.pending) announce('');
  }
  const shouldRender = connectingChanged || sceneReadyChanged || token?.id !== previous?.id
    || token?.name !== previous?.name || editable !== state.editable
    || JSON.stringify(statusesOf(token)) !== JSON.stringify(statusesOf(previous));
  state.token = token;
  state.editable = editable;
  lastRenderedSceneReady = state.sceneReady;
  lastRenderedConnecting = state.connecting;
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
  state.connecting = false;
  applyToken();
}

function connectionError(error) {
  console.error('Condition Rings', error);
  state.connecting = false;
  applyToken();
  announce('เชื่อมกับฉากไม่ได้ ลองเปิดแผงใหม่อีกครั้ง', { tone: 'error' });
}

followTheme();
setup();
if (!demo) OBR.onReady(() => void connect().catch(connectionError));
