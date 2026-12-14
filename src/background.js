import { defaults, watchRoomIcons } from './room-icons.js';
import { panelSize } from './panel-layout.js';
import { registerEdits } from './edit-service.js';
import OBR from '@owlbear-rodeo/sdk';
import {
  DETAIL, EFFECT_KEY, MARKER_CONDITION_KEY, MARKER_KEY, ORBIT_KEY, PANEL, STATUS_KEY,
  PREFS_CHANNEL, PREFS_STORAGE_KEY, QUICK_BUTTON, effectId, extensionIconUrl, namespace,
} from './constants.js';
import { detailPlacement, isToken, statusesOf } from './model.js';
import { effectMarkers, markerChanges, markerItem, tokenMarkers } from './map-markers.js';
import { readPreferences, sanitizePreferences } from './preferences.js';
import { effectiveMode, statusEffects } from './status-effects.js';

import { fearMarkers, FEAR_TINT_IDS } from './fear-tint.js';
import { tintCache, tintMarker, TINT_ID } from './poison-tint.js';
import { rimCache, rimMarkers, rimPulse, pulseOpacity, RIM_IDS } from './paralyzed-rim.js';

import { deadPortraitMarker, readDeadPortrait } from './dead-portrait.js';

const portraits = tintCache(renderLocalSoon, readDeadPortrait, {timeoutMs:10000, delays:[500,2000,15000,60000]});
const tints = tintCache(renderLocalSoon);
const rims = rimCache(renderLocalSoon);
const rimClocks = new Map();
let rimTimer;

const QUICK_SIZE = 32;
const icon = extensionIconUrl();

let ready = false;
let selectedId;
let latestSelection;
let selectionRevision = 0;
let canWriteMarkers = false;
let playerRole;
let connectionId;
let party = [];
let sceneVersion = 0;
let sceneLoadRetry;
let sceneLoadFailures = 0;

let tokens = [];
let itemsRevision = 0;
let sceneDpi = 150;
let roomIcons = defaults;
let iconsReady = false;

// Shared Condition Badges (OBR.scene.items, GM writer only)
let requestedBadges = false;
let renderingBadges = false;
let badgeRetry;
let badgeFailures = 0;
let badgeMarkers = new Map();
let legacySharedEffects = new Set();

// Local Status Effects (OBR.scene.local, every client)
let prefs = readPreferences();
let effectRevision = 0;
let requestedLocal = false;
let renderingLocal = false;
let localRetry;
let localFailures = 0;
let localEffects = new Map();
let previousEffects;
let previousTokenIds;
const intros = new Map();

// Detail Popover & Quick Button
let clickVersion = 0;
let detailOperation = Promise.resolve();
let detailOpen = false;
let quickButton;
let positioningQuickButton = false;
let cachedBounds;
let boundsRevision = 0;
let idleChecks = 0;

const report = (error) => console.error('Condition Rings', error);

function markerKey(tokenId, conditionId) {
  return `${tokenId}/${conditionId}`;
}

function clearIntros() {
  for (const { timer } of intros.values()) clearTimeout(timer);
  intros.clear();
}

function isSharedBadgeItem(item) {
  return item?.type === 'IMAGE' && item.layer === 'ATTACHMENT'
    && item.metadata?.[MARKER_KEY] === true
    && typeof item.metadata?.[MARKER_CONDITION_KEY] === 'string';
}

function isEffectItem(item) {
  if (item?.type === 'PATH') {
    const id = item.metadata?.[MARKER_CONDITION_KEY];
    return item.metadata?.[EFFECT_KEY] === true && (id === TINT_ID || FEAR_TINT_IDS.has(id) || RIM_IDS.has(id));
  }
  return item?.type === 'IMAGE' && (item.layer === 'ATTACHMENT' || item.layer === 'PROP')
    && (item.metadata?.[EFFECT_KEY] === true || item.metadata?.[ORBIT_KEY] === true);
}

function desiredBadgeMarkers() {
  const desired = new Map();
  for (const token of tokens) {
    for (const marker of tokenMarkers(token, sceneDpi, undefined, roomIcons)) {
      desired.set(markerKey(token.id, marker.status.id), marker);
    }
  }
  return desired;
}

