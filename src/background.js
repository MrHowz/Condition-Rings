import { defaults, watchRoomIcons } from './room-icons.js';
import { panelSize } from './panel-layout.js';
import { registerEdits } from './edit-service.js';
import OBR from '@owlbear-rodeo/sdk';
import {
  DETAIL, EFFECT_KEY, MARKER_CONDITION_KEY, MARKER_KEY, ORBIT_KEY, PANEL, STATUS_KEY,
  PREFS_CHANNEL, PREFS_STORAGE_KEY, QUICK_BUTTON, effectId, extensionIconUrl, namespace,
} from './constants.js';
import { effectPreview } from './effect-preview.js';
import { canEditToken, detailPlacement, isToken, statusesOf } from './model.js';
import { effectMarkers, markerChanges, markerItem, tokenMarkers } from './map-markers.js';
import { readPreferences, sanitizePreferences } from './preferences.js';
import { effectiveMode, statusEffects } from './status-effects.js';

import { fearMarkers, FEAR_TINT_IDS } from './fear-tint.js';
import { tintCache, tintMarker, TINT_ID } from './poison-tint.js';
import { rimCache, rimMarkers, rimPulse, pulseOpacity, RIM_IDS, PULSE_IDS } from './paralyzed-rim.js';

import { deadPortraitMarker, readDeadPortrait } from './dead-portrait.js';

const triggerMediaLocal = (kind) => (url) => {
  for (const [id, media] of tokenMedia) {
    if (media[kind] === url) dirtyLocalTokens.add(id);
  }
  if (dirtyLocalTokens.size) renderLocalSoon();
};

const portraits = tintCache(triggerMediaLocal('portrait'), readDeadPortrait, {
  timeoutMs: 10000, delays: [500, 2000, 15000, 60000], maxCompleted: 48, concurrency: 2,
});
const tints = tintCache(triggerMediaLocal('tint'), undefined, {
  maxCompleted: 48, concurrency: 2, delays: [1500, 10000, 60000],
});
const rims = rimCache(triggerMediaLocal('rim'), undefined, { maxCompleted: 48, concurrency: 2 });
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
let roomPermissions = [];
let permissionsReady = false;
let connectionId;
let party = [];
let sceneVersion = 0;
let sceneLoadRetry;
let sceneLoadFailures = 0;

let tokensById = new Map();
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
let badgesByToken = new Map();
let dirtyBadgeTokens = new Set();
let allBadgesDirty = true;
let legacySharedEffects = new Set();

// Local Status Effects (OBR.scene.local, every client)
let prefs = readPreferences();
let effectRevision = 0;
let requestedLocal = false;
let renderingLocal = false;
let localRetry;
let localFailures = 0;
let localEffects = new Map();
let localEffectsByToken = new Map();
let rimItemIds = new Set();
let tokenMedia = new Map();
let dirtyLocalTokens = new Set();
let allLocalDirty = true;
const previousEffects = new Map();
const previews = effectPreview(refreshEffects);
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

function indexBadge(item) {
  badgeMarkers.set(item.id, item);
  if (!item.attachedTo) return;
  let bucket = badgesByToken.get(item.attachedTo);
  if (!bucket) {
    bucket = new Map();
    badgesByToken.set(item.attachedTo, bucket);
  }
  bucket.set(item.id, item);
}

function unindexBadge(id) {
  const item = badgeMarkers.get(id);
  if (!item) return;
  badgeMarkers.delete(id);
  if (!item.attachedTo) return;
  const bucket = badgesByToken.get(item.attachedTo);
  if (!bucket) return;
  bucket.delete(id);
  if (!bucket.size) badgesByToken.delete(item.attachedTo);
}

function indexLocalEffect(item) {
  localEffects.set(item.id, item);
  if (item.type === 'PATH' && PULSE_IDS.has(item.metadata?.[MARKER_CONDITION_KEY])) {
    rimItemIds.add(item.id);
  }
  if (!item.attachedTo) return;
  let bucket = localEffectsByToken.get(item.attachedTo);
  if (!bucket) {
    bucket = new Map();
    localEffectsByToken.set(item.attachedTo, bucket);
  }
  bucket.set(item.id, item);
}

