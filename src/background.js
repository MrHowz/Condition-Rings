import { ICON_CHANNEL, defaults, iconKey, iconSettings, readIcons, sameLayout } from './room-icons.js';
import { panelSize } from './panel-layout.js';
import { registerEdits } from './edit-service.js';
import { EDIT } from './edits.js';
import OBR from '@owlbear-rodeo/sdk';
import {
  DETAIL, EFFECT_KEY, MARKER_CONDITION_KEY, MARKER_KEY, ORBIT_KEY, PANEL, STATUS_KEY,
  PREFS_CHANNEL, PREFS_STORAGE_KEY, QUICK_BUTTON, effectId, extensionIconUrl, namespace,
} from './constants.js';
import { effectPreview } from './effect-preview.js';
import { canEditToken, detailPlacement, isToken, statusesOf } from './model.js';
import { effectMarkers, markerChanges, markerImage, markerItem, tokenMarkers } from './map-markers.js';
import { createIntroMedia } from './intro-media.js';
import { readPreferences, sanitizePreferences } from './preferences.js';
import { effectiveMode, effectArt, statusEffects } from './status-effects.js';

import { fearMarkers, FEAR_TINT_IDS } from './fear-tint.js';
import { tintCache, tintMarker, TINT_ID } from './poison-tint.js';
import { rimCache, rimMarkers, rimPulse, pulseOpacity, RIM_IDS, PULSE_IDS } from './paralyzed-rim.js';

import { DEAD_PORTRAIT_ID, deadPortraitMarker } from './dead-portrait.js';

const UI_SYNC_CHANNEL = `${namespace}/ui-sync`;
const UI_CLIENT_TTL_MS = 30 * 60 * 1000;
const MAX_PENDING_SELECTIONS = 16;
const MAX_ACTIVE_VIDEOS = 10;
const LOCAL_WRITE_CHUNK = 40;
const LOCAL_COALESCE_MS = 32;
const MEDIA_DEBOUNCE_MS = 35;
const RIM_PULSE_MIN_DELAY_MS = 60;
const SHARED_STORM_WINDOW_MS = 15000;
const SHARED_STORM_COOLDOWN_MS = 60000;
const SCENE_LONG_RETRY_MS = 15000;
const LOCAL_FAILURE_COOLDOWN_MS = 30000;
const REGISTER_RETRY_DELAYS = [500, 1500, 4000];

let mediaLocalTimer;
const triggerMediaLocal = (kind) => (url) => {
  let matched = false;
  for (const [id, media] of tokenMedia) {
    if (media[kind] === url) {
      dirtyLocalTokens.add(id);
      matched = true;
    }
  }
  if (!matched) return;
  clearTimeout(mediaLocalTimer);
  mediaLocalTimer = setTimeout(() => {
    mediaLocalTimer = undefined;
    if (dirtyLocalTokens.size && ready) renderLocalSoon();
  }, MEDIA_DEBOUNCE_MS);
};

const tints = tintCache(triggerMediaLocal('tint'), undefined, {
  maxCompleted: 48, concurrency: 2, delays: [1500, 10000, 60000],
});
const rims = rimCache(triggerMediaLocal('rim'), undefined, { maxCompleted: 48, concurrency: 2 });
const rimClocks = new Map();
let rimTimer;

const QUICK_SIZE = 32;
const icon = extensionIconUrl();

let ready = false;
let sceneActive = false;
let loadingScene = false;
let loadingItems;
let initializedIdentity = false;
let selectedId;
let selectedIds = new Set();
let latestSelection;
let selectionRevision = 0;
let canCleanShared = false;
let playerRole;
let connectionId;
let sceneVersion = 0;
let sceneLoadRetry;
let sceneLoadFailures = 0;

let tokensById = new Map();
let recovery;
let itemsRevision = 0;
let sceneDpi = 150;
let gridRevision = 0;
let personalIcons = defaults;
let iconRevision = 0;

// UI sync & multi-select handoff (panel / detail / settings popovers)
const pendingSelections = new Map();
const uiClients = new Map();

// Legacy shared item cleanup (OBR.scene.items, GM only)
let cleaningShared = false;
let requestedCleanShared = false;
let sharedCleanRetry;
let sharedCleanJitterTimer;
let sharedCleanCooldownTimer;
let sharedCleanPausedUntil = 0;
let sharedCleanFailures = 0;
const recentlyDeletedShared = new Map();
let legacySharedItems = new Set();
let sharedBadges = new Map();
let sharedEffects = new Map();
let sharedBadgeKeys = new Set();
let sharedEffectKeys = new Set();

// Personal Local Badges & Status Effects (OBR.scene.local, every client)
let prefs = readPreferences();
let effectRevision = 0;
let requestedLocal = false;
let renderingLocal = false;
let localCoalesceTimer;
let localRetry;
let localFailures = 0;
let localFailureCooldownTimer;
let needsLocalResync = false;
let localBadges = new Map();
let localBadgesByToken = new Map();
let localEffects = new Map();
let localEffectsByToken = new Map();
let rimItemIds = new Set();
let tokenMedia = new Map();
let dirtyLocalTokens = new Set();
let allLocalDirty = true;
let activeDegradedVideoTokens = new Set();
const previousEffects = new Map();
const previews = effectPreview((ids) => refreshEffects(ids, true));
const intros = new Map();
const introMedia = createIntroMedia();

// Detail Popover & Quick Button
let clickVersion = 0;
let detailOperation = Promise.resolve();
let detailOpen = false;
let quickButton;
let pendingQuickButton;
let positioningQuickButton = false;
let viewportPollTimer;
let cachedBounds;
let boundsRevision = 0;
let idleChecks = 0;

const report = (error) => console.error('Condition Rings', error);

function markerKey(tokenId, conditionId) {
  return `${tokenId}\0${conditionId}`;
}

function tokenIdFromKey(key) {
  const sep = key.indexOf('\0');
  return sep >= 0 ? key.slice(0, sep) : key;
}

function chunkArray(list, size = LOCAL_WRITE_CHUNK) {
  const chunks = [];
  for (let i = 0; i < list.length; i += size) chunks.push(list.slice(i, i + size));
  return chunks;
}

