import { defaults, iconKey, readIcons } from './room-icons.js';
import { iconControls, settingsPage } from './settings.js';
import { summarize } from './selection.js';
import { batchPanel, demoSelection, renderGroup } from './batch-panel.js';
import { searchCatalog } from './catalog.js';
import { setupIcons, tile } from './icon-controls.js';
import { panelSize } from './panel-layout.js';
import OBR from '@owlbear-rodeo/sdk';
import { badgeImageUrl, byId, categories, conditions, iconUrl, mapBadgeImageUrl } from './conditions.js';
import {
  PANEL, PREFS_CHANNEL, PREFS_STORAGE_KEY, STATUS_KEY, extensionIconUrl, namespace,
} from './constants.js';
import { escapeAttr, escapeHtml, escapeSelector } from './html.js';
import { canEditToken, isToken, ringLayout, statusesOf, writeStatus } from './model.js';
import { EDIT, applyEdit } from './edits.js';
import { editClient } from './edit-client.js';
import {
  defaultEffectMode, DEFAULT_EFFECT_QUALITY, readPreferences, sanitizePreferences, storePreferences,
} from './preferences.js';
import { effectiveMode, effectArt, statusEffects, stillImages, supportsAnimation } from './status-effects.js';
import { badge, conditionCard } from './view.js';
import { followTheme } from './theme.js';
import './style.css';

const UI_SYNC_CHANNEL = `${namespace}/ui-sync`;
const app = document.querySelector('#app');
const demo = !OBR.isAvailable;
const params = new URLSearchParams(location.search);
const examples = demo && params.has('group') ? demoSelection() : [];

function dedupeIds(list) {
  return [...new Set((Array.isArray(list) ? list : []).filter((id) => typeof id === 'string' && id))];
}