function unindexLocalEffect(id) {
  const item = localEffects.get(id);
  if (!item) return;
  localEffects.delete(id);
  rimItemIds.delete(id);
  if (!item.attachedTo) return;
  const bucket = localEffectsByToken.get(item.attachedTo);
  if (!bucket) return;
  bucket.delete(id);
  if (!bucket.size) localEffectsByToken.delete(item.attachedTo);
}

function rebuildLocalIndex(items) {
  localEffects = new Map();
  localEffectsByToken = new Map();
  rimItemIds = new Set();
  for (const item of items) indexLocalEffect(item);
}

function desiredBadgeMarkersFor(tokenIds) {
  const desired = new Map();
  const list = tokenIds ? [...tokenIds].map((id) => tokensById.get(id)).filter(Boolean) : tokensById.values();
  for (const token of list) {
    for (const marker of tokenMarkers(token, sceneDpi, undefined, roomIcons)) {
      desired.set(markerKey(token.id, marker.status.id), marker);
    }
  }
  return desired;
}

function retainActiveMedia() {
  const tintUrls = new Set();
  const rimUrls = new Set();
  const portraitUrls = new Set();
  for (const media of tokenMedia.values()) {
    if (media.tint) tintUrls.add(media.tint);
    if (media.rim) rimUrls.add(media.rim);
    if (media.portrait) portraitUrls.add(media.portrait);
  }
  tints.retain(tintUrls);
  rims.retain(rimUrls);
  portraits.retain(portraitUrls);
}

function collectLocalForToken(token, desired, now) {
  token = previews.token(token);
  if (!token || (!token.visible && playerRole !== 'GM') || prefs.effectMode === 'off') {
    tokenMedia.delete(token?.id);
    if (token?.id) rimClocks.delete(token.id);
    return;
  }

  const effects = effectMarkers(
    token,
    sceneDpi,
    (id) => intros.has(markerKey(token.id, effectId(id))),
    prefs.effectMode,
    undefined,
    prefs.effectOverrides,
  );
  for (const marker of effects) desired.set(markerKey(token.id, marker.status.id), marker);

  // A supplied still is a complete overlay, without extra VFX layers.
  const poison = effects.some((m) => !m.still && m.effect.id === 'poisoned');
  const fear = effects.some((m) => !m.still && m.effect.id === 'frightened');
  const paralyzed = effects.find((m) => !m.still && m.effect.id === 'paralyzed');
  const dead = effects.some((m) => !m.still && m.effect.id === 'dead');

  if (!poison && !fear && !paralyzed && !dead) {
    tokenMedia.delete(token.id);
    rimClocks.delete(token.id);
    return;
  }

  const url = token.image?.url;
  const readable = Boolean(url && !token.image.mime?.startsWith('video/'));
  const media = {
    tint: readable && (poison || fear) ? url : null,
    rim: readable && paralyzed ? url : null,
    portrait: readable && dead ? url : null,
  };
  if (media.tint || media.rim || media.portrait) tokenMedia.set(token.id, media);
  else tokenMedia.delete(token.id);

  if (dead && readable) {
    const portrait = portraits.get(url);
    if (portrait) {
      const layer = deadPortraitMarker(token, sceneDpi, portrait);
      desired.set(markerKey(token.id, layer.status.id), layer);
    }
  }

  const commands = readable && (poison || fear) ? tints.get(url) : null;
  if (paralyzed) {
    let bright = false;
    if (!paralyzed.effect.staticOnly && token.visible) {
      const intro = paralyzed.effect.intro;
      if (rimClocks.get(token.id)?.intro !== intro) rimClocks.set(token.id, { intro, start: now });
      bright = rimPulse(now - rimClocks.get(token.id).start, intro).bright;
    } else {
      rimClocks.delete(token.id);
    }
    const outline = readable ? rims.get(url) : null;
    // Reserve the ellipse for video. A pending portrait keeps its lightning.
    const layers = readable && !outline ? [] : rimMarkers(token, sceneDpi, outline, bright);
    for (const layer of layers) desired.set(markerKey(token.id, layer.status.id), layer);
  } else {
    rimClocks.delete(token.id);
  }

  if (poison && commands) desired.set(markerKey(token.id, TINT_ID), tintMarker(token, sceneDpi, commands));
  if (fear) {
    for (const layer of fearMarkers(token, sceneDpi, commands)) {
      desired.set(markerKey(token.id, layer.status.id), layer);
    }
  }
}