function desiredLocalEffects() {
  const desired = new Map();
  const sources = new Set();
  const rimSources = new Set();
  const portraitSources = new Set();
  const activeClocks = new Set();
  clearTimeout(rimTimer);
  const now = performance.now();
  if (prefs.effectMode === 'off') {
    tints.retain(sources);
    rims.retain(rimSources);
    portraits.retain(portraitSources);
    rimClocks.clear();
    return desired;
  }
  for (const token of tokens) {
    if (!token.visible && playerRole !== 'GM') continue;
    const effects = effectMarkers(
      token,
      sceneDpi,
      (id) => intros.has(markerKey(token.id, effectId(id))),
      prefs.effectMode, undefined, prefs.effectOverrides,
    );
    for (const marker of effects) desired.set(markerKey(token.id, marker.status.id), marker);
    // A supplied still is a complete overlay, without extra VFX layers.
    const poison = effects.some(m => !m.still && m.effect.id === 'poisoned');
    const fear = effects.some(m => !m.still && m.effect.id === 'frightened');
    const paralyzed = effects.find(m => !m.still && m.effect.id === 'paralyzed');
    const dead = effects.some(m => !m.still && m.effect.id === 'dead');
    if (!poison && !fear && !paralyzed && !dead) continue;
    const url = token.image?.url;
    const readable = url && !token.image.mime?.startsWith('video/');
    if (dead && readable) {
      portraitSources.add(url);
      const portrait = portraits.get(url);
      if (portrait) {
        const layer = deadPortraitMarker(token, sceneDpi, portrait);
        desired.set(markerKey(token.id, layer.status.id), layer);
      }
    }
    if (readable && (poison || fear)) sources.add(url);
    const commands = readable && (poison || fear) ? tints.get(url) : null;
    if (paralyzed) {
      if (readable) rimSources.add(url);
      let bright = false;
      if (!paralyzed.effect.staticOnly && token.visible) {
        activeClocks.add(token.id);
        const intro = paralyzed.effect.intro;
        if (rimClocks.get(token.id)?.intro !== intro) rimClocks.set(token.id, {intro,start:now});
        bright = rimPulse(now-rimClocks.get(token.id).start, intro).bright;
      }
      const outline = readable ? rims.get(url) : null;
      // Reserve the ellipse for video. A pending portrait keeps its lightning.
      const layers = readable && !outline ? [] : rimMarkers(token, sceneDpi, outline, bright);
      for (const layer of layers) {
        desired.set(markerKey(token.id, layer.status.id), layer);
      }
    }
    if (poison && commands) desired.set(markerKey(token.id, TINT_ID), tintMarker(token, sceneDpi, commands));
    if (fear) {
      for (const layer of fearMarkers(token, sceneDpi, commands)) {
        desired.set(markerKey(token.id, layer.status.id), layer);
      }
    }
  }
  tints.retain(sources);
  rims.retain(rimSources);
  portraits.retain(portraitSources);
  for (const id of rimClocks.keys()) if (!activeClocks.has(id)) rimClocks.delete(id);
  return desired;
}

// Update only the inner highlights on each beat. Serialize writes with
// the normal renderer so removing an effect cannot race an in-flight pulse.
async function refreshRimPulse(version) {
  if (!ready || version !== sceneVersion || renderingLocal || localRetry !== undefined) return;
  renderingLocal = true;
  try {
    const now = performance.now();
    let delay = Infinity;
    const changes = new Map();
    const items = [];
    for (const item of localEffects.values()) {
      const clock = rimClocks.get(item.attachedTo);
      const id = item.metadata[MARKER_CONDITION_KEY];
      if (!clock || !RIM_IDS.has(id)) continue;
      const pulse = rimPulse(now - clock.start, clock.intro);
      delay = Math.min(delay, pulse.delay);
      const opacity = pulseOpacity(id,pulse.bright);
      if (item.style.strokeOpacity !== opacity) {
        items.push(item);
        changes.set(item.id, opacity);
      }
    }
    if (items.length) {
      await OBR.scene.local.updateItems(items, drafts => {
        for (const draft of drafts) draft.style.strokeOpacity = changes.get(draft.id);
      });
      if (version !== sceneVersion) return;
      for (const item of items) {
        const style = {...item.style,strokeOpacity:changes.get(item.id)};
        localEffects.set(item.id, {...item,style});
      }
    }
    if (Number.isFinite(delay)) {
      rimTimer = setTimeout(refreshRimPulse, Math.max(8,Math.ceil(delay+now-performance.now())), version);
    }
  } catch (error) {
    retryLocalEffects(version,error);
  } finally {
    renderingLocal = false;
    if (requestedLocal && ready) renderLocalSoon();
  }
}