function readSelectionStorage(key) {
  if (!key) return [];
  try {
    const raw = sessionStorage.getItem(`${namespace}/sel/${key}`);
    return raw ? dedupeIds(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

const selKey = !demo ? params.get('sel') : null;
let tokenIds = demo
  ? examples.map(t => t.id)
  : dedupeIds(selKey ? readSelectionStorage(selKey) : params.getAll('token'));
if (!demo && selKey && !tokenIds.length) {
  tokenIds = dedupeIds(params.getAll('token'));
}
const selectedIds = new Set(tokenIds);
const isPopover = !demo && Boolean(tokenIds.length || selKey);
const isMultiple = () => tokenIds.length > 1;
const primaryTokenId = () => (!demo ? tokenIds[0] : undefined);

let batches;
const validConditionIds = new Set(byId.keys());
const loadedIcons = new Set();
const demoCell = 112;
const example = { id: 'demo', name: 'นักเดินทางแห่ง Ten-Towns', metadata: {} };
const preview = new URLSearchParams(location.search).get('preview');
const initialConditions = demo && statusEffects.has(preview) ? [[preview]]
  : [['exhaustion', 2], ['poisoned'], ['concentration'], ['hexblades-curse']];
const SLOT_ORDER = { aura: 0, overlay: 1 };
let catalogImages;
let icons;
let iconSettingsPanel;
let iconLayout = defaults;
let scrollSnapshot;
let undoClear;
let undoingClear = false;
let noticeTimer;
let autoFocused = false;
let prefsSynced = false;
let receivedSnapshot = false;
let fallbackTriggered = false;
let pendingPrefsPatch;
let pendingEffectOverrides;
let pendingResetOverrides = false;
let selfConnectionId;

let highlightedId;
let searchMatches = [];
for (const [id, level] of initialConditions) writeStatus(example, id, true, level);

const state = {
  token: demo ? example : undefined,
  sceneReady: demo,
  connecting: !demo,
  editable: demo,
  condition: undefined,
  category: 'all',
  settingsOpen: false,
  prefs: readPreferences(validConditionIds),
};

function setup() {
  document.body.classList.toggle('demo', demo);
  app.innerHTML = `
    ${examples.length ? `<section class="demo-board"><div class="board-heading"><p>Condition Rings</p><h2>ทดลองแก้หลายโทเคน</h2></div><div id="group-board"></div></section>` : demo ? `<section class="demo-board" aria-label="แผนที่จำลอง">
      <div class="board-heading"><p>Icewind Dale · Medium · 1 × 1 ช่อง</p><h2>เส้นทางสู่ Ten-Towns</h2></div>
      <div class="map-grid" style="--grid: ${demoCell}px" aria-label="โทเคนตัวอย่าง">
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
          <div class="view-switch" role="group" aria-label="มุมมอง">
            <button type="button" data-view="list" aria-label="Compact List" title="รายการ">
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5h1m4 0h9M3 10h1m4 0h9M3 15h1m4 0h9"/></svg>
            </button>
            <button type="button" data-view="grid" aria-label="Icon Grid" title="ตารางไอคอน">
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 3h5v5H3zM12 3h5v5h-5zM3 12h5v5H3zM12 12h5v5h-5z"/></svg>
            </button>
          </div>
          <button class="icon-btn settings-toggle" id="settings-toggle" type="button" aria-expanded="false" aria-controls="settings-page" aria-label="ตั้งค่า" title="ตั้งค่า">
            <span aria-hidden="true">⚙</span>
          </button>
          ${isPopover ? '<button class="icon-btn close" type="button" aria-label="ปิดแผง" title="ปิดแผง">×</button>' : ''}
        </div>
      </header>
      ${settingsPage()}
      <div class="selection">
        <span id="token-name"></span>
        <div class="selection-meta">
          <span id="count" class="count"></span>
          <button type="button" id="clear-all" class="clear-all-btn" data-clear="all" hidden>ล้างทั้งหมด</button>
        </div>
      </div>
      <div id="group-controls" hidden>
        <span>Exhaustion</span>
        <button data-step="-1" aria-label="ลด Exhaustion ทุกตัว">−</button>
        <output aria-label="ช่วงระดับ Exhaustion"></output>
        <button data-step="1" aria-label="เพิ่ม Exhaustion ทุกตัว">+</button>
      </div>
      <dialog id="confirm-clear" aria-labelledby="clear-title">
        <h2 id="clear-title">ล้างสถานะทั้งหมด</h2>
        <p></p>
        <div class="card-actions"><button data-cancel autofocus>ยกเลิก</button><button data-confirm>ยืนยันการล้าง</button></div>
      </dialog>
      <div id="active-strip" role="group" aria-label="สถานะที่ติดอยู่" hidden></div>
      <div class="panel-controls" id="panel-controls">
        <div class="search-bar">
          <label class="sr-only" for="search">ค้นหาสถานะ</label>
          <span id="search-help" class="sr-only">ค้นด้วยชื่อหรือคำย่อ เช่น ADV, DIS, HBC, SoF ใช้ลูกศรเลือกและ Enter เพื่อเปลี่ยนสถานะ</span>
          <span id="search-status" class="sr-only" role="status"></span>
          <input id="search" type="search" placeholder="ไทย / English / คำย่อ" aria-describedby="search-help" aria-controls="conditions" autocomplete="off">
        </div>
        <select id="category" aria-label="กรองสถานะ">
          ${categories.map(({ id, label }) => `<option value="${escapeAttr(id)}">${escapeHtml(label)}</option>`).join('')}
        </select>
      </div>
      <p id="read-only" class="message" hidden>อ่านได้อย่างเดียว · การแก้สถานะขึ้นอยู่กับสิทธิ์ของโทเคนในห้อง</p>
      <div class="panel-content" id="panel-content" role="region" aria-label="รายการสถานะ" tabindex="0">
        <div id="conditions" class="conditions"></div>
      </div>
      <div id="message" class="message" role="status" aria-live="polite" hidden></div>
      <div id="icon-tip" role="tooltip" hidden><strong></strong><span></span></div>
      <dialog id="icon-detail" aria-label="รายละเอียดสถานะ">
        <div class="card-body"></div>
        <div class="card-actions"><button data-pin=""></button><button data-dismiss>ปิด</button></div>
      </dialog>
      <footer class="panel-footer">
        <span class="grid-hint">คลิกขวา / กดค้างเพื่อดูรายละเอียด</span>
        <a href="/credits.txt" target="_blank" rel="noopener noreferrer">SRD 5.2.1 · เครดิต</a>
      </footer>
    </section>`;

  if (demo) {
    const switcher = document.createElement('a');
    switcher.href = isMultiple() ? '/' : '/?group=1';
    switcher.textContent = isMultiple() ? 'ลองโทเคนเดียว' : 'ลองหลายโทเคน';
    app.querySelector('.board-heading').append(switcher);
  }
  iconSettingsPanel = iconControls(document.querySelector('#settings-page'), OBR, layout => {
    iconLayout = layout;
    if (demo && !isMultiple()) renderMap(activeStatuses());
  });
  if (demo) iconSettingsPanel.connect();
  icons = setupIcons(app, activeStatuses, state);
  batches = batchPanel(() => state.group, submit, announce, demo ? undefined : edits.submitBatch);
  document.querySelector('#category').addEventListener('change', event => {
    setFilter(event.target.value);
    renderCatalog();
    document.querySelector('#panel-content').scrollTop = 0;
  });
  const searchInput = document.querySelector('#search');
  app.addEventListener('mousedown', event => {
    if (event.button === 0 && document.activeElement === searchInput
      && event.target.closest('#conditions [data-pin]')) event.preventDefault();
  });
  searchInput.addEventListener('input', () => {
    highlightedId = undefined;
    renderCatalog();
    document.querySelector('#panel-content').scrollTop = 0;
  });
  searchInput.addEventListener('keydown', (event) => {
    if (event.isComposing || !searchInput.value.trim() || !state.token) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.repeat || !highlightedId || !state.editable) return;
      const enabled = shouldAdd(highlightedId);
      void changeCondition(highlightedId, enabled);
      return;
    }
    // Keep ArrowLeft/ArrowRight free for cursor editing inside #search in Grid View too.
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (!step || !searchMatches.length) return;
    event.preventDefault();
    const from = searchMatches.findIndex(c => c.id === highlightedId);
    const next = from < 0 ? 0 : Math.max(0, Math.min(from + step, searchMatches.length - 1));
    highlight(searchMatches[next].id, true);
  });

  document.querySelector('#individual-effects').addEventListener('change', event => {
    const id = event.target.dataset.effectId;
    if (!statusEffects.has(id)) return;
    savePreferences(
      { effectOverrides: { ...state.prefs.effectOverrides, [id]: event.target.value } },
      { overrideEntry: [id, event.target.value] },
    );
    if (demo && !isMultiple()) renderEffects(activeStatuses());
  });
  document.querySelector('#reset-effects').onclick = () => {
    savePreferences({ effectMode: defaultEffectMode(), effectQuality: DEFAULT_EFFECT_QUALITY, effectOverrides: {} }, { resetOverrides: true });
    if (demo && !isMultiple()) renderEffects(activeStatuses());
  };
  document.querySelector('#hide-legacy').addEventListener('change', (event) => {
    savePreferences({ hideLegacy: event.target.checked });
    renderCatalog();
  });

  document.addEventListener('keydown', handleKeydown);
  window.addEventListener('storage', (event) => {
    if (event.key === PREFS_STORAGE_KEY || event.key === null) {
      applyIncomingPreferences(readPreferences(validConditionIds));
    }
    const activePlayerId = currentPlayerId();
    if (activePlayerId && (event.key === iconKey(activePlayerId) || event.key === null)) {
      iconSettingsPanel.sync(readIcons(activePlayerId));
    }
  });

  app.addEventListener('load', (event) => {
    const img = event.target;
    if (img instanceof HTMLImageElement && img.classList.contains('badge')) {
      const raw = img.getAttribute('src');
      if (raw) loadedIcons.add(raw);
      if (img.src) loadedIcons.add(img.src);
    }
  }, true);
  app.addEventListener('click', handleClick);
  if ('IntersectionObserver' in window) {
    catalogImages = new IntersectionObserver((entries, observer) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting || !target.isConnected || !target.dataset.src) continue;
        const src = target.dataset.src;
        loadedIcons.add(src);
        target.src = src;
        delete target.dataset.src;
        observer.unobserve(target);
      }
    }, { root: document.querySelector('#panel-content'), rootMargin: '112px 0px' });
  }
  if (demo && !isMultiple()) setupDrag();
  syncSettingsUi();
  if (examples.length) applyToken();
  else render();
}

function handleKeydown(event) {
  if (event.key !== 'Escape' || event.defaultPrevented || app.querySelector('dialog[open]')) return;
  if (CSS.supports('selector(select:open)') && app.querySelector('select:open')) return;
  if (state.settingsOpen) {
    event.preventDefault();
    showSettings(false);
    return;
  }
  const search = document.querySelector('#search');
  if (document.activeElement === search && search.value) {
    event.preventDefault();
    search.value = '';
    renderCatalog();
    document.querySelector('#panel-content').scrollTop = 0;
    return;
  }
  if (!demo && isPopover) {
    event.preventDefault();
    void OBR.popover.close(PANEL);
  }
}

function currentPlayerId() {
  if (demo) return 'demo';
  if (player?.id) return player.id;
  if (!OBR.isAvailable || !OBR.isReady) return undefined;
  try {
    return OBR.player.id;
  } catch {
    return undefined;
  }
}

function samePrefs(a, b) {
  if (!a || !b) return false;
  if (a.effectMode !== b.effectMode || a.effectQuality !== b.effectQuality
      || a.hideLegacy !== b.hideLegacy || a.view !== b.view) return false;
  if (a.pinned.length !== b.pinned.length || a.pinned.some((id, index) => id !== b.pinned[index])) return false;
  const aKeys = Object.keys(a.effectOverrides);
  const bKeys = Object.keys(b.effectOverrides);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => a.effectOverrides[key] === b.effectOverrides[key]);
}

function mergePendingPreferences(sanitized) {
  if (!pendingPrefsPatch && !pendingEffectOverrides && !pendingResetOverrides) return sanitized;
  const merged = { ...sanitized, ...pendingPrefsPatch };
  if (pendingResetOverrides) {
    merged.effectOverrides = {};
  } else if (pendingEffectOverrides) {
    merged.effectOverrides = { ...sanitized.effectOverrides, ...pendingEffectOverrides };
  }
  return sanitizePreferences(merged, validConditionIds);
}

function applyIncomingPreferences(raw, { mergePending = false } = {}) {
  const sanitized = sanitizePreferences(raw, validConditionIds);
  const next = mergePending ? mergePendingPreferences(sanitized) : sanitized;
  if (samePrefs(state.prefs, next)) return;
  const oldView = state.prefs.view;
  state.prefs = next;
  if (oldView !== state.prefs.view) {
    state.condition = undefined;
    void fitPanel();
  }
  syncSettingsUi();
  renderCatalog();
  icons.refreshDialog();
  if (demo && !isMultiple()) renderEffects(activeStatuses());
}

function savePreferences(patch, { overrideEntry, resetOverrides = false } = {}) {
  const { prefs, persisted } = storePreferences({ ...state.prefs, ...patch }, validConditionIds);
  state.prefs = prefs;
  const cleanPatch = {};
  for (const key of Object.keys(patch)) {
    if (key in prefs) cleanPatch[key] = prefs[key];
  }
  if (!prefsSynced) {
    const { effectOverrides: _ignored, ...scalarPatch } = cleanPatch;
    if (Object.keys(scalarPatch).length) {
      pendingPrefsPatch = { ...pendingPrefsPatch, ...scalarPatch };
    }
    if (resetOverrides) {
      pendingResetOverrides = true;
      pendingEffectOverrides = undefined;
    } else if (overrideEntry) {
      pendingResetOverrides = false;
      pendingEffectOverrides = { ...pendingEffectOverrides, [overrideEntry[0]]: overrideEntry[1] };
    } else if ('effectOverrides' in cleanPatch) {
      pendingResetOverrides = false;
      pendingEffectOverrides = { ...pendingEffectOverrides, ...cleanPatch.effectOverrides };
    }
  }
  syncSettingsUi();
  if (!demo && OBR.isAvailable) {
    // When storage is blocked and we have not yet received the host snapshot,
    // wait to merge single-effect overrides against snapshot.prefs before sending
    // effectOverrides so we never overwrite another effect's override in RAM.
    const deferOverrides = !persisted && !prefsSynced && !fallbackTriggered && Boolean(overrideEntry);
    const outgoingPatch = deferOverrides
      ? Object.fromEntries(Object.entries(cleanPatch).filter(([key]) => key !== 'effectOverrides'))
      : cleanPatch;
    if (Object.keys(outgoingPatch).length) {
      void OBR.broadcast.sendMessage(UI_SYNC_CHANNEL, { kind: 'prefs-patch', patch: outgoingPatch }, { destination: 'LOCAL' }).catch(() => {});
    }
    const touchedEffects = 'effectMode' in cleanPatch || 'effectQuality' in cleanPatch || 'effectOverrides' in cleanPatch;
    if (persisted || (fallbackTriggered && !receivedSnapshot && touchedEffects)) {
      void OBR.broadcast.sendMessage(PREFS_CHANNEL, state.prefs, { destination: 'LOCAL' }).catch(() => {});
    }
  }
}

function showSettings(open) {
  const panel = app.querySelector('.panel');
  const content = document.querySelector('#panel-content');
  const search = document.querySelector('#search');
  if (open) {
    scrollSnapshot = { top: content.scrollTop, outer: panel.scrollTop,
      start: search.selectionStart, end: search.selectionEnd };
  }
  state.settingsOpen = open;
  syncSettingsUi();
  if (open) {
    iconSettingsPanel.show();
    panel.scrollTop = 0;
    document.querySelector('#settings-back').focus({ preventScroll: true });
  } else {
    icons.refresh();
    document.querySelector('#settings-toggle').focus({ preventScroll: true });
    if (document.activeElement === search && scrollSnapshot?.start != null && scrollSnapshot?.end != null) {
      search.setSelectionRange(scrollSnapshot.start, scrollSnapshot.end);
    }
    const saved = scrollSnapshot;
    // The host resizes the iframe after the menu becomes visible. Until
    // then a taller settings viewport can clamp a list near its bottom.
    const restore = () => {
      if (state.settingsOpen || saved !== scrollSnapshot) return;
      content.scrollTop = saved.top;
      panel.scrollTop = saved.outer;
    };
    restore();
    if (!demo) {
      const controller = new AbortController();
      const stop = () => controller.abort();
      const options = { signal: controller.signal };
      window.addEventListener('resize', restore, options);
      for (const type of ['wheel', 'pointerdown', 'keydown']) {
        window.addEventListener(type, stop, { ...options, capture: true });
      }
      setTimeout(stop, 1000);
    }
  }
  void fitPanel();
}

async function fitPanel() {
  if (demo || !isPopover) return;
  try {
    const [width, height] = await Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight()]);
    const size = panelSize(state.settingsOpen ? 'settings' : state.prefs.view, width, height);
    await Promise.all([OBR.popover.setWidth(PANEL, size.width), OBR.popover.setHeight(PANEL, size.height)]);
  } catch (error) { console.warn('Condition Rings panel size', error); }
}

function syncSettingsUi() {
  app.querySelector('.panel').dataset.layout = state.prefs.view;
  for (const button of app.querySelectorAll('[data-view]')) {
    button.setAttribute('aria-pressed', String(button.dataset.view === state.prefs.view));
  }
  const toggle = document.querySelector('#settings-toggle');
  const page = document.querySelector('#settings-page');
  if (toggle) toggle.setAttribute('aria-expanded', String(state.settingsOpen));
  page.hidden = !state.settingsOpen;
  for (const btn of app.querySelectorAll('[data-effect-mode]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.effectMode === state.prefs.effectMode));
  }
  for (const btn of app.querySelectorAll('[data-effect-quality]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.effectQuality === state.prefs.effectQuality));
  }
  const { effectMode, effectOverrides } = state.prefs;
  let enabled = 0;
  for (const select of app.querySelectorAll('[data-effect-id]')) {
    const id = select.dataset.effectId;
    select.value = effectOverrides[id] ?? (supportsAnimation(statusEffects.get(id)) ? 'animated' : 'auto');
    if (effectiveMode(id, effectMode, effectOverrides) !== 'off') enabled++;
  }
  app.querySelector('#effect-count').textContent = `เปิด ${enabled}/${statusEffects.size}`;
  app.querySelector('#effect-limit').textContent = effectMode === 'off'
    ? 'ปิดทั้งหมดอยู่ ค่าด้านล่างจะมีผลเมื่อเปิดอีกครั้ง'
    : effectMode === 'static' ? 'แสดงเฉพาะภาพนิ่งสำหรับเอฟเฟกต์ที่เปิดอยู่'
      : 'เลือกแอนิเมชัน ภาพนิ่ง หรือปิดแยกแต่ละเอฟเฟกต์ได้';
  const hideLegacy = document.querySelector('#hide-legacy');
  if (hideLegacy) hideLegacy.checked = state.prefs.hideLegacy;
}

function activeStatuses() {
  return state.group?.statuses ?? statusesOf(state.token);
}

function shouldAdd(id) {
  const status = activeStatuses().find(s => s.id === id);
  return !status || Boolean(status.partial);
}

function tokenStatusHeading() {
  if (state.group) return `เลือก ${state.group.selected} โทเคน`;
  if (state.token) return state.token.name || 'โทเคน';
  if (state.connecting) return 'กำลังเชื่อมต่อฉาก…';
  if (!state.sceneReady) return 'เปิดฉากใน Owlbear Rodeo ก่อน';
  if (isPopover) return 'ไม่พบโทเคนนี้ในฉากแล้ว';
  return 'เลือกโทเคนหนึ่งตัวบนแผนที่';
}

function render() {
  const focused = document.activeElement;
  const { read, toggle, delta, pin, icon, remove } = focused?.dataset ?? {};
  const inDialog = Boolean(focused?.closest('#icon-detail'));
  const pinnedShortcut = focused?.closest('.shortcuts');
  const keyboardFocus = Boolean(focused?.matches?.(':focus-visible'));
  const active = activeStatuses();

  const name = document.querySelector('#token-name');
  name.textContent = tokenStatusHeading();
  name.title = name.textContent;
  const count = document.querySelector('#count');
  count.hidden = !state.token && !state.group;
  count.textContent = `${active.length} สถานะ`;
  document.querySelector('#panel-controls').hidden = !state.token;
  document.querySelector('#clear-all').hidden = !state.token || !state.editable || !active.length;
  document.querySelector('#read-only').hidden = !state.token || state.editable || state.connecting;

  renderGroup(state.group);
  icons.refresh();
  renderCatalog();
  if (demo && !isMultiple()) renderMap(active);

  if (state.token && !autoFocused) {
    autoFocused = true;
    if (!focused || focused === document.body) {
      document.querySelector('#search')?.focus({ preventScroll: true });
      return;
    }
  }

  if (focused && document.activeElement !== focused) {
    const replacement = inDialog ? undefined
      : remove ? app.querySelector(`[data-remove="${escapeSelector(remove)}"]`) ?? app.querySelector('[data-remove]') ?? document.querySelector('#search')
      : read ? app.querySelector(`[data-read="${escapeSelector(read)}"]`)
      : pin ? app.querySelector(`[data-pin="${escapeSelector(pin)}"]`) ?? app.querySelector(`[data-read="${escapeSelector(pin)}"]`)
      : toggle ? app.querySelector(`.catalog-group${pinnedShortcut ? '.shortcuts' : ':not(.shortcuts)'} [data-toggle="${escapeSelector(toggle)}"]`)
        ?? app.querySelector(`[data-icon="${escapeSelector(toggle)}"]`)
        ?? app.querySelector(`[data-read="${escapeSelector(toggle)}"]`)
        ?? document.querySelector('#category')
      : icon ? app.querySelector(`.catalog-group${pinnedShortcut ? '.shortcuts' : ':not(.shortcuts)'} [data-icon="${escapeSelector(icon)}"]`)
        ?? app.querySelector(`[data-icon="${escapeSelector(icon)}"]`)
        ?? document.querySelector('#category')
      : delta ? app.querySelector(`[data-delta="${escapeSelector(delta)}"]:enabled`) ?? app.querySelector('[data-delta]:enabled') ?? app.querySelector('[data-read="exhaustion"]')
      : undefined;
    replacement?.focus({ preventScroll: !keyboardFocus });
  }
}

function highlight(id, scroll = false) {
  const list = document.querySelector('#conditions');
  list.querySelector('.search-target')?.classList.remove('search-target');
  const target = id && list.querySelector(`[data-read="${escapeSelector(id)}"],[data-icon="${escapeSelector(id)}"]`);
  highlightedId = target ? id : undefined;
  const status = document.querySelector('#search-status');
  if (!target) {
    status.textContent = document.querySelector('#search').value.trim() ? 'ไม่พบสถานะ' : '';
    return;
  }
  target.classList.add('search-target');
  const condition = byId.get(id);
  status.textContent = `${condition.name} ${condition.thai} · ${searchMatches.length} รายการ`;
  if (scroll) target.scrollIntoView({ block: 'nearest' });
}

const catalogRows = new Map();
let catalogLayout;
function renderCatalog() {
  const list = document.querySelector('#conditions');
  if (!state.token) {
    catalogLayout = undefined;
    catalogImages?.disconnect();
    searchMatches = [];
    highlightedId = undefined;
    if (isMultiple() && state.group && !state.group.visible.length) {
      list.innerHTML = '<p class="empty">ไม่พบโทเคนที่มองเห็นได้ในกลุ่มที่เลือกแล้ว</p>';
    } else {
      list.replaceChildren();
    }
    return;
  }
  const query = document.querySelector('#search').value.trim();
  const active = new Map(activeStatuses().map((status) => [status.id, status]));
  const pinnedSet = new Set(state.prefs.pinned);
  const matches = searchCatalog(query, {
    active, pinned: pinnedSet, category: state.category, hideLegacy: state.prefs.hideLegacy,
  });
  const pinnedMatches = query || ['active', 'pinned'].includes(state.category) ? []
    : matches.filter(c => pinnedSet.has(c.id));
  const grid = state.prefs.view === 'grid';
  const layout = [state.prefs.view, pinnedMatches.map(c => c.id).join(','), matches.map(c => c.id).join(',')].join('|');
  const rebuild = layout !== catalogLayout;
  if (rebuild) catalogImages?.disconnect();

  // Retain unchanged rows and their decoded images across rapid edits.
  const sections = [];
  function group(title, entries, shortcuts = false) {
    if (!entries.length) return;
    const section = rebuild && document.createElement('section');
    if (section) {
      section.className = 'catalog-group' + (shortcuts || grid ? ' tiles' : '');
      if (shortcuts) section.classList.add('shortcuts');
      if (title) {
        const heading = document.createElement('h2');
        heading.textContent = title;
        section.append(heading);
      }
      sections.push(section);
    }
    for (const condition of entries) {
      const id = condition.id;
      const status = active.get(id);
      const pinned = pinnedSet.has(id);
      const slot = (shortcuts ? 'pin' : state.prefs.view) + '/' + id;
      const key = [state.group?.editable.length, status?.ratio, status?.level ?? Boolean(status), pinned, state.editable, state.condition === id].join('/');
      let row = catalogRows.get(slot);
      if (row?.key !== key) {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = grid || shortcuts
          ? tile(condition, status, state.editable, pinned, state.group?.editable.length, loadedIcons)
          : catalogRow(condition, status, pinned);
        const element = wrapper.firstElementChild;
        if (!rebuild) {
          if (catalogImages) {
            for (const img of row.element.querySelectorAll('img[data-src]')) catalogImages.unobserve(img);
            for (const img of element.querySelectorAll('img[data-src]')) catalogImages.observe(img);
          }
          row.element.replaceWith(element);
        }
        row = { key, element };
        catalogRows.set(slot, row);
      }
      if (section) section.append(row.element);
    }
  }

  const emptyText = query
    ? 'ไม่พบสถานะที่ตรงกับคำค้น'
    : state.category === 'pinned' ? 'ยังไม่มีสถานะที่ปักหมุด'
    : state.category === 'active'
      ? 'โทเคนนี้ยังไม่มีสถานะ'
      : 'ไม่มีสถานะในหมวดหมู่นี้';

  if (matches.length) {
    group('ปักหมุด', pinnedMatches, true);
    group(pinnedMatches.length ? 'รายการสถานะ' : '', matches);
    if (rebuild) list.replaceChildren(...sections);
  } else list.innerHTML = `<p class="empty">${escapeHtml(emptyText)}</p>`;
  catalogLayout = layout;

  searchMatches = query ? matches : [];
  const selected = searchMatches.find(c => c.id === highlightedId) ?? searchMatches[0];
  highlight(selected?.id);
  if (rebuild && catalogImages) {
    for (const image of list.querySelectorAll('img[data-src]')) catalogImages.observe(image);
  }
}

function catalogRow(condition, status, pinned) {
  const { id, name, thai } = condition;
  const safeId = escapeAttr(id);
  const expanded = state.condition === id;
  const remove = status && !status.partial;
  const ratio = status?.ratio ?? (state.group && state.editable ? '0/' + state.group.editable.length : '');
  const label = `${remove ? 'นำออก' : 'เพิ่ม'} ${thai} ${ratio}`;
  const pinLabel = `${pinned ? 'เลิกปักหมุด' : 'ปักหมุด'} ${thai}`;
  const url = status ? badgeImageUrl(status) : iconUrl(id);
  const lazy = Boolean(catalogImages) && !status && !loadedIcons.has(url);
  return `<div class="catalog-entry">
    <div class="condition-row ${status ? 'active' : ''} ${status?.partial ? 'partial' : ''}">
      <button type="button" class="read" data-read="${safeId}" aria-controls="info-${safeId}" aria-expanded="${expanded}">
        ${badge(id, status, { lazy })}
        <span><strong lang="en">${escapeHtml(name)}</strong><small>${escapeHtml(thai)}${status?.level ? ` · ระดับ ${status.level}` : ''}</small></span>
        ${ratio ? `<span class="ratio">${ratio}</span>` : ''}
        <span class="row-chevron" aria-hidden="true"></span>
      </button>
      <button type="button" class="pin-btn ${pinned ? 'pinned' : ''}" data-pin="${safeId}" aria-pressed="${pinned}" aria-label="${escapeAttr(pinLabel)}" title="${escapeAttr(pinned ? 'เลิกปักหมุด' : 'ปักหมุด')}">${pinned ? '★' : '☆'}</button>
      ${state.editable ? `<button type="button" class="toggle" data-toggle="${safeId}" aria-label="${escapeAttr(label)}" title="${escapeAttr(label)}">${remove ? '−' : '+'}</button>` : ''}
    </div>
    <div id="info-${safeId}" class="inline-detail" ${expanded ? '' : 'hidden'}>
      ${expanded ? conditionCard(condition, status) : ''}
      ${expanded && !isMultiple() && status?.level && state.editable ? `<div class="stepper" aria-label="ปรับระดับอ่อนล้า">
        <span>ระดับอ่อนล้า</span>
        <button type="button" data-delta="-1" aria-label="ลดระดับอ่อนล้า" ${status.level === 1 ? 'disabled' : ''}>−</button>
        <b>${status.level}</b>
        <button type="button" data-delta="1" aria-label="เพิ่มระดับอ่อนล้า" ${status.level === 6 ? 'disabled' : ''}>+</button>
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
  const quality = state.prefs.effectQuality;
  const qualityChanged = container.dataset.quality !== quality;
  container.dataset.quality = quality;
  const modeFor = id => effectiveMode(id, state.prefs.effectMode, state.prefs.effectOverrides);
  const ordered = active
    .filter(({ id }) => modeFor(id) !== 'off')
    .map(({ id }) => ({ id, art: effectArt(id, quality), mode: modeFor(id) }))
    .sort((a, b) => {
      const slotDiff = (SLOT_ORDER[a.art.slot] ?? 1) - (SLOT_ORDER[b.art.slot] ?? 1);
      if (slotDiff !== 0) return slotDiff;
      const priorityDiff = (a.art.priority ?? 100) - (b.art.priority ?? 100);
      return priorityDiff !== 0 ? priorityDiff : a.id.localeCompare(b.id);
    });

  const activeIds = new Set(ordered.map(({ id }) => id));
  const existing = new Map();
  for (const child of [...container.children]) {
    if (qualityChanged || !activeIds.has(child.dataset.effect) || child.dataset.mode !== modeFor(child.dataset.effect)) {
      if (child instanceof HTMLVideoElement) {
        child.pause();
        child.removeAttribute('src');
        child.load();
      }
      child.remove();
    } else {
      existing.set(child.dataset.effect, child);
    }
  }

  for (const { id, art, mode } of ordered) {
    const px = `${demoCell * (art.scale ?? 1.8)}px`;
    const current = existing.get(id);
    if (current) continue;

    const staticSrc = art.static ?? art.resting;
    if (mode === 'static') {
      const still = stillImages.get(id);
      const image = createStaticEffectElement(id, still?.url ?? staticSrc, px, mode);
      if (still) {
        image.style.width = `${demoCell * still.width / still.height}px`;
        image.style.height = `${demoCell}px`;
      }
      container.append(image);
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
    const replaceWithImage = src => {
      if (!video.isConnected) return;
      const image = createStaticEffectElement(id, src, px, mode);
      image.style.zIndex = video.style.zIndex;
      video.replaceWith(image);
    };
    video.addEventListener('error', () => replaceWithImage(staticSrc), { once: true });
    if (art.intro) {
      video.addEventListener('ended', () => {
        if (!video.isConnected) return;
        if (new URL(art.resting, location.origin).pathname.endsWith('.png')) {
          replaceWithImage(art.resting);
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
  const layers = new Map(ordered.map(({ id }, index) => [id, index]));
  for (const child of container.children) child.style.zIndex = layers.get(child.dataset.effect);
}

function renderMap(active) {
  renderEffects(active);
  const markers = document.querySelector('#markers');
  const size = demoCell * (iconLayout.size / 100);
  const positions = ringLayout({ x: 0, y: 0, width: demoCell, height: demoCell, size }, active.length, iconLayout);
  markers.style.setProperty('--demo-size', size + 'px');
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
  undoClear = undefined;
  undoingClear = false;
}

function announce(text, { tone = 'info', undoLabel = '', autoClearMs = 0, onExpire } = {}) {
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
    noticeTimer = setTimeout(() => {
      noticeTimer = undefined;
      onExpire?.();
      announce('');
    }, autoClearMs);
  }
}

function showUndoClear(tokenId, previousStatuses, clearKey) {
  clearUndoBanner();
  const current = { tokenId, statuses: previousStatuses, clearKey };
  undoClear = current;
  announce(`ล้าง ${previousStatuses.length} สถานะแล้ว`, {
    undoLabel: 'เลิกทำ (Undo)',
    autoClearMs: 5000,
    onExpire: () => { if (undoClear === current) undoClear = undefined; },
  });
}

const latest = new Map(examples.map(t => [t.id, t]));
let queuedRedraw = false;
function scheduleRedraw() {
  if (!isMultiple()) return applyToken();
  if (queuedRedraw) return;
  queuedRedraw = true;
  queueMicrotask(() => {
    queuedRedraw = false;
    applyToken();
  });
}
const edits = editClient(
  id => latest.get(id),
  (token, id) => {
    if (token) latest.set(id, token);
    else latest.delete(id);
  },
  scheduleRedraw,
);

async function submit(change, tokenId = primaryTokenId()) {
  if (demo) {
    const op = { ...change, key: crypto.randomUUID() };
    const affected = applyEdit(isMultiple() ? latest.get(tokenId) : example, op);
    if (isMultiple()) scheduleRedraw();
    else render();
    return { key: op.key, affected };
  }
  return edits.submit(change, tokenId);
}

async function changeCondition(id, enabled, delta) {
  if (!state.token || !state.editable) return;
  if (isMultiple()) return batches.change({ kind: 'set', id, enabled });
  const version = refreshVersion;
  if (!undoClear) announce('');
  try {
    await submit(delta ? { kind: 'step', id, delta } : { kind: 'set', id, enabled });
  } catch (error) {
    console.error('Condition Rings', error);
    if (version === refreshVersion) {
      const current = undoClear;
      announce('บันทึกสถานะไม่ได้ กรุณาลองอีกครั้ง', {
        tone: 'error',
        undoLabel: current ? 'เลิกทำ (Undo)' : '',
        autoClearMs: current ? 5000 : 0,
        onExpire: current ? () => { if (undoClear === current) undoClear = undefined; } : undefined,
      });
    }
  }
}

async function clearAllConditions() {
  if (!state.token || !state.editable || !activeStatuses().length) return;
  const tokenId = state.token.id;
  const expected = statusesOf(state.token);
  if (!expected.length) return;
  const version = refreshVersion;
  state.condition = undefined;
  announce('');
  try {
    const result = await submit({ kind: 'clear', expected });
    if (version !== refreshVersion || state.token?.id !== tokenId) return;
    if (result.affected.length) showUndoClear(tokenId, result.affected, result.key);
    else announce('สถานะเปลี่ยนไปแล้ว จึงไม่ได้ล้าง', { autoClearMs: 3000 });
  } catch (error) {
    console.error('Condition Rings', error);
    if (version === refreshVersion) announce('ล้างสถานะไม่ได้ ลองใหม่อีกครั้ง', { tone: 'error' });
  }
}

async function undoClearAll() {
  if (!undoClear || undoingClear || !state.editable || undoClear.tokenId !== state.token?.id) return;
  const current = undoClear;
  const { statuses, clearKey } = current;
  const version = refreshVersion;
  undoingClear = true;
  announce('กำลังกู้คืนสถานะ…', { undoLabel: 'เลิกทำ (Undo)' });
  try {
    const { affected } = await submit({ kind: 'undo', clearKey, entries: statuses });
    if (undoClear === current) undoClear = undefined;
    if (version !== refreshVersion) return;
    const skipped = statuses.length - affected.length;
    announce(`กู้คืน ${affected.length} สถานะแล้ว` + (skipped ? ` ข้าม ${skipped} ที่เปลี่ยนแล้ว` : ''),
      { autoClearMs: 2500 });
  } catch (error) {
    console.error('Condition Rings', error);
    if (version === refreshVersion && undoClear === current) {
      announce('กู้คืนสถานะไม่ได้ ลองใหม่อีกครั้ง', {
        tone: 'error',
        undoLabel: 'เลิกทำ (Undo)',
        autoClearMs: 5000,
        onExpire: () => { if (undoClear === current) undoClear = undefined; },
      });
    }
  } finally {
    undoingClear = false;
  }
}

function togglePin(id) {
  if (!validConditionIds.has(id)) return;
  const content = document.querySelector('#panel-content');
  const search = document.querySelector('#search');
  const typing = document.activeElement === search;
  const offset = content.scrollTop;
  const pinned = state.prefs.pinned.includes(id)
    ? state.prefs.pinned.filter((item) => item !== id)
    : [...state.prefs.pinned, id];
  savePreferences({ pinned });
  renderCatalog();
  content.scrollTop = offset;
  if (document.querySelector('#icon-detail').open) {
    icons.refreshDialog();
    return;
  }
  if (typing) return;
  (content.querySelector(`[data-pin="${escapeSelector(id)}"]`) ?? document.querySelector('#search')).focus({ preventScroll: true });
}

function handleClick(event) {
  const button = event.target.closest('button');
  if (!button || button.getAttribute('aria-disabled') === 'true') return;
  const { read, map, toggle, delta, clear, undo, pin, effectMode } = button.dataset;
  if (button.dataset.view) {
    if (button.dataset.view === state.prefs.view) return;
    state.condition = undefined;
    savePreferences({ view: button.dataset.view });
    renderCatalog();
    document.querySelector('#panel-content').scrollTop = 0;
    void fitPanel();
  } else if (button.dataset.step) {
    void batches.change({ kind: 'step', id: 'exhaustion', delta: Number(button.dataset.step) });
  } else if (button.hasAttribute('data-expand')) {
    icons.expand();
  } else if (button.dataset.remove) {
    const id = button.dataset.remove;
    if (!state.editable) return icons.open(id, button);
    const index = activeStatuses().findIndex(s => s.id === id);
    void changeCondition(id, false);
    queueMicrotask(() => {
      const remaining = app.querySelectorAll('[data-remove]');
      (remaining[index] ?? remaining[index - 1] ?? document.querySelector('#search')).focus({ preventScroll: true });
    });
  } else if (button.dataset.icon && !state.editable) {
    icons.open(button.dataset.icon, button);
  } else if (button.id === 'settings-toggle' || button.id === 'settings-back') {
    showSettings(!state.settingsOpen);
  } else if (button.dataset.effectQuality) {
    savePreferences({ effectQuality: button.dataset.effectQuality });
    if (demo && !isMultiple()) renderEffects(activeStatuses());
  } else if (effectMode) {
    savePreferences({ effectMode });
    if (demo && !isMultiple()) renderEffects(activeStatuses());
  } else if (undo === 'clear') {
    if (isMultiple()) void batches.undo();
    else void undoClearAll();
  } else if (pin) {
    togglePin(pin);
  } else if (read || map) {
    if (map && state.prefs.view === 'grid') return icons.open(map, button);
    if (map) {
      document.querySelector('#search').value = '';
      setFilter('active');
    }
    const id = read || map;
    state.condition = state.condition === id ? undefined : id;
    render();
    if (state.condition) app.querySelector(`[data-read="${escapeSelector(state.condition)}"]`)?.scrollIntoView({ block: 'nearest' });
  } else if (clear) {
    if (isMultiple()) batches.change({ kind: 'clear' });
    else void clearAllConditions();
  } else if (toggle) {
    const enabled = shouldAdd(toggle);
    void changeCondition(toggle, enabled);
  } else if (delta) {
    const status = activeStatuses().find(({ id }) => id === 'exhaustion');
    if (status) void changeCondition(status.id, true, Number(delta));
  } else if (button.classList.contains('close')) {
    void OBR.popover.close(PANEL);
  }
}

function setFilter(category) {
  highlightedId = undefined;
  state.category = category;
  document.querySelector('#category').value = category;
}

function sameRawStatuses(a, b) {
  if (a === b) return true;
  const al = Array.isArray(a) ? a : [];
  const bl = Array.isArray(b) ? b : [];
  if (al.length !== bl.length) return false;
  for (let i = 0; i < al.length; i++) {
    if (al[i]?.id !== bl[i]?.id || al[i]?.level !== bl[i]?.level) return false;
  }
  return true;
}

function samePanelToken(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.id === b.id
    && a.type === b.type
    && a.layer === b.layer
    && a.visible === b.visible
    && a.name === b.name
    && a.createdUserId === b.createdUserId
    && a.metadata?.[EDIT] === b.metadata?.[EDIT]
    && sameRawStatuses(a.metadata?.[STATUS_KEY], b.metadata?.[STATUS_KEY]);
}

function sameGroupSnapshot(a, b) {
  if (!a || !b) return false;
  if (a.sceneReady !== b.sceneReady
    || a.visible.length !== b.visible.length
    || a.editableIds.length !== b.editableIds.length) return false;
  for (let i = 0; i < a.editableIds.length; i++) {
    if (a.editableIds[i] !== b.editableIds[i]) return false;
  }
  for (let i = 0; i < a.visible.length; i++) {
    if (a.visible[i].id !== b.visible[i].id
      || !sameRawStatuses(a.visible[i].statuses, b.visible[i].statuses)) return false;
  }
  return true;
}

let groupSnapshot;
let itemsRevision = 0;
let refreshVersion = 0;
let activeRefresh = Promise.resolve();
let syncedSceneVersion;
let lastRenderedSceneReady = false;
let lastRenderedConnecting = !demo;
let player = demo ? { id: 'me', role: 'PLAYER' } : undefined;

function setTokenIds(nextIds) {
  const unique = dedupeIds(nextIds);
  if (!unique.length) return false;
  const same = unique.length === tokenIds.length && unique.every((id, index) => id === tokenIds[index]);
  if (same) return false;
  tokenIds = unique;
  selectedIds.clear();
  for (const id of tokenIds) selectedIds.add(id);
  groupSnapshot = undefined;
  return true;
}

function applyToken() {
  if (state.connecting) return;
  if (isMultiple()) {
    const tokens = state.sceneReady ? tokenIds.map(id => edits.preview(id)) : [];
    const group = summarize(tokens, tokenIds.length, player);
    state.group = state.sceneReady ? group : undefined;
    state.token = group.visible[0];
    state.editable = group.editable.length > 0;
    batches.sync(state.group);
    const nextSnapshot = {
      sceneReady: state.sceneReady,
      visible: group.visible.map(t => ({ id: t.id, statuses: statusesOf(t) })),
      editableIds: group.editable.map(t => t.id),
    };
    if (!sameGroupSnapshot(groupSnapshot, nextSnapshot)) {
      groupSnapshot = nextSnapshot;
      render();
    }
    return;
  }
  const targetId = primaryTokenId();
  const latestToken = latest.get(targetId);
  const token = state.sceneReady && isToken(latestToken)
    && (latestToken.visible || player?.role === 'GM') ? edits.preview(targetId) : undefined;
  const previous = state.token;
  const editable = canEditToken(token, player);
  const sceneReadyChanged = lastRenderedSceneReady !== state.sceneReady;
  const connectingChanged = lastRenderedConnecting !== state.connecting;
  if (token?.id !== previous?.id) {
    state.condition = undefined;
    clearUndoBanner();
    announce('');
  }
  const shouldRender = connectingChanged || sceneReadyChanged || token?.id !== previous?.id
    || token?.name !== previous?.name || editable !== state.editable
    || !sameRawStatuses(statusesOf(token), statusesOf(previous));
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
  edits.reset();
  if (isMultiple()) batches.reset();
  latest.clear();
  if (active && selKey && !tokenIds.length) {
    try {
      const selected = await OBR.player.getSelection();
      if (version !== refreshVersion) return;
      if (selected?.length) setTokenIds(selected);
    } catch {
      // Ignore selection fallback failure; snapshot from background may still populate tokenIds.
    }
  }
  if (active && tokenIds.length) {
    const tokens = await OBR.scene.items.getItems(tokenIds);
    if (version !== refreshVersion) return;
    // Only skip if a real ready sync update arrived during getItems(); empty
    // teardown snapshots (!ready) never bump itemsRevision.
    if (revision === itemsRevision) {
      for (const token of tokens) {
        if (selectedIds.has(token.id)) latest.set(token.id, token);
      }
    }
  }
  applyToken();
}

function runRefreshScene(active) {
  const promise = refreshScene(active);
  activeRefresh = promise.catch(() => {});
  return promise;
}

function applySyncedTokens(tokens) {
  const next = new Map();
  for (const item of tokens) {
    if (item?.id && selectedIds.has(item.id)) next.set(item.id, item);
  }
  let changed = next.size !== latest.size;
  if (!changed) {
    for (const [id, item] of next) {
      if (!samePanelToken(latest.get(id), item)) {
        changed = true;
        break;
      }
    }
  }
  if (!changed) return false;
  latest.clear();
  for (const [id, item] of next) latest.set(id, item);
  return true;
}

async function connect() {
  iconSettingsPanel.connect();
  const clientId = crypto.randomUUID();
  const RESUBSCRIBE_DELAYS = [1000, 2500, 5000];
  let resolveInitial;
  let initialSettled = false;
  let fallbackTimer;
  let resubscribeTimer;
  let resubscribeAttempt = 0;
  let keepaliveTimer;

  const finishInitial = () => {
    if (initialSettled) return;
    initialSettled = true;
    clearTimeout(fallbackTimer);
    resolveInitial?.();
  };
  const initialSync = new Promise((resolve) => {
    resolveInitial = resolve;
  });

  const sendSubscribe = () => OBR.broadcast.sendMessage(UI_SYNC_CHANNEL, {
    kind: 'subscribe',
    clientId,
    tokenIds,
    selKey,
  }, { destination: 'LOCAL' }).catch(() => {});

  const scheduleResubscribe = () => {
    clearTimeout(resubscribeTimer);
    if (receivedSnapshot || unsubscribed || resubscribeAttempt >= RESUBSCRIBE_DELAYS.length) return;
    const delay = RESUBSCRIBE_DELAYS[resubscribeAttempt++];
    resubscribeTimer = setTimeout(() => {
      if (receivedSnapshot || unsubscribed) return;
      void sendSubscribe();
      scheduleResubscribe();
    }, delay);
  };

  let unsubscribed = false;
  const sendUnsubscribe = () => {
    if (unsubscribed) return;
    unsubscribed = true;
    clearTimeout(fallbackTimer);
    clearTimeout(resubscribeTimer);
    clearInterval(keepaliveTimer);
    void OBR.broadcast.sendMessage(UI_SYNC_CHANNEL, {
      kind: 'unsubscribe',
      clientId,
    }, { destination: 'LOCAL' }).catch(() => {});
  };
  window.addEventListener('pagehide', sendUnsubscribe);
  window.addEventListener('beforeunload', sendUnsubscribe);
  keepaliveTimer = setInterval(() => {
    if (!unsubscribed && receivedSnapshot) void sendSubscribe();
  }, 20 * 60 * 1000);

  const applySyncMessage = (data, isSnapshot) => {
    let tokenChanged = false;
    if (isSnapshot && Array.isArray(data.tokenIds) && data.tokenIds.length && (selKey || !tokenIds.length)) {
      if (setTokenIds(data.tokenIds)) tokenChanged = true;
    }

    if (typeof data.sceneVersion === 'number') {
      if (syncedSceneVersion !== undefined && data.sceneVersion !== syncedSceneVersion) {
        refreshVersion++;
        edits.reset();
        if (isMultiple()) batches.reset();
        latest.clear();
        tokenChanged = true;
      }
      syncedSceneVersion = data.sceneVersion;
    }

    if (typeof data.ready === 'boolean') {
      if (state.sceneReady !== data.ready) tokenChanged = true;
      state.sceneReady = data.ready;
      if (!data.ready) {
        edits.reset();
        if (isMultiple()) batches.reset();
        if (latest.size) {
          latest.clear();
          tokenChanged = true;
        }
      }
    }

    if (data.prefs && typeof data.prefs === 'object') {
      const hadPending = Boolean(pendingPrefsPatch || pendingEffectOverrides || pendingResetOverrides);
      prefsSynced = true;
      applyIncomingPreferences(data.prefs, { mergePending: isSnapshot && hadPending });
      if (isSnapshot && hadPending) {
        const patch = { ...pendingPrefsPatch };
        if (pendingResetOverrides || pendingEffectOverrides) {
          patch.effectOverrides = state.prefs.effectOverrides;
        }
        pendingPrefsPatch = undefined;
        pendingEffectOverrides = undefined;
        pendingResetOverrides = false;
        void OBR.broadcast.sendMessage(UI_SYNC_CHANNEL, { kind: 'prefs-patch', patch }, { destination: 'LOCAL' }).catch(() => {});
      } else if (!isSnapshot) {
        pendingPrefsPatch = undefined;
        pendingEffectOverrides = undefined;
        pendingResetOverrides = false;
      }
    }

    if (data.personalIcons && typeof data.personalIcons === 'object') {
      iconSettingsPanel.sync(data.personalIcons);
    }

    if (Array.isArray(data.tokens) && state.sceneReady) {
      itemsRevision++;
      if (applySyncedTokens(data.tokens)) tokenChanged = true;
    }

    if (tokenChanged) scheduleRedraw();
  };

  OBR.broadcast.onMessage(UI_SYNC_CHANNEL, (event) => {
    if (selfConnectionId && event.connectionId && event.connectionId !== selfConnectionId) return;
    const { data } = event;
    if (!data || typeof data !== 'object') return;
    if (data.kind === 'snapshot') {
      if (data.to !== clientId) return;
      receivedSnapshot = true;
      clearTimeout(resubscribeTimer);
      applySyncMessage(data, true);
      finishInitial();
      return;
    }
    if (data.kind === 'update') {
      // Ignore updates from other popovers until this client is registered via its own snapshot.
      if (!receivedSnapshot) return;
      applySyncMessage(data, false);
    }
  });

  OBR.player.onChange((currentPlayer) => {
    if (currentPlayer?.connectionId) selfConnectionId = currentPlayer.connectionId;
    player = currentPlayer;
    applyToken();
  });

  OBR.scene.onReadyChange((active) => {
    if (active) void sendSubscribe();
    void runRefreshScene(active).catch(connectionError);
  });

  fallbackTimer = setTimeout(() => {
    if (receivedSnapshot) return;
    fallbackTriggered = true;
    scheduleResubscribe();
    const version = refreshVersion;
    void OBR.scene.isReady()
      .then((ready) => (version === refreshVersion && !receivedSnapshot ? runRefreshScene(ready) : undefined))
      .catch(connectionError)
      .finally(finishInitial);
  }, 250);

  const connectionPromise = OBR.player.getConnectionId()
    .then((id) => { if (id) selfConnectionId = id; })
    .catch(() => {});

  void sendSubscribe();

  const [role] = await Promise.all([
    OBR.player.getRole(),
    connectionPromise,
    initialSync,
  ]);
  player ??= { id: OBR.player.id, role };

  let awaited;
  while (awaited !== activeRefresh) {
    awaited = activeRefresh;
    await awaited;
  }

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