function isReadableImageUrl(image) {
  const url = image?.url;
  if (!url || image.mime?.startsWith('video/')) return false;
  const pathname = url.split(/[?#]/, 1)[0].toLowerCase();
  if (/\.(webm|mp4|m4v|mov|ogv)$/.test(pathname)) return false;
  return true;
}

function isWebmUrl(url) {
  return typeof url === 'string' && url.split('?', 1)[0].endsWith('.webm');
}

function cancelIntro(key) {
  const entry = intros.get(key);
  if (!entry) return;
  clearTimeout(entry.timer);
  entry.request?.release();
  intros.delete(key);
}

function clearIntros() {
  introMedia.warm(null);
  for (const key of intros.keys()) cancelIntro(key);
}

// Keep asynchronous media work outside the render/write lanes. Never wait on a
// download to show a badge, acknowledge an edit or remove another effect.
function prepareIntro(marker, degraded) {
  const { token, effect } = marker;
  const key = markerKey(token, effectId(effect.id));
  if (degraded || sharedEffectKeys.has(key)) {
    cancelIntro(key);
    return true;
  }
  if (!effect.intro) return true;
  const entry = intros.get(key);
  if (!entry) return false;
  if (!entry.request) {
    const art = effectArt(effect.id, effect.quality);
    const request = introMedia.acquire(art);
    entry.request = request;
    entry.sources = request.sources;
    if (!entry.sources) {
      request.done.then(sources => {
        if (intros.get(key) !== entry) return;
        entry.sources = sources;
        dirtyLocalTokens.add(token);
        renderLocalSoon();
      });
    }
  }
  if (entry.sources === undefined) return false;
  effect.introSources = entry.sources;
  return true;
}

function isBadgeItem(item) {
  return item?.type === 'IMAGE' && item.layer === 'ATTACHMENT'
    && item.metadata?.[MARKER_KEY] === true
    && typeof item.metadata?.[MARKER_CONDITION_KEY] === 'string';
}

function isEffectItem(item) {
  if (item?.type === 'PATH') {
    const id = item.metadata?.[MARKER_CONDITION_KEY];
    return item.metadata?.[EFFECT_KEY] === true
      && (id === TINT_ID || id === DEAD_PORTRAIT_ID || FEAR_TINT_IDS.has(id) || RIM_IDS.has(id));
  }
  return item?.type === 'IMAGE' && (item.layer === 'ATTACHMENT' || item.layer === 'PROP')
    && (item.metadata?.[EFFECT_KEY] === true || item.metadata?.[ORBIT_KEY] === true);
}

function sharedBadgeKey(tokenId, conditionId, url) {
  if (conditionId === 'exhaustion') {
    const match = typeof url === 'string' && url.match(/\/exhaustion-([1-6])\.png(?:[?#]|$)/);
    if (match) return markerKey(tokenId, `exhaustion:${match[1]}`);
    return null;
  }
  return markerKey(tokenId, conditionId);
}

function sharedEffectConditionId(item) {
  if (typeof item.metadata?.[MARKER_CONDITION_KEY] === 'string') {
    return item.metadata[MARKER_CONDITION_KEY];
  }
  if (item.metadata?.[ORBIT_KEY] === true) return effectId('hexblades-curse');
  return null;
}

function computeSharedOverlayKeys(badgesMap, effectsMap) {
  const nextBadgeKeys = new Set();
  for (const item of badgesMap.values()) {
    if (!item.attachedTo || (!item.visible && playerRole !== 'GM')) continue;
    const key = sharedBadgeKey(item.attachedTo, item.metadata[MARKER_CONDITION_KEY], item.image?.url);
    if (key) nextBadgeKeys.add(key);
  }
  const nextEffectKeys = new Set();
  for (const item of effectsMap.values()) {
    if (!item.attachedTo || (!item.visible && playerRole !== 'GM')) continue;
    const condId = sharedEffectConditionId(item);
    if (condId) nextEffectKeys.add(markerKey(item.attachedTo, condId));
  }
  return { nextBadgeKeys, nextEffectKeys };
}

function rebuildSharedOverlayKeys() {
  const { nextBadgeKeys, nextEffectKeys } = computeSharedOverlayKeys(sharedBadges, sharedEffects);
  sharedBadgeKeys = nextBadgeKeys;
  sharedEffectKeys = nextEffectKeys;
}

function pruneUiClients(now = Date.now()) {
  for (const [clientId, client] of uiClients) {
    if (client.expiresAt <= now) uiClients.delete(clientId);
  }
}

function watchedTokenIds() {
  pruneUiClients();
  const ids = new Set();
  for (const client of uiClients.values()) {
    for (const id of client.tokenIds) ids.add(id);
  }
  return ids;
}

function isWatchedByUi(tokenId) {
  for (const client of uiClients.values()) {
    if (client.tokenIds.has(tokenId)) return true;
  }
  return false;
}

function collectTokensByIds(ids) {
  const tokens = [];
  if (!ready) return tokens;
  for (const id of ids) {
    const token = tokensById.get(id);
    if (token) tokens.push(token);
  }
  return tokens;
}

function broadcastUiUpdate({ includeTokens = true } = {}) {
  pruneUiClients();
  if (!uiClients.size) return;
  const payload = {
    kind: 'update',
    ready,
    sceneVersion,
    prefs,
    personalIcons,
  };
  if (includeTokens) payload.tokens = collectTokensByIds(watchedTokenIds());
  void OBR.broadcast.sendMessage(UI_SYNC_CHANNEL, payload, { destination: 'LOCAL' }).catch(report);
}

function indexLocalBadge(item) {
  localBadges.set(item.id, item);
  if (!item.attachedTo) return;
  let bucket = localBadgesByToken.get(item.attachedTo);
  if (!bucket) {
    bucket = new Map();
    localBadgesByToken.set(item.attachedTo, bucket);
  }
  bucket.set(item.id, item);
}

function unindexLocalBadge(id) {
  const item = localBadges.get(id);
  if (!item) return;
  localBadges.delete(id);
  if (!item.attachedTo) return;
  const bucket = localBadgesByToken.get(item.attachedTo);
  if (!bucket) return;
  bucket.delete(id);
  if (!bucket.size) localBadgesByToken.delete(item.attachedTo);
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

function indexLocalItem(item) {
  if (isBadgeItem(item)) indexLocalBadge(item);
  else if (isEffectItem(item)) indexLocalEffect(item);
}

function unindexLocalItem(id) {
  if (localBadges.has(id)) unindexLocalBadge(id);
  if (localEffects.has(id)) unindexLocalEffect(id);
}

function getLocalItem(id) {
  return localBadges.get(id) ?? localEffects.get(id);
}

function rebuildLocalIndex(items) {
  localBadges = new Map();
  localBadgesByToken = new Map();
  localEffects = new Map();
  localEffectsByToken = new Map();
  rimItemIds = new Set();
  for (const item of items) indexLocalItem(item);
}

function effectVideoCost(tokenId, statusId) {
  if (effectiveMode(statusId, prefs.effectMode, prefs.effectOverrides) !== 'animated') return 0;
  const art = statusEffects.get(statusId);
  if (!art) return 0;
  const isIntro = intros.has(markerKey(tokenId, effectId(statusId)));
  const mainSrc = isIntro && art.intro ? art.intro : art.resting;
  let cost = isWebmUrl(mainSrc) ? 1 : 0;
  if (art.underlay) {
    const underlaySrc = isIntro && art.underlay.intro ? art.underlay.intro : art.underlay.resting;
    if (isWebmUrl(underlaySrc)) cost += 1;
  }
  return cost;
}

function tokenVideoCost(token) {
  if (!token || (!token.visible && playerRole !== 'GM') || prefs.effectMode !== 'animated') return 0;
  let cost = 0;
  for (const { id } of statusesOf(token)) cost += effectVideoCost(token.id, id);
  return cost;
}

// Cap concurrent WebM decoders without mutating user preferences: prioritize selected/focused
// tokens and degrade excess tokens to static overlays automatically.
function computeDegradedVideoTokens() {
  const degraded = new Set();
  if (prefs.effectMode !== 'animated') return degraded;
  const candidates = [];
  let totalCost = 0;
  for (const raw of tokensById.values()) {
    const token = previews.token(raw);
    const cost = tokenVideoCost(token);
    if (!cost) continue;
    totalCost += cost;
    const priority = (token.id === selectedId || selectedIds.has(token.id)) ? 0
      : isWatchedByUi(token.id) ? 1 : 2;
    candidates.push({ id: token.id, cost, priority });
  }
  if (totalCost <= MAX_ACTIVE_VIDEOS) return degraded;
  candidates.sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  let used = 0;
  for (const candidate of candidates) {
    if (used + candidate.cost <= MAX_ACTIVE_VIDEOS) {
      used += candidate.cost;
    } else {
      degraded.add(candidate.id);
    }
  }
  return degraded;
}

function sameIdSet(a, b) {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

function collectLocalBadgesForToken(token, desired) {
  if (!token || (!token.visible && playerRole !== 'GM')) return;
  for (const marker of tokenMarkers(token, sceneDpi, undefined, personalIcons)) {
    const key = markerKey(token.id, marker.status.id);
    const sharedKey = marker.status.id === 'exhaustion'
      ? markerKey(token.id, `exhaustion:${marker.status.level ?? 1}`)
      : key;
    // Avoid overlapping a local badge on top of a visible legacy shared badge of the same status/level.
    if (sharedBadgeKeys.has(sharedKey)) continue;
    desired.set(key, marker);
  }
}

function retainActiveMedia() {
  const tintUrls = new Set();
  const rimUrls = new Set();
  for (const media of tokenMedia.values()) {
    if (media.tint) tintUrls.add(media.tint);
    if (media.rim) rimUrls.add(media.rim);
  }
  tints.retain(tintUrls);
  rims.retain(rimUrls);
}

function putDesiredEffect(desired, tokenId, marker) {
  const key = markerKey(tokenId, marker.status.id);
  if (sharedEffectKeys.has(key)) return;
  desired.set(key, marker);
}

function collectLocalForToken(token, desired, now, degraded = false) {
  token = previews.token(token);
  if (!token || (!token.visible && playerRole !== 'GM') || prefs.effectMode === 'off') {
    tokenMedia.delete(token?.id);
    if (token?.id) rimClocks.delete(token.id);
    return;
  }

  const tokenMode = degraded ? 'static' : prefs.effectMode;
  const effects = effectMarkers(
    token,
    sceneDpi,
    (id) => !degraded && intros.has(markerKey(token.id, effectId(id))),
    tokenMode,
    undefined,
    prefs.effectOverrides,
  ).filter(marker => {
    marker.effect.quality = prefs.effectQuality;
    return prepareIntro(marker, degraded);
  });
  for (const marker of effects) putDesiredEffect(desired, token.id, marker);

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
  const readable = isReadableImageUrl(token.image);
  const media = {
    tint: readable && (poison || fear || dead) ? url : null,
    rim: readable && paralyzed ? url : null,
  };
  if (media.tint || media.rim) tokenMedia.set(token.id, media);
  else tokenMedia.delete(token.id);

  const commands = readable && (poison || fear || dead) ? tints.get(url) : null;
  if (dead && commands) {
    const layer = deadPortraitMarker(token, sceneDpi, commands);
    if (layer) putDesiredEffect(desired, token.id, layer);
  }
  if (paralyzed) {
    let bright = false;
    if (!paralyzed.effect.staticOnly && token.visible) {
      const intro = paralyzed.effect.intro;
      const prevClock = rimClocks.get(token.id);
      if (intro) {
        if (!prevClock?.intro) rimClocks.set(token.id, { intro: true, start: now });
      } else if (!prevClock || prevClock.intro || prevClock.start !== 0) {
        // Shared global phase clock (0) keeps all looping Paralyzed tokens aligned.
        rimClocks.set(token.id, { intro: false, start: 0 });
      }
      const clock = rimClocks.get(token.id);
      bright = rimPulse(now - clock.start, clock.intro).bright;
    } else {
      rimClocks.delete(token.id);
    }
    const outline = readable ? rims.get(url) : null;
    const failed = !readable || Boolean(rims.isFailed?.(url));
    // Show fallback ellipse for video/unreadable/permanently failed images; wait while outline decodes.
    const layers = !failed && !outline ? [] : rimMarkers(token, sceneDpi, outline, bright);
    for (const layer of layers) putDesiredEffect(desired, token.id, layer);
  } else {
    rimClocks.delete(token.id);
  }

  if (poison && commands) putDesiredEffect(desired, token.id, tintMarker(token, sceneDpi, commands));
  if (fear) {
    for (const layer of fearMarkers(token, sceneDpi, commands)) {
      putDesiredEffect(desired, token.id, layer);
    }
  }
}

function desiredLocalItemsFor(tokenIds, degradedVideos = activeDegradedVideoTokens) {
  const desired = new Map();
  const now = performance.now();

  if (prefs.effectMode === 'off') {
    tokenMedia.clear();
    rimClocks.clear();
  }

  if (!tokenIds) {
    if (prefs.effectMode !== 'off') tokenMedia.clear();
    const seen = new Set();
    for (const token of tokensById.values()) {
      seen.add(token.id);
      collectLocalBadgesForToken(token, desired);
      if (prefs.effectMode !== 'off') collectLocalForToken(token, desired, now, degradedVideos.has(token.id));
    }
    if (prefs.effectMode !== 'off') {
      for (const id of rimClocks.keys()) if (!seen.has(id)) rimClocks.delete(id);
    }
  } else {
    for (const id of tokenIds) {
      const token = tokensById.get(id);
      if (!token) {
        tokenMedia.delete(id);
        rimClocks.delete(id);
        continue;
      }
      collectLocalBadgesForToken(token, desired);
      if (prefs.effectMode !== 'off') collectLocalForToken(token, desired, now, degradedVideos.has(token.id));
    }
  }

  retainActiveMedia();
  return desired;
}

function nextRimDelay(now) {
  let delay = Infinity;
  let checkedLoop = false;
  for (const clock of rimClocks.values()) {
    if (!clock.intro) {
      if (checkedLoop) continue;
      checkedLoop = true;
    }
    delay = Math.min(delay, rimPulse(now - clock.start, clock.intro).delay);
  }
  return delay;
}

function scheduleRimPulse(version, minDelay = RIM_PULSE_MIN_DELAY_MS) {
  clearTimeout(rimTimer);
  rimTimer = undefined;
  if (!ready || version !== sceneVersion || document.hidden || !rimClocks.size || !rimItemIds.size) return;
  const delay = nextRimDelay(performance.now());
  if (!Number.isFinite(delay)) return;
  rimTimer = setTimeout(refreshRimPulse, Math.max(minDelay, Math.ceil(delay)), version);
}

// Update only the inner highlights on each beat. Serialize writes with
// the normal renderer so removing an effect cannot race an in-flight pulse.
async function refreshRimPulse(version) {
  rimTimer = undefined;
  if (!ready || version !== sceneVersion || renderingLocal || localRetry !== undefined
    || localFailureCooldownTimer !== undefined || document.hidden) return;
  if (!rimClocks.size || !rimItemIds.size) return;
  renderingLocal = true;
  try {
    const now = performance.now();
    let delay = Infinity;
    const changes = new Map();
    const items = [];
    const pulses = new Map();
    let loopPulse;
    for (const itemId of rimItemIds) {
      const item = localEffects.get(itemId);
      if (!item) continue;
      const clock = rimClocks.get(item.attachedTo);
      const id = item.metadata?.[MARKER_CONDITION_KEY];
      if (!clock || !id) continue;
      let pulse;
      if (!clock.intro) {
        if (!loopPulse) {
          loopPulse = rimPulse(now - clock.start, false);
          delay = Math.min(delay, loopPulse.delay);
        }
        pulse = loopPulse;
      } else {
        pulse = pulses.get(clock);
        if (!pulse) {
          pulse = rimPulse(now - clock.start, true);
          pulses.set(clock, pulse);
          delay = Math.min(delay, pulse.delay);
        }
      }
      const opacity = pulseOpacity(id, pulse.bright);
      if (item.style?.strokeOpacity !== opacity) {
        items.push(item);
        changes.set(item.id, opacity);
      }
    }
    if (items.length) {
      for (const chunk of chunkArray(items)) {
        const compact = chunk.map((item) => ({ id: item.id, type: item.type, style: item.style }));
        await OBR.scene.local.updateItems(compact, (drafts) => {
          for (const draft of drafts) draft.style.strokeOpacity = changes.get(draft.id);
        }, true);
        if (version !== sceneVersion) return;
        for (const item of chunk) {
          const style = { ...item.style, strokeOpacity: changes.get(item.id) };
          indexLocalEffect({ ...item, style });
        }
      }
    }
    if (Number.isFinite(delay) && !document.hidden) {
      rimTimer = setTimeout(
        refreshRimPulse,
        Math.max(RIM_PULSE_MIN_DELAY_MS, Math.ceil(delay + now - performance.now())),
        version,
      );
    }
  } catch (error) {
    retryLocalEffects(version, error);
  } finally {
    renderingLocal = false;
    if (requestedLocal && ready && localCoalesceTimer === undefined) renderLocalSoon();
  }
}

function pruneRecentlyDeletedShared(now = Date.now()) {
  for (const [id, deletedAt] of recentlyDeletedShared) {
    if (now - deletedAt > SHARED_STORM_WINDOW_MS) recentlyDeletedShared.delete(id);
  }
}

function pauseSharedCleanup(now = Date.now()) {
  sharedCleanPausedUntil = now + SHARED_STORM_COOLDOWN_MS;
  clearTimeout(sharedCleanJitterTimer);
  sharedCleanJitterTimer = undefined;
  clearTimeout(sharedCleanCooldownTimer);
  sharedCleanCooldownTimer = setTimeout(() => {
    sharedCleanCooldownTimer = undefined;
    if (ready && canCleanShared && legacySharedItems.size) cleanSharedSoon();
  }, SHARED_STORM_COOLDOWN_MS);
}

function cleanSharedSoon() {
  requestedCleanShared = true;
  if (cleaningShared || sharedCleanRetry !== undefined || sharedCleanJitterTimer !== undefined
    || !ready || !canCleanShared || !legacySharedItems.size) return;
  const now = Date.now();
  if (now < sharedCleanPausedUntil) {
    if (!sharedCleanCooldownTimer) {
      sharedCleanCooldownTimer = setTimeout(() => {
        sharedCleanCooldownTimer = undefined;
        if (ready && canCleanShared && legacySharedItems.size) cleanSharedSoon();
      }, sharedCleanPausedUntil - now);
    }
    return;
  }
  const jitter = 50 + Math.floor(Math.random() * 201);
  sharedCleanJitterTimer = setTimeout(() => {
    sharedCleanJitterTimer = undefined;
    if (requestedCleanShared && ready && canCleanShared && legacySharedItems.size && !cleaningShared) {
      void cleanSharedItems();
    }
  }, jitter);
}

function retryCleanShared(version, error) {
  report(error);
  if (version !== sceneVersion || !ready || !canCleanShared || sharedCleanFailures >= 3) return;
  const delay = 250 * 2 ** sharedCleanFailures++;
  const retry = setTimeout(async () => {
    const revision = itemsRevision;
    try {
      const items = await OBR.scene.items.getItems();
      if (sharedCleanRetry !== retry || version !== sceneVersion || !ready || !canCleanShared) return;
      sharedCleanRetry = undefined;
      if (revision === itemsRevision) receiveItems(items);
      if (legacySharedItems.size) cleanSharedSoon();
    } catch (err) {
      if (sharedCleanRetry !== retry || version !== sceneVersion || !ready || !canCleanShared) return;
      sharedCleanRetry = undefined;
      retryCleanShared(version, err);
    }
  }, delay);
  sharedCleanRetry = retry;
}

// Connected GMs remove legacy shared badges/effects from older versions.
async function cleanSharedItems() {
  cleaningShared = true;
  let version = sceneVersion;
  try {
    while (requestedCleanShared && ready && canCleanShared && legacySharedItems.size) {
      requestedCleanShared = false;
      const now = Date.now();
      pruneRecentlyDeletedShared(now);
      if (now < sharedCleanPausedUntil) break;
      version = sceneVersion;
      const ids = [...legacySharedItems];
      if (ids.some((id) => recentlyDeletedShared.has(id))) {
        // Legacy IDs reappeared within the storm window (mixed Co-GM version).
        pauseSharedCleanup(now);
        break;
      }
      const revisionBeforeDelete = itemsRevision;
      await OBR.scene.items.deleteItems(ids);
      if (version !== sceneVersion || !ready || !canCleanShared) continue;
      const deletedAt = Date.now();
      for (const id of ids) recentlyDeletedShared.set(id, deletedAt);
      if (itemsRevision === revisionBeforeDelete) {
        let overlaysRemoved = false;
        for (const id of ids) {
          legacySharedItems.delete(id);
          const removedBadge = sharedBadges.get(id);
          if (removedBadge) {
            sharedBadges.delete(id);
            if (removedBadge.attachedTo) dirtyLocalTokens.add(removedBadge.attachedTo);
            else allLocalDirty = true;
            overlaysRemoved = true;
          }
          const removedEffect = sharedEffects.get(id);
          if (removedEffect) {
            sharedEffects.delete(id);
            if (removedEffect.attachedTo) dirtyLocalTokens.add(removedEffect.attachedTo);
            else allLocalDirty = true;
            overlaysRemoved = true;
          }
        }
        if (overlaysRemoved) {
          rebuildSharedOverlayKeys();
          renderLocalSoon();
        }
      }
      sharedCleanFailures = 0;
    }
  } catch (error) {
    retryCleanShared(version, error);
  } finally {
    cleaningShared = false;
    if (requestedCleanShared && ready && canCleanShared && legacySharedItems.size) cleanSharedSoon();
  }
}

function renderLocalSoon(delayMs = 0, { force = false } = {}) {
  requestedLocal = true;
  if (!ready) return;
  if (force) {
    if (localFailureCooldownTimer !== undefined) {
      clearTimeout(localFailureCooldownTimer);
      localFailureCooldownTimer = undefined;
      localFailures = 0;
    }
    if (localRetry !== undefined) {
      clearTimeout(localRetry);
      localRetry = undefined;
    }
  }
  if (localRetry !== undefined || localFailureCooldownTimer !== undefined) return;
  if (delayMs > 0) {
    if (renderingLocal || localCoalesceTimer !== undefined) return;
    localCoalesceTimer = setTimeout(() => {
      localCoalesceTimer = undefined;
      if (requestedLocal && !renderingLocal && localRetry === undefined
        && localFailureCooldownTimer === undefined && ready) {
        void renderLocalEffects();
      }
    }, delayMs);
    return;
  }
  if (localCoalesceTimer !== undefined) {
    clearTimeout(localCoalesceTimer);
    localCoalesceTimer = undefined;
  }
  if (renderingLocal) return;
  void renderLocalEffects();
}

function retryLocalEffects(version, error) {
  report(error);
  allLocalDirty = true;
  needsLocalResync = true;
  if (version !== sceneVersion || !ready) return;
  if (localFailures >= 3) {
    if (!localFailureCooldownTimer) {
      localFailureCooldownTimer = setTimeout(() => {
        localFailureCooldownTimer = undefined;
        if (version !== sceneVersion || !ready) return;
        localFailures = 0;
        allLocalDirty = true;
        needsLocalResync = true;
        renderLocalSoon();
      }, LOCAL_FAILURE_COOLDOWN_MS);
    }
    return;
  }
  const delay = 250 * 2 ** localFailures++;
  const retry = setTimeout(async () => {
    try {
      const local = await OBR.scene.local.getItems();
      if (localRetry !== retry || version !== sceneVersion || !ready) return;
      localRetry = undefined;
      rebuildLocalIndex(local.filter((item) => (isBadgeItem(item) || isEffectItem(item))
        && typeof item.metadata?.[MARKER_CONDITION_KEY] === 'string'));
      needsLocalResync = false;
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
      if (needsLocalResync) {
        const local = await OBR.scene.local.getItems();
        if (version !== sceneVersion || !ready) continue;
        rebuildLocalIndex(local.filter((item) => (isBadgeItem(item) || isEffectItem(item))
          && typeof item.metadata?.[MARKER_CONDITION_KEY] === 'string'));
        needsLocalResync = false;
        allLocalDirty = true;
      }

      const modeRevision = effectRevision;
      const layoutRevision = iconRevision;
      const fullScan = allLocalDirty;
      const scope = fullScan ? null : new Set(dirtyLocalTokens);
      allLocalDirty = false;
      dirtyLocalTokens.clear();

      const nextDegraded = computeDegradedVideoTokens();
      if (!fullScan) {
        for (const id of nextDegraded) {
          if (!activeDegradedVideoTokens.has(id)) scope.add(id);
        }
        for (const id of activeDegradedVideoTokens) {
          if (!nextDegraded.has(id)) scope.add(id);
        }
        if (!scope.size) continue;
      }

      const hadRimClocks = rimClocks.size > 0;
      const prevRimCount = rimItemIds.size;
      const desired = desiredLocalItemsFor(scope, nextDegraded);
      // All layers, including the rings below Concentration, share one clock.
      const startingIntros = new Map();
      for (const marker of desired.values()) {
        if (!marker.effect?.intro) continue;
        const key = markerKey(marker.token, effectId(marker.effect.id));
        const entry = intros.get(key);
        if (!entry || entry.timer) continue;
        if (!startingIntros.has(key)) startingIntros.set(key, { entry, tokenId: marker.token, layers: [] });
        startingIntros.get(key).layers.push({ id: marker.status.id, url: markerImage(marker).url });
      }

      const removed = [];
      const updates = new Map();
      const changedItems = [];

      const existingItems = fullScan
        ? [...localBadges.values(), ...localEffects.values()]
        : [...scope].flatMap((id) => [
          ...(localBadgesByToken.get(id)?.values() ?? []),
          ...(localEffectsByToken.get(id)?.values() ?? []),
        ]);
      existingItems.sort((a, b) => a.id.localeCompare(b.id));

      for (const item of existingItems) {
        const key = markerKey(item.attachedTo, item.metadata[MARKER_CONDITION_KEY]);
        const next = desired.get(key);
        const expectedType = next?.commands ? 'PATH' : 'IMAGE';
        if (!next || item.type !== expectedType) {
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
      // Do not abort a fullScan when unrelated tokens become dirty; let the next pass update them.
      const scopeInvalidated = modeRevision !== effectRevision || layoutRevision !== iconRevision || allLocalDirty
        || (!fullScan && dirtyLocalTokens.size > 0 && [...scope].some((id) => dirtyLocalTokens.has(id)));
      if (scopeInvalidated) {
        if (fullScan) allLocalDirty = true;
        else for (const id of scope) dirtyLocalTokens.add(id);
        requestedLocal = true;
        continue;
      }

      const runLane = async (tasks) => {
        let failure;
        for (const task of tasks) {
          if (version !== sceneVersion || !ready) return failure;
          try {
            await task.run();
            if (version !== sceneVersion || !ready) return failure;
            task.commit();
          } catch (err) {
            if (task.fallback) {
              const fallbackError = await task.fallback();
              if (fallbackError && !failure) failure = fallbackError;
            } else if (!failure) {
              failure = err;
            }
          }
        }
        return failure;
      };

      const makeAddTasks = (list) => chunkArray(list).map((items) => ({
        run: () => OBR.scene.local.addItems(items),
        commit: () => {
          for (const item of items) indexLocalItem(item);
        },
        fallback: items.length > 1 ? async () => {
          let firstErr;
          for (const item of items) {
            if (version !== sceneVersion || !ready) return firstErr;
            try {
              await OBR.scene.local.addItems([item]);
              if (version !== sceneVersion || !ready) return firstErr;
              indexLocalItem(item);
            } catch (err) {
              if (!firstErr) firstErr = err;
            }
          }
          return firstErr;
        } : undefined,
      }));

      const lanes = [];
      if (removed.length) {
        lanes.push(runLane(chunkArray(removed).map((ids) => ({
          run: () => OBR.scene.local.deleteItems(ids),
          commit: () => {
            for (const id of ids) unindexLocalItem(id);
          },
          fallback: ids.length > 1 ? async () => {
            let firstErr;
            for (const id of ids) {
              if (version !== sceneVersion || !ready) return firstErr;
              try {
                await OBR.scene.local.deleteItems([id]);
                if (version !== sceneVersion || !ready) return firstErr;
                unindexLocalItem(id);
              } catch (err) {
                if (!firstErr) firstErr = err;
              }
            }
            return firstErr;
          } : undefined,
        }))));
      }
      // Keep badges isolated from effects so an effect error can never block status icons.
      const addedBadges = added.filter(isBadgeItem);
      const addedEffects = added.filter((item) => !isBadgeItem(item));
      if (addedBadges.length) lanes.push(runLane(makeAddTasks(addedBadges)));
      if (addedEffects.length) lanes.push(runLane(makeAddTasks(addedEffects)));
      if (changedItems.length) {
        lanes.push(runLane(chunkArray(changedItems).map((items) => ({
          // Use full local update here so image.url (intro -> active) and grid/layer always reload.
          run: () => OBR.scene.local.updateItems(items, (drafts) => {
            for (const draft of drafts) Object.assign(draft, updates.get(draft.id));
          }),
          commit: () => {
            for (const item of items) {
              const prev = getLocalItem(item.id);
              const changes = updates.get(item.id);
              if (prev && changes) {
                unindexLocalItem(item.id);
                indexLocalItem({ ...prev, ...changes });
              }
            }
          },
          fallback: items.length > 1 ? async () => {
            let firstErr;
            for (const item of items) {
              if (version !== sceneVersion || !ready) return firstErr;
              try {
                await OBR.scene.local.updateItems([item], ([draft]) => {
                  Object.assign(draft, updates.get(draft.id));
                });
                if (version !== sceneVersion || !ready) return firstErr;
                const prev = getLocalItem(item.id);
                const changes = updates.get(item.id);
                if (prev && changes) {
                  unindexLocalItem(item.id);
                  indexLocalItem({ ...prev, ...changes });
                }
              } catch (err) {
                if (!firstErr) firstErr = err;
              }
            }
            return firstErr;
          } : undefined,
        }))));
      }

      let firstFailure;
      if (lanes.length) {
        const laneResults = await Promise.allSettled(lanes);
        for (const result of laneResults) {
          if (result.status === 'rejected' && !firstFailure) firstFailure = result.reason;
          else if (result.status === 'fulfilled' && result.value && !firstFailure) firstFailure = result.value;
        }
      }
      if (version !== sceneVersion || !ready) continue;

      // The SDK acknowledges item writes, not first-frame playback. Start only
      // after the prepared URLs were committed, never for a stale local image.
      for (const [key, { tokenId, entry, layers }] of startingIntros) {
        if (intros.get(key) !== entry) continue;
        const items = [...(localEffectsByToken.get(tokenId)?.values() ?? [])];
        if (!layers.every(layer => items.some(item =>
          item.metadata?.[MARKER_CONDITION_KEY] === layer.id && item.image?.url === layer.url))) {
          // A host that rejects embedded media gets ordinary URLs on retry.
          if (firstFailure) entry.sources = null;
          continue;
        }
        entry.timer = setTimeout(() => {
          if (intros.get(key) !== entry) return;
          cancelIntro(key);
          dirtyLocalTokens.add(tokenId);
          renderLocalSoon(0, { force: true });
        }, statusEffects.get(entry.id).duration);
      }

      if (firstFailure) {
        needsLocalResync = true;
        throw firstFailure;
      }

      activeDegradedVideoTokens = nextDegraded;
      localFailures = 0;
      clearTimeout(localFailureCooldownTimer);
      localFailureCooldownTimer = undefined;

      if (rimClocks.size && rimItemIds.size && !document.hidden) {
        const rimChanged = !hadRimClocks || prevRimCount !== rimItemIds.size || startingIntros.size > 0;
        if (rimTimer === undefined || rimChanged) {
          scheduleRimPulse(version, RIM_PULSE_MIN_DELAY_MS);
        }
      } else {
        clearTimeout(rimTimer);
        rimTimer = undefined;
      }
    }
  } catch (error) {
    retryLocalEffects(version, error);
  } finally {
    renderingLocal = false;
    if (requestedLocal && ready && localCoalesceTimer === undefined) renderLocalSoon();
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

function sameNonGeometryMarkerInputs(a, b) {
  return a === b || Boolean(a && b
    && a.image?.url === b.image?.url && a.image?.mime === b.image?.mime
    && a.visible === b.visible && a.zIndex === b.zIndex
    && sameRawStatuses(a.metadata?.[STATUS_KEY], b.metadata?.[STATUS_KEY]));
}

function sameMarkerInputs(a, b) {
  return a === b || (sameGeometry(a, b) && sameNonGeometryMarkerInputs(a, b));
}

function sameUiToken(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.id === b.id
    && a.name === b.name
    && a.type === b.type
    && a.layer === b.layer
    && a.visible === b.visible
    && a.createdUserId === b.createdUserId
    && a.metadata?.[EDIT] === b.metadata?.[EDIT]
    && sameRawStatuses(a.metadata?.[STATUS_KEY], b.metadata?.[STATUS_KEY]);
}

function receiveItems(items, { notifyUi = true } = {}) {
  const previous = selectedToken();
  const nextTokensById = new Map();
  const nextLegacy = new Set();
  const nextSharedBadges = new Map();
  const nextSharedEffects = new Map();

  for (const item of items) {
    if (isToken(item)) {
      nextTokensById.set(item.id, item);
    } else if (isBadgeItem(item)) {
      nextLegacy.add(item.id);
      nextSharedBadges.set(item.id, item);
    } else if (isEffectItem(item)) {
      nextLegacy.add(item.id);
      nextSharedEffects.set(item.id, item);
    }
  }

  recovery.observe(nextTokensById);
  const now = Date.now();
  pruneRecentlyDeletedShared(now);
  let recreatedLegacy = false;
  for (const id of nextLegacy) {
    if (recentlyDeletedShared.has(id)) {
      recreatedLegacy = true;
      break;
    }
  }
  if (recreatedLegacy) pauseSharedCleanup(now);

  const { nextBadgeKeys: nextSharedBadgeKeys, nextEffectKeys: nextSharedEffectKeys } =
    computeSharedOverlayKeys(nextSharedBadges, nextSharedEffects);

  const changedTokens = new Set();
  previews.reconcile(nextTokensById, changedTokens);
  let hasImmediateLocalChange = changedTokens.size > 0;

  let legacyChanged = nextLegacy.size !== legacySharedItems.size;
  if (!legacyChanged) {
    for (const id of nextLegacy) {
      if (!legacySharedItems.has(id)) {
        legacyChanged = true;
        break;
      }
    }
  }

  let sharedKeysChanged = false;
  for (const key of nextSharedBadgeKeys) {
    if (!sharedBadgeKeys.has(key)) {
      sharedKeysChanged = true;
      dirtyLocalTokens.add(tokenIdFromKey(key));
    }
  }
  for (const key of sharedBadgeKeys) {
    if (!nextSharedBadgeKeys.has(key)) {
      sharedKeysChanged = true;
      dirtyLocalTokens.add(tokenIdFromKey(key));
    }
  }
  for (const key of nextSharedEffectKeys) {
    if (!sharedEffectKeys.has(key)) {
      sharedKeysChanged = true;
      dirtyLocalTokens.add(tokenIdFromKey(key));
    }
  }
  for (const key of sharedEffectKeys) {
    if (!nextSharedEffectKeys.has(key)) {
      sharedKeysChanged = true;
      dirtyLocalTokens.add(tokenIdFromKey(key));
    }
  }

  // Detect added or modified tokens without index-order false positives.
  for (const [id, token] of nextTokensById) {
    const prev = tokensById.get(id);
    if (!prev || !sameMarkerInputs(prev, token)) {
      changedTokens.add(id);
      if (!prev || !sameNonGeometryMarkerInputs(prev, token)) {
        hasImmediateLocalChange = true;
      }
    }
  }
  for (const id of tokensById.keys()) {
    if (!nextTokensById.has(id)) {
      changedTokens.add(id);
      hasImmediateLocalChange = true;
    }
  }

  let uiTokensChanged = false;
  if (uiClients.size) {
    for (const id of watchedTokenIds()) {
      if (!sameUiToken(tokensById.get(id), nextTokensById.get(id))) {
        uiTokensChanged = true;
        break;
      }
    }
  }

  const tokensChanged = changedTokens.size > 0;
  if (ready && !tokensChanged && !legacyChanged && !sharedKeysChanged && !uiTokensChanged) {
    tokensById = nextTokensById;
    sharedBadges = nextSharedBadges;
    sharedEffects = nextSharedEffects;
    return;
  }

  itemsRevision++;
  tokensById = nextTokensById;
  legacySharedItems = nextLegacy;
  sharedBadges = nextSharedBadges;
  sharedEffects = nextSharedEffects;
  sharedBadgeKeys = nextSharedBadgeKeys;
  sharedEffectKeys = nextSharedEffectKeys;

  if (notifyUi && uiTokensChanged) broadcastUiUpdate();

  if (legacyChanged && legacySharedItems.size) {
    cleanSharedSoon();
  }

  if (!tokensChanged) {
    if (sharedKeysChanged) renderLocalSoon(0, { force: true });
    return;
  }

  const selected = selectedToken();
  if (!sameGeometry(selected, previous)) {
    boundsRevision++;
    idleChecks = 0;
    void positionQuickButton();
  }

  refreshEffects(changedTokens, hasImmediateLocalChange);
}

// Compare only affected tokens. A preview and its scene echo share one intro.
function refreshEffects(ids, immediate = true) {
  let hasDirty = false;
  for (const tokenId of ids) {
    const raw = tokensById.get(tokenId);
    const token = raw && (raw.visible || playerRole === 'GM') ? previews.token(raw) : undefined;
    const before = previousEffects.get(tokenId);
    const statuses = statusesOf(token);
    const hasLocal = localBadgesByToken.has(tokenId) || localEffectsByToken.has(tokenId);

    // Skip local rendering for tokens with no previous/current statuses and no local items,
    // while keeping previousEffects seeded so future first-time intros still trigger.
    // A delayed add may not be indexed yet. Reconcile after that write finishes
    // even if the last status was removed or the token just became hidden.
    if (!statuses.length && !before?.size && !hasLocal && !renderingLocal) {
      if (token) {
        if (!before) previousEffects.set(tokenId, new Set());
      } else {
        previousEffects.delete(tokenId);
      }
      continue;
    }

    dirtyLocalTokens.add(tokenId);
    hasDirty = true;
    const current = new Set();
    for (const { id } of statuses) {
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
      cancelIntro(key);
    }
    if (token) previousEffects.set(tokenId, current);
    else previousEffects.delete(tokenId);
  }
  if (hasDirty) renderLocalSoon(immediate ? 0 : LOCAL_COALESCE_MS, { force: immediate });
}

function syncPreviousEffectsForRole() {
  for (const [id, raw] of tokensById) {
    const visible = raw.visible || playerRole === 'GM';
    if (!visible) {
      const before = previousEffects.get(id);
      if (before) {
        for (const effectStatusId of before) {
          const key = markerKey(id, effectId(effectStatusId));
          cancelIntro(key);
        }
        previousEffects.delete(id);
      }
    } else if (!previousEffects.has(id)) {
      const token = previews.token(raw);
      const current = new Set();
      for (const { id: statusId } of statusesOf(token)) {
        if (statusEffects.get(statusId)?.intro) current.add(statusId);
      }
      previousEffects.set(id, current);
    }
  }
}

function sameOverrides(a, b) {
  if (a === b) return true;
  const keysA = Object.keys(a ?? {});
  const keysB = Object.keys(b ?? {});
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) if (a[key] !== b[key]) return false;
  return true;
}

function sameStringList(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function samePrefs(a, b) {
  return a.effectMode === b.effectMode
    && a.effectQuality === b.effectQuality
    && a.hideLegacy === b.hideLegacy
    && a.view === b.view
    && sameStringList(a.pinned, b.pinned)
    && sameOverrides(a.effectOverrides, b.effectOverrides);
}

function applyPreferences(next) {
  const clean = sanitizePreferences(next);
  if (samePrefs(clean, prefs)) return;
  const effectsChanged = clean.effectMode !== prefs.effectMode
    || clean.effectQuality !== prefs.effectQuality
    || !sameOverrides(clean.effectOverrides, prefs.effectOverrides);
  const qualityChanged = clean.effectQuality !== prefs.effectQuality;
  if (ready && (effectsChanged || !sameStringList(clean.pinned, prefs.pinned))) introMedia.warm(clean);
  prefs = clean;
  broadcastUiUpdate({ includeTokens: false });
  if (!effectsChanged) return;
  effectRevision++;
  for (const [key, entry] of intros) {
    if (!qualityChanged && effectiveMode(entry.id, prefs.effectMode, prefs.effectOverrides) === 'animated') continue;
    cancelIntro(key);
  }
  allLocalDirty = true;
  renderLocalSoon(0, { force: true });
}

function applyPersonalIcons(next) {
  const clean = iconSettings(next);
  if (sameLayout(personalIcons, clean)) return;
  personalIcons = clean;
  iconRevision++;
  broadcastUiUpdate({ includeTokens: false });
  allLocalDirty = true;
  renderLocalSoon(0, { force: true });
}

async function loadScene(active) {
  sceneActive = Boolean(active);
  const version = ++sceneVersion;
  loadingScene = sceneActive;
  loadingItems = undefined;
  clearTimeout(sceneLoadRetry);
  sceneLoadRetry = undefined;
  clearTimeout(sharedCleanRetry);
  sharedCleanRetry = undefined;
  clearTimeout(sharedCleanJitterTimer);
  sharedCleanJitterTimer = undefined;
  clearTimeout(sharedCleanCooldownTimer);
  sharedCleanCooldownTimer = undefined;
  sharedCleanPausedUntil = 0;
  sharedCleanFailures = 0;
  recentlyDeletedShared.clear();
  clearTimeout(localRetry);
  localRetry = undefined;
  clearTimeout(localCoalesceTimer);
  localCoalesceTimer = undefined;
  clearTimeout(localFailureCooldownTimer);
  localFailureCooldownTimer = undefined;
  clearTimeout(mediaLocalTimer);
  mediaLocalTimer = undefined;
  localFailures = 0;
  needsLocalResync = false;
  stopViewportPoll();

  previousEffects.clear();
  recovery.reset();
  previews.reset();
  clearIntros();

  const gridAtStart = gridRevision;
  const selectionAtStart = selectionRevision;
  const wasReady = ready;
  ready = false;
  selectedId = undefined;
  selectedIds = new Set();
  cachedBounds = undefined;
  pendingQuickButton = undefined;
  boundsRevision++;
  void showDetails();
  void positionQuickButton();
  legacySharedItems = new Set();
  sharedBadges = new Map();
  sharedEffects = new Map();
  sharedBadgeKeys = new Set();
  sharedEffectKeys = new Set();
  rebuildLocalIndex([]);
  tokenMedia.clear();
  dirtyLocalTokens.clear();
  activeDegradedVideoTokens.clear();
  allLocalDirty = true;

  // Retain completed LRU entries across scene switches while cancelling pending retries.
  tints.retain(new Set());
  rims.retain(new Set());
  clearTimeout(rimTimer);
  rimTimer = undefined;
  rimClocks.clear();
  tokensById = new Map();
  if (wasReady) broadcastUiUpdate();
  if (!sceneActive) {
    sceneLoadFailures = 0;
    loadingScene = false;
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

    const obsoleteLocal = local.filter((item) => item.id === `${namespace}/hover`
      || ((isBadgeItem(item) || isEffectItem(item)) && typeof item.metadata?.[MARKER_CONDITION_KEY] !== 'string')
      || (item?.metadata?.[MARKER_KEY] === true && typeof item.metadata?.[MARKER_CONDITION_KEY] !== 'string'));
    if (obsoleteLocal.length) {
      for (const ids of chunkArray(obsoleteLocal.map((item) => item.id))) {
        await OBR.scene.local.deleteItems(ids);
        if (version !== sceneVersion) return;
      }
    }

    const obsoleteIds = new Set(obsoleteLocal.map((item) => item.id));
    rebuildLocalIndex(local.filter((item) => !obsoleteIds.has(item.id)
      && (isBadgeItem(item) || isEffectItem(item))
      && typeof item.metadata?.[MARKER_CONDITION_KEY] === 'string'));

    if (gridRevision === gridAtStart && Number.isFinite(dpi) && dpi > 0) sceneDpi = dpi;
    sceneLoadFailures = 0;
    ready = true;
    allLocalDirty = true;
    // onChange carries the full scene, including an empty scene. Prefer the
    // latest event received while waiting for local items, selection or DPI.
    receiveItems(loadingItems ?? items, { notifyUi: false });
    introMedia.warm(prefs);
    if (allLocalDirty) renderLocalSoon();
    broadcastUiUpdate();
    showSelection(selectionRevision === selectionAtStart ? selection : latestSelection);
  } catch (error) {
    report(error);
    if (version !== sceneVersion || !sceneActive) return;
    const delay = sceneLoadFailures < 3
      ? 500 * 2 ** sceneLoadFailures++
      : SCENE_LONG_RETRY_MS;
    sceneLoadRetry = setTimeout(() => {
      sceneLoadRetry = undefined;
      if (version !== sceneVersion || !sceneActive || ready) return;
      void loadScene(true);
    }, delay);
  } finally {
    if (version === sceneVersion) {
      loadingScene = false;
      loadingItems = undefined;
    }
  }
}

function selectedToken() {
  if (!ready || !selectedId) return undefined;
  const token = tokensById.get(selectedId);
  return token && (token.visible || playerRole === 'GM') ? token : undefined;
}

function stopViewportPoll() {
  clearTimeout(viewportPollTimer);
  viewportPollTimer = undefined;
}

function scheduleViewportPoll() {
  stopViewportPoll();
  if (document.hidden || (!selectedToken() && !quickButton)) return;
  const onScreen = Boolean(quickButton);
  const interval = onScreen
    ? (idleChecks >= 5 ? 600 : 250)
    : (idleChecks >= 15 ? 1200 : idleChecks >= 5 ? 650 : 250);
  viewportPollTimer = setTimeout(() => {
    viewportPollTimer = undefined;
    if (document.hidden || (!selectedToken() && !quickButton)) return;
    void positionQuickButton();
  }, interval);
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
  if (!token && !quickButton) {
    stopViewportPoll();
    return;
  }
  const version = sceneVersion;
  const revision = boundsRevision;
  positioningQuickButton = true;
  try {
    const anchorPosition = token && await quickButtonPosition(token);
    if (revision !== boundsRevision || version !== sceneVersion || token?.id !== selectedToken()?.id) return;
    if (!anchorPosition) {
      idleChecks++;
      if (quickButton) await OBR.popover.close(QUICK_BUTTON);
      quickButton = undefined;
      pendingQuickButton = undefined;
      return;
    }
    if (quickButton?.tokenId === token.id && quickButton.left === anchorPosition.left && quickButton.top === anchorPosition.top) {
      idleChecks++;
      return;
    }
    idleChecks = 0;

    pendingQuickButton = { tokenId: token.id, ...anchorPosition };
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
    idleChecks++;
    report(error);
  } finally {
    positioningQuickButton = false;
    pendingQuickButton = undefined;
    if (revision !== boundsRevision || version !== sceneVersion || token?.id !== selectedToken()?.id) {
      void positionQuickButton();
    } else {
      scheduleViewportPoll();
    }
  }
}

async function openPanel(tokenIds, anchor) {
  const version = sceneVersion;
  const [width, height] = await Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight()]);
  if (!ready || version !== sceneVersion || width <= 16 || height <= 16) return;
  const uniqueIds = [...new Set([tokenIds].flat().filter((id) => typeof id === 'string' && id))];
  if (!uniqueIds.length) return;
  const params = new URLSearchParams();
  if (uniqueIds.length > 10) {
    const key = crypto.randomUUID().slice(0, 12);
    pendingSelections.set(key, uniqueIds);
    if (pendingSelections.size > MAX_PENDING_SELECTIONS) {
      pendingSelections.delete(pendingSelections.keys().next().value);
    }
    try {
      sessionStorage.setItem(`${namespace}/sel/${key}`, JSON.stringify(uniqueIds));
    } catch {
      // Ignore restricted storage; background serves pendingSelections over UI_SYNC_CHANNEL.
    }
    params.set('sel', key);
  } else {
    for (const id of uniqueIds) params.append('token', id);
  }
  return OBR.popover.open({
    id: PANEL, url: `/index.html?${params}`, ...panelSize(prefs.view, width, height),
    marginThreshold: 8, ...anchor,
  });
}

function markerDetails(id) {
  const item = localBadges.get(id) ?? sharedBadges.get(id);
  if (!item || (!item.visible && playerRole !== 'GM') || !Number.isFinite(item.grid?.dpi) || item.grid.dpi <= 0) return undefined;
  const token = tokensById.get(item.attachedTo);
  const status = statusesOf(token).find(({ id: statusId }) => statusId === item.metadata?.[MARKER_CONDITION_KEY]);
  if (!token || (!token.visible && playerRole !== 'GM') || !status) return undefined;
  const imgW = Number.isFinite(item.image?.width) ? item.image.width : 0;
  return { id, status, token: token.id, position: item.position, size: sceneDpi * imgW / item.grid.dpi };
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
    try {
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
    } finally {
      // Double-click selects a locked scene item in Owlbear Rodeo. Release
      // just that badge so a later double-click can select it again, even if open fails.
      if (request === clickVersion && selectedId === marker.id) {
        await OBR.player.deselect([marker.id]).catch(report);
      }
    }
  }).catch(report);
  return detailOperation;
}

function maybeRefreshVideoBudgetForSelection() {
  if (!ready || prefs.effectMode !== 'animated') return;
  if (!activeDegradedVideoTokens.size) return;
  const nextDegraded = computeDegradedVideoTokens();
  if (sameIdSet(nextDegraded, activeDegradedVideoTokens)) return;
  for (const id of nextDegraded) {
    if (!activeDegradedVideoTokens.has(id)) dirtyLocalTokens.add(id);
  }
  for (const id of activeDegradedVideoTokens) {
    if (!nextDegraded.has(id)) dirtyLocalTokens.add(id);
  }
  if (dirtyLocalTokens.size) renderLocalSoon(LOCAL_COALESCE_MS);
}

function showSelection(selection) {
  if (!ready) return;
  selectedIds = new Set(Array.isArray(selection) ? selection : []);
  if (selection?.length > 1) {
    selectedId = undefined;
    void positionQuickButton();
    void showDetails();
    maybeRefreshVideoBudgetForSelection();
    return;
  }
  const id = selection?.length === 1 ? selection[0] : undefined;
  if (id === selectedId) {
    maybeRefreshVideoBudgetForSelection();
    return;
  }
  idleChecks = 0;
  selectedId = id;
  void positionQuickButton();
  // Releasing the badge should leave its details open.
  if (id) void showDetails(markerDetails(id));
  maybeRefreshVideoBudgetForSelection();
}

function updateSharedCleaner() {
  // Any connected GM cleans up legacy shared badges/effects from older versions.
  const writer = playerRole === 'GM';
  if (writer === canCleanShared) return;
  canCleanShared = writer;
  if (canCleanShared) {
    if (legacySharedItems.size) cleanSharedSoon();
  } else {
    clearTimeout(sharedCleanRetry);
    sharedCleanRetry = undefined;
    clearTimeout(sharedCleanJitterTimer);
    sharedCleanJitterTimer = undefined;
    clearTimeout(sharedCleanCooldownTimer);
    sharedCleanCooldownTimer = undefined;
    sharedCleanPausedUntil = 0;
    sharedCleanFailures = 0;
    recentlyDeletedShared.clear();
  }
}

async function register() {
  personalIcons = readIcons(OBR.player.id);

  recovery = registerEdits(() => ({
    ready, version: sceneVersion, self: connectionId, role: playerRole, tokens: tokensById,
  }), (ops, results) => {
    if (!ready || prefs.effectMode === 'off') return;
    const player = { id: OBR.player.id, role: playerRole };
    const eligible = ops.filter(op =>
      (op.kind === 'clear' || (op.kind === 'set' && typeof op.enabled === 'boolean' && statusEffects.has(op.id)))
      && canEditToken(tokensById.get(op.tokenId), player));
    previews.begin(eligible, results);
  });

  let receivedRole = false;
  let receivedConnection = false;
  let receivedReady = false;
  let contextMenuCreated = false;
  let contextMenuPending = false;

  const ensureContextMenu = () => {
    if (contextMenuCreated || contextMenuPending) return;
    contextMenuPending = true;
    void OBR.contextMenu.create({
      id: `${namespace}/menu`,
      icons: ['CHARACTER', 'MOUNT'].map((layer) => ({
        icon,
        label: 'Condition Rings',
        filter: {
          min: 1,
          some: [
            { key: 'type', value: 'IMAGE', coordinator: '&&' },
            { key: 'layer', value: layer },
          ],
        },
      })),
      onClick: (context, elementId) => {
        const ids = context.items.filter(isToken).map((item) => item.id);
        if (!ids.length) return;
        void openPanel(ids, { anchorElementId: elementId }).catch(report);
      },
    }).then(() => {
      contextMenuCreated = true;
    }).catch(report).finally(() => {
      contextMenuPending = false;
    });
  };

  OBR.broadcast.onMessage(QUICK_BUTTON, (event) => {
    if (!connectionId || event.connectionId !== connectionId) return;
    const { data } = event;
    const activeQuick = quickButton?.tokenId === data
      ? quickButton
      : pendingQuickButton?.tokenId === data ? pendingQuickButton : undefined;
    if (!activeQuick || data !== selectedToken()?.id) return;
    void openPanel(data, {
      anchorReference: 'POSITION',
      anchorPosition: { left: activeQuick.left, top: activeQuick.top },
      transformOrigin: { horizontal: 'RIGHT', vertical: 'BOTTOM' },
      marginThreshold: 8,
    }).catch(report);
  });

  OBR.broadcast.onMessage(PREFS_CHANNEL, (event) => {
    if (!connectionId || event.connectionId !== connectionId) return;
    if (event.data && typeof event.data === 'object') {
      applyPreferences({ ...prefs, ...event.data });
    }
  });

  OBR.broadcast.onMessage(ICON_CHANNEL, (event) => {
    if (!connectionId || event.connectionId !== connectionId) return;
    if (event.data?.playerId && event.data.playerId !== OBR.player.id) return;
    applyPersonalIcons(event.data?.layout);
  });

  OBR.broadcast.onMessage(UI_SYNC_CHANNEL, (event) => {
    if (!connectionId || event.connectionId !== connectionId) return;
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    pruneUiClients();
    if (data.kind === 'subscribe') {
      if (typeof data.clientId !== 'string' || !data.clientId) return;
      let resolvedIds;
      if (typeof data.selKey === 'string' && data.selKey) {
        resolvedIds = pendingSelections.get(data.selKey);
        if (!resolvedIds) {
          try {
            const raw = sessionStorage.getItem(`${namespace}/sel/${data.selKey}`);
            const parsed = raw ? JSON.parse(raw) : null;
            if (Array.isArray(parsed)) resolvedIds = parsed;
          } catch {
            // Ignore restricted iframe storage.
          }
        }
      }
      if (!resolvedIds && Array.isArray(data.tokenIds)) resolvedIds = data.tokenIds;
      const uniqueIds = [...new Set((resolvedIds ?? []).filter((id) => typeof id === 'string' && id))];
      uiClients.set(data.clientId, {
        tokenIds: new Set(uniqueIds),
        expiresAt: Date.now() + UI_CLIENT_TTL_MS,
      });
      if (uiClients.size > 64) uiClients.delete(uiClients.keys().next().value);
      void OBR.broadcast.sendMessage(UI_SYNC_CHANNEL, {
        kind: 'snapshot',
        to: data.clientId,
        ready,
        sceneVersion,
        tokenIds: uniqueIds,
        tokens: collectTokensByIds(uniqueIds),
        prefs,
        personalIcons,
      }, { destination: 'LOCAL' }).catch(report);
    } else if (data.kind === 'unsubscribe') {
      if (typeof data.clientId === 'string') uiClients.delete(data.clientId);
    } else if (data.kind === 'prefs-patch') {
      if (data.patch && typeof data.patch === 'object') {
        applyPreferences({ ...prefs, ...data.patch });
      }
    }
  });

  window.addEventListener('storage', (event) => {
    if (event.key === PREFS_STORAGE_KEY || event.key === null) {
      applyPreferences(readPreferences());
    }
    if (event.key === iconKey(OBR.player.id) || event.key === null) {
      applyPersonalIcons(readIcons(OBR.player.id));
    }
  });

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  reducedMotion?.addEventListener?.('change', () => {
    applyPreferences(readPreferences());
  });

  document.addEventListener('visibilitychange', () => {
    introMedia.warm(ready ? prefs : null);
    if (document.hidden) {
      clearTimeout(rimTimer);
      rimTimer = undefined;
      stopViewportPoll();
      return;
    }
    if (!ready && sceneActive && initializedIdentity && !loadingScene) {
      clearTimeout(sceneLoadRetry);
      sceneLoadRetry = undefined;
      void loadScene(true);
      return;
    }
    idleChecks = 0;
    void positionQuickButton();
    if (ready && rimClocks.size && rimItemIds.size) {
      scheduleRimPulse(sceneVersion, RIM_PULSE_MIN_DELAY_MS);
    }
  });

  OBR.scene.items.onChange((items) => {
    sharedCleanFailures = 0;
    if (!ready) {
      if (loadingScene && sceneActive) loadingItems = items;
      if (sceneActive && initializedIdentity && !loadingScene) {
        clearTimeout(sceneLoadRetry);
        sceneLoadRetry = undefined;
        void loadScene(true);
      }
      return;
    }
    receiveItems(items);
    if (canCleanShared && legacySharedItems.size && !sharedCleanRetry) {
      cleanSharedSoon();
    }
  });
  OBR.player.onChange((player) => {
    receivedRole = true;
    if (player.connectionId) {
      receivedConnection = true;
      connectionId = player.connectionId;
    }
    const roleChanged = playerRole !== player.role;
    playerRole = player.role;
    latestSelection = player.selection;
    selectionRevision++;
    updateSharedCleaner();
    if (roleChanged) {
      rebuildSharedOverlayKeys();
      syncPreviousEffectsForRole();
      idleChecks = 0;
      void positionQuickButton();
      if (selectedId) void showDetails(markerDetails(selectedId));
      else void showDetails();
      allLocalDirty = true;
      renderLocalSoon(0, { force: true });
    }
    showSelection(player.selection);
  });
  OBR.scene.onReadyChange((active) => {
    receivedReady = true;
    sceneActive = Boolean(active);
    if (!initializedIdentity) return;
    void loadScene(sceneActive);
  });
  OBR.scene.grid.onChange((grid) => {
    if (Number.isFinite(grid?.dpi) && grid.dpi > 0 && grid.dpi !== sceneDpi) {
      gridRevision++;
      sceneDpi = grid.dpi;
      boundsRevision++;
      idleChecks = 0;
      void positionQuickButton();
      allLocalDirty = true;
      renderLocalSoon(0, { force: true });
    }
  });

  async function initSession(attempt = 0) {
    try {
      ensureContextMenu();
      const [role, connection] = await Promise.all([
        OBR.player.getRole(),
        OBR.player.getConnectionId(),
      ]);
      if (!receivedRole) playerRole = role;
      if (!receivedConnection && connection) connectionId = connection;
      updateSharedCleaner();
      const active = receivedReady ? sceneActive : await OBR.scene.isReady();
      initializedIdentity = true;
      if (!receivedReady) sceneActive = Boolean(active);
      if (!ready && !loadingScene) await loadScene(sceneActive);
    } catch (error) {
      report(error);
      const delay = REGISTER_RETRY_DELAYS[Math.min(attempt, REGISTER_RETRY_DELAYS.length - 1)];
      setTimeout(() => void initSession(attempt + 1), delay);
    }
  }

  await initSession(0);
}

OBR.onReady(() => void register().catch(report));