function renderBadgesSoon() {
  requestedBadges = true;
  if (!iconsReady || renderingBadges || badgeRetry !== undefined || !ready || !canWriteMarkers) return;
  void renderBadges();
}

function retryBadges(version, error) {
  report(error);
  if (version !== sceneVersion || !ready || !canWriteMarkers || badgeFailures >= 3) return;
  const delay = 250 * 2 ** badgeFailures++;
  const retry = setTimeout(async () => {
    const revision = itemsRevision;
    try {
      const items = await OBR.scene.items.getItems();
      if (badgeRetry !== retry || version !== sceneVersion || !ready || !canWriteMarkers) return;
      badgeRetry = undefined;
      if (revision === itemsRevision) receiveItems(items);
      else renderBadgesSoon();
    } catch (err) {
      if (badgeRetry !== retry || version !== sceneVersion || !ready || !canWriteMarkers) return;
      badgeRetry = undefined;
      retryBadges(version, err);
    }
  }, delay);
  badgeRetry = retry;
}

async function renderBadges() {
  renderingBadges = true;
  let version = sceneVersion;
  try {
    while (requestedBadges && ready && canWriteMarkers) {
      requestedBadges = false;
      version = sceneVersion;
      const revision = itemsRevision;
      const desired = desiredBadgeMarkers();
      const removed = [...legacySharedEffects];
      const updates = new Map();
      const changedItems = [];

      for (const item of [...badgeMarkers.values()].sort((a, b) => a.id.localeCompare(b.id))) {
        const key = markerKey(item.attachedTo, item.metadata[MARKER_CONDITION_KEY]);
        const next = desired.get(key);
        if (!next) {
          removed.push(item.id);
          continue;
        }
        desired.delete(key);
        const changes = markerChanges(item, next);
        if (Object.keys(changes).length) {
          changedItems.push(item);
          updates.set(item.id, changes);
        }
      }

      const added = await Promise.all([...desired.values()].map(markerItem));
      if (version !== sceneVersion || !ready || !canWriteMarkers) continue;
      if (revision !== itemsRevision) {
        requestedBadges = true;
        continue;
      }

      const writes = [];
      if (removed.length) writes.push(OBR.scene.items.deleteItems(removed));
      if (added.length) writes.push(OBR.scene.items.addItems(added));
      if (changedItems.length) {
        writes.push(OBR.scene.items.updateItems(changedItems, (drafts) => {
          for (const draft of drafts) Object.assign(draft, updates.get(draft.id));
        }));
      }
      if (writes.length) {
        const results = await Promise.allSettled(writes);
        const failure = results.find((result) => result.status === 'rejected');
        if (failure) throw failure.reason;
      }
      if (version !== sceneVersion || !ready || !canWriteMarkers) continue;
      if (revision !== itemsRevision) {
        requestedBadges = true;
        continue;
      }
      for (const id of removed) {
        badgeMarkers.delete(id);
        legacySharedEffects.delete(id);
      }
      for (const [id, changes] of updates) {
        if (badgeMarkers.has(id)) badgeMarkers.set(id, { ...badgeMarkers.get(id), ...changes });
      }
      for (const item of added) badgeMarkers.set(item.id, item);
      badgeFailures = 0;
    }
  } catch (error) {
    retryBadges(version, error);
  } finally {
    renderingBadges = false;
    if (requestedBadges && ready && canWriteMarkers) renderBadgesSoon();
  }
}

function renderLocalSoon() {
  requestedLocal = true;
  if (renderingLocal || localRetry !== undefined || !ready) return;
  void renderLocalEffects();
}

