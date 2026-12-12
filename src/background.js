import OBR from '@owlbear-rodeo/sdk';
import {
  DETAIL, EFFECT_KEY, MARKER_CONDITION_KEY, MARKER_KEY, ORBIT_KEY, PANEL,
  PREFS_CHANNEL, PREFS_STORAGE_KEY, QUICK_BUTTON, effectId, extensionIconUrl, namespace,
} from './constants.js';
import { detailPlacement, isToken, statusesOf } from './model.js';
import { effectMarkers, markerChanges, markerItem, tokenMarkers } from './map-markers.js';
import { readPreferences, sanitizePreferences } from './preferences.js';
import { statusEffects } from './status-effects.js';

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

// Shared Condition Badges (OBR.scene.items, GM writer only)
let requestedBadges = false;
let renderingBadges = false;
let badgeRetry;
let badgeFailures = 0;
let badgeMarkers = new Map();
let legacySharedEffects = new Set();

// Local Status Effects (OBR.scene.local, every client)
let prefs = readPreferences();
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
  return item?.type === 'IMAGE' && item.layer === 'ATTACHMENT'
    && (item.metadata?.[EFFECT_KEY] === true || item.metadata?.[ORBIT_KEY] === true);
}

function desiredBadgeMarkers() {
  const desired = new Map();
  for (const token of tokens) {
    for (const marker of tokenMarkers(token, sceneDpi)) {
      desired.set(markerKey(token.id, marker.status.id), marker);
    }
  }
  return desired;
}

function desiredLocalEffects() {
  const desired = new Map();
  if (prefs.effectMode === 'off') return desired;
  for (const token of tokens) {
    if (!token.visible && playerRole !== 'GM') continue;
    for (const marker of effectMarkers(
      token,
      sceneDpi,
      (id) => intros.has(markerKey(token.id, effectId(id))),
      prefs.effectMode,
    )) {
      desired.set(markerKey(token.id, marker.status.id), marker);
    }
  }
  return desired;
}

function renderBadgesSoon() {
  requestedBadges = true;
  if (renderingBadges || badgeRetry !== undefined || !ready || !canWriteMarkers) return;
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
      const mode = prefs.effectMode;
      const desired = desiredLocalEffects();
      const startingIntros = [...desired]
        .filter(([key, { effect }]) => effect?.intro && !intros.get(key)?.timer)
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
      if (revision !== itemsRevision || mode !== prefs.effectMode) {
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

      if (revision !== itemsRevision || mode !== prefs.effectMode) {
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

function receiveItems(items) {
  itemsRevision++;
  tokens = items.filter(isToken);

  const visibleTokens = tokens.filter((token) => token.visible || playerRole === 'GM');
  const currentTokenIds = new Set(visibleTokens.map((token) => token.id));
  const activeIntroEffects = [];
  const effectKeys = new Set();

  for (const token of visibleTokens) {
    for (const { id } of statusesOf(token)) {
      if (!statusEffects.get(id)?.intro) continue;
      const key = markerKey(token.id, effectId(id));
      effectKeys.add(key);
      activeIntroEffects.push({ tokenId: token.id, key });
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
    for (const { tokenId, key } of activeIntroEffects) {
      if (previousTokenIds.has(tokenId) && !previousEffects.has(key)) {
        intros.set(key, {});
      }
    }
  }
  previousEffects = effectKeys;
  previousTokenIds = currentTokenIds;

  badgeMarkers = new Map();
  legacySharedEffects = new Set();
  for (const item of items) {
    if (isSharedBadgeItem(item)) badgeMarkers.set(item.id, item);
    else if (isEffectItem(item)) legacySharedEffects.add(item.id);
  }

  renderBadgesSoon();
  renderLocalSoon();
}

function applyPreferences(next) {
  const clean = sanitizePreferences(next);
  if (clean.effectMode === prefs.effectMode) return;
  prefs = clean;
  if (prefs.effectMode !== 'animated') clearIntros();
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
  void showDetails();
  void positionQuickButton();
  badgeMarkers = new Map();
  legacySharedEffects = new Set();
  localEffects = new Map();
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
  if (cachedBounds?.tokenId === token.id && cachedBounds.revision === itemsRevision) {
    bounds = cachedBounds;
  } else {
    const { min, max } = await OBR.scene.items.getItemBounds([token.id]);
    cachedBounds = { tokenId: token.id, revision: itemsRevision, min, max };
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
  positioningQuickButton = true;
  try {
    const anchorPosition = token && await quickButtonPosition(token);
    if (version !== sceneVersion || token?.id !== selectedToken()?.id) return;
    if (!anchorPosition) {
      if (quickButton) await OBR.popover.close(QUICK_BUTTON);
      quickButton = undefined;
      return;
    }
    if (quickButton?.tokenId === token.id && quickButton.left === anchorPosition.left && quickButton.top === anchorPosition.top) return;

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
    if (version !== sceneVersion || token?.id !== selectedToken()?.id) void positionQuickButton();
  }
}

async function openPanel(tokenId, anchor) {
  const version = sceneVersion;
  const [width, height] = await Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight()]);
  if (!ready || version !== sceneVersion || width <= 16 || height <= 16) return;
  const params = new URLSearchParams({ token: tokenId });
  return OBR.popover.open({
    id: PANEL, url: `/index.html?${params}`, width: Math.min(412, width - 16),
    height: Math.min(620, height - 16), marginThreshold: 8, ...anchor,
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
  let receivedRole = false;
  let receivedParty = false;
  let receivedReady = false;

  void OBR.contextMenu.create({
    id: `${namespace}/menu`,
    icons: ['CHARACTER', 'MOUNT'].map((layer) => ({
      icon,
      label: 'Condition Rings',
      filter: { min: 1, max: 1, every: [{ key: 'layer', value: layer }, { key: 'type', value: 'IMAGE' }] },
    })),
    onClick: (context, elementId) => {
      const item = context.items.find(isToken);
      if (!item) return;
      void openPanel(item.id, { anchorElementId: elementId }).catch(report);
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
  setInterval(() => {
    if (!document.hidden) void positionQuickButton();
  }, 250);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void positionQuickButton();
  });

  OBR.scene.items.onChange((items) => {
    badgeFailures = 0;
    receiveItems(items);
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
  });
  OBR.scene.grid.onChange((grid) => {
    if (grid.dpi && grid.dpi !== sceneDpi) {
      sceneDpi = grid.dpi;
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