function desiredLocalEffectsFor(tokenIds) {
  const desired = new Map();
  clearTimeout(rimTimer);
  const now = performance.now();

  if (prefs.effectMode === 'off') {
    tokenMedia.clear();
    rimClocks.clear();
    retainActiveMedia();
    return desired;
  }

  if (!tokenIds) {
    tokenMedia.clear();
    const seen = new Set();
    for (const token of tokensById.values()) {
      seen.add(token.id);
      collectLocalForToken(token, desired, now);
    }
    for (const id of rimClocks.keys()) if (!seen.has(id)) rimClocks.delete(id);
  } else {
    for (const id of tokenIds) {
      const token = tokensById.get(id);
      if (!token) {
        tokenMedia.delete(id);
        rimClocks.delete(id);
        continue;
      }
      collectLocalForToken(token, desired, now);
    }
  }

  retainActiveMedia();
  return desired;
}

// Update only the inner highlights on each beat. Serialize writes with
// the normal renderer so removing an effect cannot race an in-flight pulse.
async function refreshRimPulse(version) {
  if (!ready || version !== sceneVersion || renderingLocal || localRetry !== undefined || document.hidden) return;
  if (!rimClocks.size || !rimItemIds.size) return;
  renderingLocal = true;
  try {
    const now = performance.now();
    let delay = Infinity;
    const changes = new Map();
    const items = [];
    const pulses = new Map();
    for (const itemId of rimItemIds) {
      const item = localEffects.get(itemId);
      if (!item) continue;
      const clock = rimClocks.get(item.attachedTo);
      const id = item.metadata[MARKER_CONDITION_KEY];
      if (!clock) continue;
      let pulse = pulses.get(clock);
      if (!pulse) {
        pulse = rimPulse(now - clock.start, clock.intro);
        pulses.set(clock, pulse);
        delay = Math.min(delay, pulse.delay);
      }
      const opacity = pulseOpacity(id, pulse.bright);
      if (item.style.strokeOpacity !== opacity) {
        items.push(item);
        changes.set(item.id, opacity);
      }
    }
    if (items.length) {
      await OBR.scene.local.updateItems(items, (drafts) => {
        for (const draft of drafts) draft.style.strokeOpacity = changes.get(draft.id);
      });
      if (version !== sceneVersion) return;
      for (const item of items) {
        const style = { ...item.style, strokeOpacity: changes.get(item.id) };
        indexLocalEffect({ ...item, style });
      }
    }
    if (Number.isFinite(delay) && !document.hidden) {
      rimTimer = setTimeout(refreshRimPulse, Math.max(8, Math.ceil(delay + now - performance.now())), version);
    }
  } catch (error) {
    retryLocalEffects(version, error);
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
  allBadgesDirty = true;
  if (version !== sceneVersion || !ready || !canWriteMarkers || badgeFailures >= 3) return;
  const delay = 250 * 2 ** badgeFailures++;
  const retry = setTimeout(async () => {
    const revision = itemsRevision;
    try {
      const items = await OBR.scene.items.getItems();
      if (badgeRetry !== retry || version !== sceneVersion || !ready || !canWriteMarkers) return;
      badgeRetry = undefined;
      if (revision === itemsRevision) receiveItems(items);
      // An unchanged snapshot returns early in receiveItems, but the failed
      // write still needs a new reconciliation.
      if (allBadgesDirty) renderBadgesSoon();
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
      const fullScan = allBadgesDirty;
      const scope = fullScan ? null : new Set(dirtyBadgeTokens);
      allBadgesDirty = false;
      dirtyBadgeTokens.clear();

      const desired = desiredBadgeMarkersFor(scope);
      const removed = [...legacySharedEffects];
      const updates = new Map();
      const changedItems = [];

      const existingItems = fullScan
        ? [...badgeMarkers.values()]
        : [...scope].flatMap((id) => [...(badgesByToken.get(id)?.values() ?? [])]);
      existingItems.sort((a, b) => a.id.localeCompare(b.id));

      for (const item of existingItems) {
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
        if (fullScan) allBadgesDirty = true;
        else for (const id of scope) dirtyBadgeTokens.add(id);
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
        if (fullScan) allBadgesDirty = true;
        else for (const id of scope) dirtyBadgeTokens.add(id);
        requestedBadges = true;
        continue;
      }
      for (const id of removed) {
        unindexBadge(id);
        legacySharedEffects.delete(id);
      }
      for (const [id, changes] of updates) {
        const prev = badgeMarkers.get(id);
        if (prev) {
          unindexBadge(id);
          indexBadge({ ...prev, ...changes });
        }
      }
      for (const item of added) indexBadge(item);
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
  allLocalDirty = true;
  if (version !== sceneVersion || !ready || localFailures >= 3) return;
  const delay = 250 * 2 ** localFailures++;
  const retry = setTimeout(async () => {
    try {
      const local = await OBR.scene.local.getItems();
      if (localRetry !== retry || version !== sceneVersion || !ready) return;
      localRetry = undefined;
      rebuildLocalIndex(local.filter((item) => isEffectItem(item) && typeof item.metadata?.[MARKER_CONDITION_KEY] === 'string'));
      allLocalDirty = true;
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
      const modeRevision = effectRevision;
      const fullScan = allLocalDirty;
      const scope = fullScan ? null : new Set(dirtyLocalTokens);
      allLocalDirty = false;
      dirtyLocalTokens.clear();

      const desired = desiredLocalEffectsFor(scope);
      const startingIntros = [...desired]
        // An underlay follows the main marker's clock, never a second timer.
        .filter(([key, { effect, underlay }]) => effect?.intro && !underlay && !intros.get(key)?.timer)
        .map(([key, { effect }]) => ({ key, entry: intros.get(key), duration: statusEffects.get(effect.id).duration }));

      const removed = [];
      const updates = new Map();
      const changedItems = [];

      const existingItems = fullScan
        ? [...localEffects.values()]
        : [...scope].flatMap((id) => [...(localEffectsByToken.get(id)?.values() ?? [])]);
      existingItems.sort((a, b) => a.id.localeCompare(b.id));

      for (const item of existingItems) {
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
      // Only a change to this scope invalidates pending local marker builds.
      // Shared badge echoes and movement elsewhere must not starve the effect.
      if (modeRevision !== effectRevision || allLocalDirty ||
          (dirtyLocalTokens.size && (fullScan || [...scope].some(id => dirtyLocalTokens.has(id))))) {
        if (fullScan) allLocalDirty = true;
        else for (const id of scope) dirtyLocalTokens.add(id);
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

      for (const id of removed) unindexLocalEffect(id);
      for (const [id, changes] of updates) {
        const prev = localEffects.get(id);
        if (prev) {
          unindexLocalEffect(id);
          indexLocalEffect({ ...prev, ...changes });
        }
      }
      for (const item of added) indexLocalEffect(item);

      for (const { key, entry, duration } of startingIntros) {
        if (intros.get(key) !== entry) continue;
        const tokenId = key.slice(0, key.indexOf('/'));
        entry.timer = setTimeout(() => {
          intros.delete(key);
          dirtyLocalTokens.add(tokenId);
          renderLocalSoon();
        }, duration);
      }
      localFailures = 0;
      if (rimClocks.size && rimItemIds.size && !document.hidden) {
        rimTimer = setTimeout(refreshRimPulse, 8, version);
      }

      // Updates during the write already queued their own dirty tokens.
    }
  } catch (error) {
    retryLocalEffects(version, error);
  } finally {
    renderingLocal = false;
    if (requestedLocal && ready) renderLocalSoon();
  }
}

// The SDK can send fresh cloned objects for an unchanged snapshot.
function sameGeometry(a, b) {
  return a === b || Boolean(a && b && a.id === b.id
    && a.position?.x === b.position?.x && a.position?.y === b.position?.y
    && a.rotation === b.rotation && a.scale?.x === b.scale?.x && a.scale?.y === b.scale?.y
    && a.image?.width === b.image?.width && a.image?.height === b.image?.height
    && a.grid?.dpi === b.grid?.dpi && a.grid?.offset?.x === b.grid?.offset?.x
    && a.grid?.offset?.y === b.grid?.offset?.y);
}

function sameRawStatuses(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b)) return !a?.length && !b?.length;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i]?.id !== b[i]?.id || a[i]?.level !== b[i]?.level) return false;
  }
  return true;
}

function sameMarkerInputs(a, b) {
  return a === b || (sameGeometry(a, b)
    && a.image?.url === b.image?.url && a.image?.mime === b.image?.mime
    && a.visible === b.visible && a.zIndex === b.zIndex
    && sameRawStatuses(a.metadata?.[STATUS_KEY], b.metadata?.[STATUS_KEY]));
}

function sameBehavior(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function sameBadgeSnapshot(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.id === b.id && a.attachedTo === b.attachedTo && a.layer === b.layer
    && a.name === b.name && a.description === b.description
    && a.visible === b.visible && a.locked === b.locked && a.zIndex === b.zIndex
    && a.rotation === b.rotation
    && Boolean(a.disableHit) === Boolean(b.disableHit)
    && Boolean(a.disableAutoZIndex) === Boolean(b.disableAutoZIndex)
    && a.position?.x === b.position?.x && a.position?.y === b.position?.y
    && a.scale?.x === b.scale?.x && a.scale?.y === b.scale?.y
    && a.image?.url === b.image?.url && a.image?.mime === b.image?.mime
    && a.image?.width === b.image?.width && a.image?.height === b.image?.height
    && a.grid?.dpi === b.grid?.dpi && a.grid?.offset?.x === b.grid?.offset?.x
    && a.grid?.offset?.y === b.grid?.offset?.y
    && a.metadata?.[MARKER_CONDITION_KEY] === b.metadata?.[MARKER_CONDITION_KEY]
    && sameBehavior(a.disableAttachmentBehavior, b.disableAttachmentBehavior);
}

function receiveItems(items) {
  const previous = selectedToken();
  const nextTokensById = new Map();
  const nextBadges = new Map();
  const nextBadgesByToken = new Map();
  const nextLegacy = new Set();

  for (const item of items) {
    if (isToken(item)) {
      nextTokensById.set(item.id, item);
    } else if (isSharedBadgeItem(item)) {
      nextBadges.set(item.id, item);
      if (item.attachedTo) {
        let bucket = nextBadgesByToken.get(item.attachedTo);
        if (!bucket) {
          bucket = new Map();
          nextBadgesByToken.set(item.attachedTo, bucket);
        }
        bucket.set(item.id, item);
      }
    } else if (isEffectItem(item)) {
      nextLegacy.add(item.id);
    }
  }

  const changedTokens = new Set();
  previews.reconcile(nextTokensById, changedTokens);
  let badgesChanged = nextLegacy.size !== legacySharedEffects.size;
  if (!badgesChanged) {
    for (const id of nextLegacy) {
      if (!legacySharedEffects.has(id)) {
        badgesChanged = true;
        break;
      }
    }
  }

  // Detect added or modified tokens without index-order false positives.
  for (const [id, token] of nextTokensById) {
    const prev = tokensById.get(id);
    if (!prev || !sameMarkerInputs(prev, token)) {
      changedTokens.add(id);
      dirtyBadgeTokens.add(id);
    }
  }
  for (const id of tokensById.keys()) {
    if (!nextTokensById.has(id)) {
      changedTokens.add(id);
      dirtyBadgeTokens.add(id);
    }
  }

  // Detect added, removed, or modified shared badges without JSON.stringify.
  for (const [id, badge] of nextBadges) {
    const prev = badgeMarkers.get(id);
    if (!prev || !sameBadgeSnapshot(prev, badge)) {
      badgesChanged = true;
      if (badge.attachedTo) dirtyBadgeTokens.add(badge.attachedTo);
      else allBadgesDirty = true;
      if (prev?.attachedTo && prev.attachedTo !== badge.attachedTo) {
        dirtyBadgeTokens.add(prev.attachedTo);
      }
    }
  }
  for (const [id, prev] of badgeMarkers) {
    if (!nextBadges.has(id)) {
      badgesChanged = true;
      if (prev.attachedTo) dirtyBadgeTokens.add(prev.attachedTo);
      else allBadgesDirty = true;
    }
  }

  const tokensChanged = changedTokens.size > 0;
  if (ready && !tokensChanged && !badgesChanged) {
    tokensById = nextTokensById;
    return;
  }

  itemsRevision++;
  tokensById = nextTokensById;
  badgeMarkers = nextBadges;
  badgesByToken = nextBadgesByToken;
  legacySharedEffects = nextLegacy;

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

  renderBadgesSoon();
  refreshEffects(changedTokens);
}

// Compare only affected tokens. A preview and its scene echo share one intro.
function refreshEffects(ids) {
  for (const tokenId of ids) {
    dirtyLocalTokens.add(tokenId);
    const raw = tokensById.get(tokenId);
    const token = raw && (raw.visible || playerRole === 'GM') ? previews.token(raw) : undefined;
    const before = previousEffects.get(tokenId);
    const current = new Set();
    for (const { id } of statusesOf(token)) {
      if (!statusEffects.get(id)?.intro) continue;
      current.add(id);
      if (ready && before && !before.has(id)
        && effectiveMode(id, prefs.effectMode, prefs.effectOverrides) === 'animated') {
        intros.set(markerKey(tokenId, effectId(id)), { id });
      }
    }
    for (const id of before ?? []) {
      if (current.has(id)) continue;
      const key = markerKey(tokenId, effectId(id));
      clearTimeout(intros.get(key)?.timer);
      intros.delete(key);
    }
    if (token) previousEffects.set(tokenId, current);
    else previousEffects.delete(tokenId);
  }
  renderLocalSoon();
}

function sameOverrides(a, b) {
  if (a === b) return true;
  const keysA = Object.keys(a ?? {});
  const keysB = Object.keys(b ?? {});
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) if (a[key] !== b[key]) return false;
  return true;
}

function applyPreferences(next) {
  const clean = sanitizePreferences(next);
  const changed = clean.effectMode !== prefs.effectMode
    || !sameOverrides(clean.effectOverrides, prefs.effectOverrides);
  prefs = clean;
  if (!changed) return;
  effectRevision++;
  for (const [key, entry] of intros) {
    if (effectiveMode(entry.id, prefs.effectMode, prefs.effectOverrides) === 'animated') continue;
    clearTimeout(entry.timer);
    intros.delete(key);
  }
  allLocalDirty = true;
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

  previousEffects.clear();
  previews.reset();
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
  badgesByToken = new Map();
  dirtyBadgeTokens.clear();
  allBadgesDirty = true;
  legacySharedEffects = new Set();
  rebuildLocalIndex([]);
  tokenMedia.clear();
  dirtyLocalTokens.clear();
  allLocalDirty = true;

  // Retain completed LRU entries across scene switches while cancelling pending retries.
  tints.retain(new Set());
  rims.retain(new Set());
  portraits.retain(new Set());
  clearTimeout(rimTimer);
  rimClocks.clear();
  tokensById = new Map();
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
    rebuildLocalIndex(local.filter((item) => !obsoleteIds.has(item.id) && isEffectItem(item)
      && typeof item.metadata?.[MARKER_CONDITION_KEY] === 'string'));

    sceneDpi = dpi;
    sceneLoadFailures = 0;
    ready = true;
    allBadgesDirty = true;
    allLocalDirty = true;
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
  const token = tokensById.get(selectedId);
  return token && (token.visible || playerRole === 'GM') ? token : undefined;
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
  const token = tokensById.get(item.attachedTo);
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
  if (canWriteMarkers) {
    allBadgesDirty = true;
    renderBadgesSoon();
  } else {
    clearTimeout(badgeRetry);
    badgeRetry = undefined;
    badgeFailures = 0;
  }
}

async function register() {
  void watchRoomIcons(OBR.room, (layout) => {
    roomIcons = layout;
    iconsReady = true;
    allBadgesDirty = true;
    renderBadgesSoon();
  }).catch((error) => {
    report(error);
    // A missing room snapshot must not disable status badges.
    iconsReady = true;
    allBadgesDirty = true;
    renderBadgesSoon();
  });

  const refreshPreviews = registerEdits((tokenId, conditionId) => {
    const gms = party.filter((p) => p.role === 'GM').map((p) => p.connectionId);
    if (playerRole === 'GM' && connectionId) gms.push(connectionId);
    const rawToken = tokenId ? tokensById.get(tokenId) : undefined;
    const token = rawToken && (rawToken.visible || playerRole === 'GM') ? rawToken : undefined;
    const bucket = token && badgesByToken.get(tokenId);
    let hasBadge = false;
    if (bucket) {
      for (const item of bucket.values()) {
        if (item.metadata[MARKER_CONDITION_KEY] === conditionId) {
          hasBadge = true;
          break;
        }
      }
    }
    return {
      ready, version: sceneVersion, self: connectionId, party, leader: gms.sort()[0],
      token, dpi: sceneDpi, hasBadge, roomIcons, iconsReady,
      role: playerRole, permissions: roomPermissions, permissionsReady,
    };
  }, (ops, results) => {
    if (!ready || !permissionsReady || prefs.effectMode === 'off') return;
    const player = { id: OBR.player.id, role: playerRole };
    const eligible = ops.filter(op =>
      (op.kind === 'clear' || (op.kind === 'set' && typeof op.enabled === 'boolean' && statusEffects.has(op.id)))
      && canEditToken(tokensById.get(op.tokenId), player, roomPermissions));
    previews.begin(eligible, results);
  });

  let receivedRole = false;
  let receivedPermissions = false;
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
      const ids = context.items.filter(isToken).map((item) => item.id);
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
    const interval = idleChecks >= 15 ? 1200 : idleChecks >= 5 ? 650 : 250;
    setTimeout(pollViewport, interval);
  }
  pollViewport();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearTimeout(rimTimer);
      return;
    }
    idleChecks = 0;
    void positionQuickButton();
    if (ready && rimClocks.size && rimItemIds.size) {
      clearTimeout(rimTimer);
      rimTimer = setTimeout(refreshRimPulse, 8, sceneVersion);
    }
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
    if (roleChanged) {
      allLocalDirty = true;
      renderLocalSoon();
    }
    showSelection(player.selection);
  });
  OBR.room.onPermissionsChange((permissions) => {
    receivedPermissions = true;
    roomPermissions = permissions;
    permissionsReady = true;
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
      allBadgesDirty = true;
      allLocalDirty = true;
      renderBadgesSoon();
      renderLocalSoon();
    }
  });

  const [role, initialPermissions, connection, players] = await Promise.all([
    OBR.player.getRole(),
    OBR.room.getPermissions(),
    OBR.player.getConnectionId(),
    OBR.party.getPlayers(),
  ]);
  const roleChanged = !receivedRole && playerRole !== role;
  if (!receivedRole) playerRole = role;
  if (!receivedPermissions) {
    roomPermissions = initialPermissions;
    permissionsReady = true;
  }
  connectionId = connection;
  if (!receivedParty) party = players;
  updateMarkerWriter();
  if (roleChanged) {
    allLocalDirty = true;
    renderLocalSoon();
  }
  if (!receivedReady) await loadScene(await OBR.scene.isReady());
}

OBR.onReady(() => void register().catch(report));