function retryLocalEffects(version, error) {
  report(error);
  if (version !== sceneVersion || !ready || localFailures >= 3) return;
  const delay = 250 * 2 ** localFailures++;
  const retry = setTimeout(async () => {
    try {
      const local = await OBR.scene.local.getItems();
      if (localRetry !== retry || version !== sceneVersion || !ready) return;
      localRetry = undefined;
      localEffects = new Map(local
        .filter((item) => isEffectItem(item) && typeof item.metadata?.[MARKER_CONDITION_KEY] === 'string')
        .map((item) => [item.id, item]));
      renderLocalSoon();
    } catch (err) {
      if (localRetry !== retry || version !== sceneVersion || !ready) return;
      localRetry = undefined;
      retryLocalEffects(version, err);
    }
  }, delay);
  localRetry = retry;
}

async function renderLocalEffects() {
  renderingLocal = true;
  let version = sceneVersion;
  try {
    while (requestedLocal && ready) {
      requestedLocal = false;
      version = sceneVersion;
      const revision = itemsRevision;
      const modeRevision = effectRevision;
      const desired = desiredLocalEffects();
      const startingIntros = [...desired]
        // An underlay follows the main marker's clock, never a second timer.
        .filter(([key, { effect, underlay }]) => effect?.intro && !underlay && !intros.get(key)?.timer)
        .map(([key, { effect }]) => ({ key, entry: intros.get(key), duration: statusEffects.get(effect.id).duration }));

      const removed = [];
      const updates = new Map();
      const changedItems = [];

      for (const item of [...localEffects.values()].sort((a, b) => a.id.localeCompare(b.id))) {
        const key = markerKey(item.attachedTo, item.metadata[MARKER_CONDITION_KEY]);
        const next = desired.get(key);
        if (!next) {
          removed.push(item.id);
          continue;
        }
        desired.delete(key);
        const changes = markerChanges(item, next);
        if (Object.keys(changes).length) {
          changedItems.push(item);
          updates.set(item.id, changes);
        }
      }

      const added = await Promise.all([...desired.values()].map(markerItem));
      if (version !== sceneVersion || !ready) continue;
      if (revision !== itemsRevision || modeRevision !== effectRevision) {
        requestedLocal = true;
        continue;
      }

      const writes = [];
      if (removed.length) writes.push(OBR.scene.local.deleteItems(removed));
      if (added.length) writes.push(OBR.scene.local.addItems(added));
      if (changedItems.length) {
        writes.push(OBR.scene.local.updateItems(changedItems, (drafts) => {
          for (const draft of drafts) Object.assign(draft, updates.get(draft.id));
        }));
      }
      if (writes.length) {
        const results = await Promise.allSettled(writes);
        const failure = results.find((result) => result.status === 'rejected');
        if (failure) throw failure.reason;
      }
      if (version !== sceneVersion || !ready) continue;

      for (const id of removed) localEffects.delete(id);
      for (const [id, changes] of updates) {
        if (localEffects.has(id)) localEffects.set(id, { ...localEffects.get(id), ...changes });
      }
      for (const item of added) localEffects.set(item.id, item);

      for (const { key, entry, duration } of startingIntros) {
        if (intros.get(key) !== entry) continue;
        entry.timer = setTimeout(() => {
          intros.delete(key);
          renderLocalSoon();
        }, duration);
      }
      localFailures = 0;
      if (rimClocks.size) rimTimer = setTimeout(refreshRimPulse, 8, version);

      if (revision !== itemsRevision || modeRevision !== effectRevision) {
        requestedLocal = true;
      }
    }
  } catch (error) {
    retryLocalEffects(version, error);
  } finally {
    renderingLocal = false;
    if (requestedLocal && ready) renderLocalSoon();
  }
}

// The SDK can send fresh objects for an unchanged snapshot.
function sameGeometry(a, b) {
  return a === b || Boolean(a && b && a.id === b.id
    && a.position?.x === b.position?.x && a.position?.y === b.position?.y
    && a.rotation === b.rotation && a.scale?.x === b.scale?.x && a.scale?.y === b.scale?.y
    && a.image?.width === b.image?.width && a.image?.height === b.image?.height
    && a.grid?.dpi === b.grid?.dpi && a.grid?.offset?.x === b.grid?.offset?.x
    && a.grid?.offset?.y === b.grid?.offset?.y);
}

function sameMarkerInputs(a, b) {
  return a === b || (sameGeometry(a, b) && a.image?.url === b.image?.url && a.image?.mime === b.image?.mime
    && a.visible === b.visible && a.zIndex === b.zIndex
    && JSON.stringify(a.metadata?.[STATUS_KEY]) === JSON.stringify(b.metadata?.[STATUS_KEY]));
}

function receiveItems(items) {
  const previous = selectedToken();
  const nextTokens = [];
  const badges = new Map();
  const legacy = new Set();
  for (const item of items) {
    if (isToken(item)) nextTokens.push(item);
    else if (isSharedBadgeItem(item)) badges.set(item.id, item);
    else if (isEffectItem(item)) legacy.add(item.id);
  }
  const tokensChanged = tokens.length !== nextTokens.length || nextTokens.some((t, i) => !sameMarkerInputs(t, tokens[i]));
  const badgesChanged = badges.size !== badgeMarkers.size || legacy.size !== legacySharedEffects.size
    || [...badges].some(([id, item]) => badgeMarkers.get(id) !== item
      && JSON.stringify(badgeMarkers.get(id)) !== JSON.stringify(item))
    || [...legacy].some(id => !legacySharedEffects.has(id));
  if (ready && !tokensChanged && !badgesChanged) {
    tokens = nextTokens;
    return;
  }
  itemsRevision++;
  tokens = nextTokens;
  badgeMarkers = badges;
  legacySharedEffects = legacy;
  if (!tokensChanged) {
    renderBadgesSoon();
    return;
  }
  const selected = selectedToken();
  if (!sameGeometry(selected, previous)) {
    boundsRevision++;
    idleChecks = 0;
    void positionQuickButton();
  }

  const visibleTokens = tokens.filter((token) => token.visible || playerRole === 'GM');
  const currentTokenIds = new Set(visibleTokens.map((token) => token.id));
  const activeIntroEffects = [];
  const effectKeys = new Set();

  for (const token of visibleTokens) {
    for (const { id } of statusesOf(token)) {
      if (!statusEffects.get(id)?.intro) continue;
      const key = markerKey(token.id, effectId(id));
      effectKeys.add(key);
      if (effectiveMode(id, prefs.effectMode, prefs.effectOverrides) === 'animated') {
        activeIntroEffects.push({ tokenId: token.id, key, id });
      }
    }
  }

  for (const [key, { timer }] of intros) {
    if (!effectKeys.has(key)) {
      clearTimeout(timer);
      intros.delete(key);
    }
  }

  // Only trigger an intro animation when a status is newly added to an already-present token.
  if (ready && prefs.effectMode === 'animated' && previousEffects && previousTokenIds) {
    for (const { tokenId, key, id } of activeIntroEffects) {
      if (previousTokenIds.has(tokenId) && !previousEffects.has(key)) {
        intros.set(key, { id });
      }
    }
  }
  previousEffects = effectKeys;
  previousTokenIds = currentTokenIds;

  renderBadgesSoon();
  renderLocalSoon();
}

function applyPreferences(next) {
  const clean = sanitizePreferences(next);
  const changed = clean.effectMode !== prefs.effectMode
    || JSON.stringify(clean.effectOverrides) !== JSON.stringify(prefs.effectOverrides);
  prefs = clean;
  if (!changed) return;
  effectRevision++;
  for (const [key, entry] of intros) {
    if (effectiveMode(entry.id, prefs.effectMode, prefs.effectOverrides) === 'animated') continue;
    clearTimeout(entry.timer);
    intros.delete(key);
  }
  renderLocalSoon();
}

async function loadScene(active) {
  const version = ++sceneVersion;
  clearTimeout(sceneLoadRetry);
  sceneLoadRetry = undefined;
  clearTimeout(badgeRetry);
  badgeRetry = undefined;
  badgeFailures = 0;
  clearTimeout(localRetry);
  localRetry = undefined;
  localFailures = 0;

  previousEffects = undefined;
  previousTokenIds = undefined;
  clearIntros();

  const revision = itemsRevision;
  const selectionAtStart = selectionRevision;
  ready = false;
  selectedId = undefined;
  cachedBounds = undefined;
  boundsRevision++;
  void showDetails();
  void positionQuickButton();
  badgeMarkers = new Map();
  legacySharedEffects = new Set();
  localEffects = new Map();

  tints.retain(new Set());
  rims.retain(new Set());
  portraits.retain(new Set());
  clearTimeout(rimTimer);
  rimClocks.clear();
  tokens = [];
  if (!active) {
    sceneLoadFailures = 0;
    return;
  }

  try {
    const [dpi, items, local, selection] = await Promise.all([
      OBR.scene.grid.getDpi(),
      OBR.scene.items.getItems(),
      OBR.scene.local.getItems(),
      OBR.player.getSelection(),
    ]);
    if (version !== sceneVersion) return;

    const obsoleteLocal = local.filter((item) => item.metadata?.[MARKER_KEY] || item.id === `${namespace}/hover`);
    if (obsoleteLocal.length) await OBR.scene.local.deleteItems(obsoleteLocal.map((item) => item.id));
    if (version !== sceneVersion) return;

    const obsoleteIds = new Set(obsoleteLocal.map((item) => item.id));
    localEffects = new Map(local
      .filter((item) => !obsoleteIds.has(item.id) && isEffectItem(item)
        && typeof item.metadata?.[MARKER_CONDITION_KEY] === 'string')
      .map((item) => [item.id, item]));

    sceneDpi = dpi;
    sceneLoadFailures = 0;
    ready = true;
    if (itemsRevision === revision) receiveItems(items);
    else {
      renderBadgesSoon();
      renderLocalSoon();
    }
    showSelection(selectionRevision === selectionAtStart ? selection : latestSelection);
  } catch (error) {
    report(error);
    if (version !== sceneVersion || sceneLoadFailures >= 3) return;
    const delay = 500 * 2 ** sceneLoadFailures++;
    sceneLoadRetry = setTimeout(() => {
      if (version !== sceneVersion) return;
      void loadScene(true);
    }, delay);
  }
}

function selectedToken() {
  if (!ready || !selectedId) return undefined;
  return tokens.find((token) => token.id === selectedId && (token.visible || playerRole === 'GM'));
}

async function quickButtonPosition(token) {
  let bounds;
  const revision = boundsRevision;
  if (cachedBounds?.tokenId === token.id && cachedBounds.revision === revision) {
    bounds = cachedBounds;
  } else {
    const { min, max } = await OBR.scene.items.getItemBounds([token.id]);
    if (revision !== boundsRevision || token.id !== selectedId) return;
    cachedBounds = { tokenId: token.id, revision, min, max };
    bounds = cachedBounds;
  }

  const [width, height, start, end] = await Promise.all([
    OBR.viewport.getWidth(), OBR.viewport.getHeight(),
    OBR.viewport.transformPoint(bounds.min), OBR.viewport.transformPoint(bounds.max),
  ]);
  if (![width, height, start?.x, start?.y, end?.x, end?.y].every(Number.isFinite)) return;

  const margin = 8;
  const right = width - QUICK_SIZE - margin;
  const bottom = height - QUICK_SIZE - margin;
  if (right < margin || bottom < margin || end.x < 0 || start.x > width || end.y < 0 || start.y > height) return;

  // Mirror the rotate handle across the token and stay above the action bar.
  const preferredLeft = (start.x + end.x - QUICK_SIZE) / 2;
  const preferredTop = end.y - QUICK_SIZE / 2;
  return {
    left: Math.round(Math.max(margin, Math.min(right, preferredLeft))),
    top: Math.round(Math.max(margin, Math.min(bottom, preferredTop))),
  };
}

async function positionQuickButton() {
  if (positioningQuickButton) return;
  const token = selectedToken();
  if (!token && !quickButton) return;
  const version = sceneVersion;
  const revision = boundsRevision;
  positioningQuickButton = true;
  try {
    const anchorPosition = token && await quickButtonPosition(token);
    if (revision !== boundsRevision || version !== sceneVersion || token?.id !== selectedToken()?.id) return;
    if (!anchorPosition) {
      if (quickButton) await OBR.popover.close(QUICK_BUTTON);
      quickButton = undefined;
      return;
    }
    if (quickButton?.tokenId === token.id && quickButton.left === anchorPosition.left && quickButton.top === anchorPosition.top) {
      idleChecks++;
      return;
    }
    idleChecks = 0;

    const params = new URLSearchParams({ token: token.id });
    await OBR.popover.open({
      id: QUICK_BUTTON,
      url: `/quick-button.html?${params}`,
      width: QUICK_SIZE,
      height: QUICK_SIZE,
      anchorPosition,
      anchorReference: 'POSITION',
      transformOrigin: { horizontal: 'LEFT', vertical: 'TOP' },
      hidePaper: true,
      disableClickAway: true,
      marginThreshold: 8,
    });
    quickButton = { tokenId: token.id, ...anchorPosition };
  } catch (error) {
    report(error);
  } finally {
    positioningQuickButton = false;
    if (revision !== boundsRevision || version !== sceneVersion || token?.id !== selectedToken()?.id) void positionQuickButton();
  }
}

async function openPanel(tokenIds, anchor) {
  const version = sceneVersion;
  const [width, height] = await Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight()]);
  if (!ready || version !== sceneVersion || width <= 16 || height <= 16) return;
  const params = new URLSearchParams();
  for (const id of [tokenIds].flat()) params.append('token', id);
  return OBR.popover.open({
    id: PANEL, url: `/index.html?${params}`, ...panelSize(prefs.view, width, height),
    marginThreshold: 8, ...anchor,
  });
}

function markerDetails(id) {
  const item = badgeMarkers.get(id);
  if (!item || (!item.visible && playerRole !== 'GM') || !item.grid?.dpi) return undefined;
  const token = tokens.find((entry) => entry.id === item.attachedTo);
  const status = statusesOf(token).find(({ id: statusId }) => statusId === item.metadata[MARKER_CONDITION_KEY]);
  if (!token || (!token.visible && playerRole !== 'GM') || !status) return undefined;
  return { id, status, token: token.id, position: item.position, size: sceneDpi * item.image.width / item.grid.dpi };
}

function showDetails(marker) {
  const request = ++clickVersion;
  detailOperation = detailOperation.then(async () => {
    if (request !== clickVersion) return;
    if (!marker) {
      if (!detailOpen) return;
      detailOpen = false;
      await OBR.popover.close(DETAIL);
      return;
    }
    const [width, height, point, scale] = await Promise.all([
      OBR.viewport.getWidth(), OBR.viewport.getHeight(),
      OBR.viewport.transformPoint(marker.position), OBR.viewport.getScale(),
    ]);
    if (request !== clickVersion || !ready || width <= 16 || height <= 16) return;
    const params = new URLSearchParams({ token: marker.token, condition: marker.status.id });
    const { height: maxHeight, ...placement } = detailPlacement(point, marker.size * scale / 2, width, height);
    params.set('maxHeight', String(maxHeight));
    detailOpen = true;
    await OBR.popover.open({
      id: DETAIL,
      url: `/detail.html?${params}`,
      ...placement,
      height: Math.min(260, maxHeight),
      anchorReference: 'POSITION',
      marginThreshold: 8,
      disableClickAway: false,
    });
    // Double-click selects a locked scene item in Owlbear Rodeo. Release
    // just that badge so a later double-click can select it again.
    if (request === clickVersion && selectedId === marker.id) {
      await OBR.player.deselect([marker.id]);
    }
  }).catch(report);
  return detailOperation;
}

function showSelection(selection) {
  if (!ready) return;
  if (selection?.length > 1) {
    selectedId = undefined;
    void positionQuickButton();
    void showDetails();
    return;
  }
  const id = selection?.length === 1 ? selection[0] : undefined;
  if (id === selectedId) return;
  idleChecks = 0;
  selectedId = id;
  void positionQuickButton();
  // Releasing the badge should leave its details open.
  if (id) void showDetails(markerDetails(id));
}

function updateMarkerWriter() {
  // Only one connected GM writes shared condition badges, even with multiple GM windows open.
  const writer = playerRole === 'GM' && connectionId && !party.some((player) =>
    player.role === 'GM' && player.connectionId < connectionId);
  if (Boolean(writer) === canWriteMarkers) return;
  canWriteMarkers = Boolean(writer);
  if (canWriteMarkers) renderBadgesSoon();
  else {
    clearTimeout(badgeRetry);
    badgeRetry = undefined;
    badgeFailures = 0;
  }
}

async function register() {
  void watchRoomIcons(OBR.room, layout => {
    roomIcons = layout;
    iconsReady = true;
    renderBadgesSoon();
  }).catch(error => {
    report(error);
    // A missing room snapshot must not disable status badges.
    iconsReady = true;
    renderBadgesSoon();
  });
  const refreshPreviews = registerEdits((tokenId, conditionId) => {
    const gms = party.filter(p => p.role === 'GM').map(p => p.connectionId);
    if (playerRole === 'GM' && connectionId) gms.push(connectionId);
    const token = tokenId && tokens.find(t => t.id === tokenId && (t.visible || playerRole === 'GM'));
    const hasBadge = token && [...badgeMarkers.values()].some(item =>
      item.attachedTo === tokenId && item.metadata[MARKER_CONDITION_KEY] === conditionId);
    return { ready, version: sceneVersion, self: connectionId, party, leader: gms.sort()[0],
      token, dpi: sceneDpi, hasBadge, roomIcons, iconsReady };
  });
  let receivedRole = false;
  let receivedParty = false;
  let receivedReady = false;

  void OBR.contextMenu.create({
    id: `${namespace}/menu`,
    icons: ['CHARACTER', 'MOUNT'].map((layer) => ({
      icon,
      label: 'Condition Rings',
      filter: { min: 1, every: [{ key: 'type', value: 'IMAGE' }], some: [{ key: 'layer', value: layer }] },
    })),
    onClick: (context, elementId) => {
      const ids = context.items.filter(isToken).map(item => item.id);
      if (!ids.length) return;
      void openPanel(ids, { anchorElementId: elementId }).catch(report);
    },
  }).catch(report);

  OBR.broadcast.onMessage(QUICK_BUTTON, (event) => {
    if (connectionId && event.connectionId && event.connectionId !== connectionId) return;
    const { data } = event;
    if (!quickButton || data !== quickButton.tokenId || data !== selectedToken()?.id) return;
    void openPanel(data, {
      anchorReference: 'POSITION',
      anchorPosition: { left: quickButton.left, top: quickButton.top },
      transformOrigin: { horizontal: 'RIGHT', vertical: 'BOTTOM' },
      marginThreshold: 8,
    }).catch(report);
  });

  OBR.broadcast.onMessage(PREFS_CHANNEL, (event) => {
    if (connectionId && event.connectionId && event.connectionId !== connectionId) return;
    applyPreferences(event.data);
  });

  window.addEventListener('storage', (event) => {
    if (event.key === PREFS_STORAGE_KEY || event.key === null) {
      applyPreferences(readPreferences());
    }
  });

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  reducedMotion?.addEventListener?.('change', () => {
    applyPreferences(readPreferences());
  });

  // The SDK only exposes viewport reads, so check while a token is selected and the tab is visible.
  function pollViewport() {
    if (!document.hidden && (selectedId || quickButton)) void positionQuickButton();
    setTimeout(pollViewport, idleChecks >= 5 ? 650 : 250);
  }
  pollViewport();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void positionQuickButton();
  });

  OBR.scene.items.onChange((items) => {
    badgeFailures = 0;
    receiveItems(items);
    refreshPreviews();
  });
  OBR.player.onChange((player) => {
    receivedRole = true;
    const roleChanged = playerRole !== player.role;
    playerRole = player.role;
    latestSelection = player.selection;
    selectionRevision++;
    updateMarkerWriter();
    if (roleChanged) renderLocalSoon();
    showSelection(player.selection);
  });
  OBR.party.onChange((players) => {
    receivedParty = true;
    party = players;
    updateMarkerWriter();
  });
  OBR.scene.onReadyChange((active) => {
    receivedReady = true;
    void loadScene(active);
    refreshPreviews();
  });
  OBR.scene.grid.onChange((grid) => {
    if (grid.dpi && grid.dpi !== sceneDpi) {
      sceneDpi = grid.dpi;
      boundsRevision++;
      idleChecks = 0;
      void positionQuickButton();
      renderBadgesSoon();
      renderLocalSoon();
    }
  });

  const [role, connection, players] = await Promise.all([
    OBR.player.getRole(), OBR.player.getConnectionId(), OBR.party.getPlayers(),
  ]);
  const roleChanged = !receivedRole && playerRole !== role;
  if (!receivedRole) playerRole = role;
  connectionId = connection;
  if (!receivedParty) party = players;
  updateMarkerWriter();
  if (roleChanged) renderLocalSoon();
  if (!receivedReady) await loadScene(await OBR.scene.isReady());
}

OBR.onReady(() => void register().catch(report));
