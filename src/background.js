import OBR, { buildImage } from '@owlbear-rodeo/sdk';
import { byId, extensionIconUrl, mapBadgeImageUrl } from './conditions.js';
import {
  DETAIL, MARKER_CONDITION_KEY, MARKER_KEY, PANEL, QUICK_BUTTON,
  detailPlacement, isToken, namespace, ringLayout, statusesOf, tokenCircle,
} from './model.js';

const BADGE_PIXELS = 384;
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
let requested = false;
let rendering = false;
let markerRetry;
let markerFailures = 0;
let tokens = [];
let itemsRevision = 0;
let sceneDpi = 150;
let markers = new Map();
let clickVersion = 0;
let detailOperation = Promise.resolve();
let quickButton;
let positioningQuickButton = false;

const report = (error) => console.error('Condition Rings', error);

function desiredMarkers() {
  const desired = new Map();
  for (const token of tokens) {
    const statuses = statusesOf(token);
    if (!statuses.length || !token.grid.dpi) continue;
    const circle = tokenCircle(token, sceneDpi);
    if (!circle.size) continue;
    const positions = ringLayout(circle, statuses.length);
    statuses.forEach((status, index) => {
      desired.set(markerKey(token.id, status.id), {
        status,
        token: token.id,
        position: positions[index],
        size: circle.size,
        sceneDpi,
        zIndex: token.zIndex,
        visible: token.visible,
      });
    });
  }
  return desired;
}

function markerKey(tokenId, conditionId) {
  return `${tokenId}/${conditionId}`;
}

function markerText({ id }) {
  const { name, thai, summary } = byId.get(id);
  return { name, description: `${thai} · ${summary}` };
}

function markerItem(marker) {
  const { name, description } = markerText(marker.status);
  return buildImage({
    width: BADGE_PIXELS, height: BADGE_PIXELS, mime: 'image/png', url: mapBadgeImageUrl(marker.status),
  }, {
    offset: { x: BADGE_PIXELS / 2, y: BADGE_PIXELS / 2 },
    dpi: marker.sceneDpi * BADGE_PIXELS / marker.size,
  })
    .name(name)
    .description(description)
    .position(marker.position)
    .layer('ATTACHMENT')
    .zIndex(marker.zIndex)
    .attachedTo(marker.token)
    .disableAttachmentBehavior(['ROTATION', 'SCALE', 'LOCKED', 'COPY'])
    .visible(marker.visible)
    .locked(true)
    .disableAutoZIndex(true)
    .disableHit(false)
    .metadata({ [MARKER_KEY]: true, [MARKER_CONDITION_KEY]: marker.status.id })
    .build();
}

function markerChanges(item, marker) {
  const changes = {};
  const { name, description } = markerText(marker.status);
  if (item.name !== name) changes.name = name;
  if (item.description !== description) changes.description = description;
  if (Math.hypot(item.position.x - marker.position.x, item.position.y - marker.position.y) > 0.01) {
    changes.position = marker.position;
  }
  const url = mapBadgeImageUrl(marker.status);
  if (item.image.url !== url || item.image.width !== BADGE_PIXELS || item.image.height !== BADGE_PIXELS) {
    changes.image = { ...item.image, width: BADGE_PIXELS, height: BADGE_PIXELS, mime: 'image/png', url };
  }
  const dpi = marker.sceneDpi * BADGE_PIXELS / marker.size;
  const center = BADGE_PIXELS / 2;
  if (Math.abs(item.grid.dpi - dpi) > 0.01 || item.grid.offset.x !== center || item.grid.offset.y !== center) {
    changes.grid = { ...item.grid, dpi, offset: { x: center, y: center } };
  }
  if (item.zIndex !== marker.zIndex) changes.zIndex = marker.zIndex;
  if (item.visible !== marker.visible) changes.visible = marker.visible;
  if (!item.locked) changes.locked = true;
  return changes;
}

function renderSoon() {
  requested = true;
  if (rendering || markerRetry !== undefined || !ready || !canWriteMarkers) return;
  void renderMarkers();
}

function retryMarkers(version, error) {
  report(error);
  if (version !== sceneVersion || !ready || !canWriteMarkers || markerFailures >= 3) return;
  const delay = 250 * 2 ** markerFailures++;
  const retry = setTimeout(async () => {
    const revision = itemsRevision;
    try {
      const items = await OBR.scene.items.getItems();
      if (markerRetry !== retry || version !== sceneVersion || !ready || !canWriteMarkers) return;
      markerRetry = undefined;
      if (revision === itemsRevision) receiveItems(items);
      else renderSoon();
    } catch (error) {
      if (markerRetry !== retry || version !== sceneVersion || !ready || !canWriteMarkers) return;
      markerRetry = undefined;
      retryMarkers(version, error);
    }
  }, delay);
  markerRetry = retry;
}

async function renderMarkers() {
  rendering = true;
  let version = sceneVersion;
  try {
    while (requested && ready && canWriteMarkers) {
      requested = false;
      version = sceneVersion;
      const desired = desiredMarkers();
      const removed = [];
      const updates = new Map();
      const changedItems = [];

      for (const item of [...markers.values()].sort((a, b) => a.id.localeCompare(b.id))) {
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

      const added = [...desired.values()].map(markerItem);
      // These operations affect distinct badges. Send them together so an
      // icon can appear or disappear while the remaining icons reposition.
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
      if (version !== sceneVersion || !canWriteMarkers) continue;
      removed.forEach((id) => markers.delete(id));
      for (const [id, changes] of updates) {
        if (markers.has(id)) markers.set(id, { ...markers.get(id), ...changes });
      }
      added.forEach((item) => markers.set(item.id, item));
      markerFailures = 0;
    }
  } catch (error) {
    retryMarkers(version, error);
  } finally {
    rendering = false;
    if (requested && ready && canWriteMarkers) renderSoon();
  }
}

function receiveItems(items) {
  itemsRevision++;
  tokens = items.filter(isToken);
  markers = new Map(items
    .filter((item) => item.type === 'IMAGE' && item.layer === 'ATTACHMENT' &&
      item.metadata[MARKER_KEY] === true && typeof item.metadata[MARKER_CONDITION_KEY] === 'string')
    .map((item) => [item.id, item]));
  renderSoon();
}

async function loadScene(active) {
  const version = ++sceneVersion;
  clearTimeout(markerRetry);
  markerRetry = undefined;
  markerFailures = 0;
  const revision = itemsRevision;
  const selectionAtStart = selectionRevision;
  ready = false;
  selectedId = undefined;
  void showDetails();
  void positionQuickButton();
  markers = new Map();
  tokens = [];
  if (!active) return;

  const [dpi, items, local, selection] = await Promise.all([
    OBR.scene.grid.getDpi(), OBR.scene.items.getItems(), OBR.scene.local.getItems(), OBR.player.getSelection(),
  ]);
  if (version !== sceneVersion) return;
  const leftovers = local.filter((item) => item.metadata[MARKER_KEY] || item.id === `${namespace}/hover`);
  if (leftovers.length) await OBR.scene.local.deleteItems(leftovers.map((item) => item.id));
  if (version !== sceneVersion) return;
  sceneDpi = dpi;
  ready = true;
  if (itemsRevision === revision) receiveItems(items);
  else renderSoon();
  showSelection(selectionRevision === selectionAtStart ? selection : latestSelection);
}

function selectedToken() {
  if (!ready || !selectedId) return undefined;
  return tokens.find((token) => token.id === selectedId && (token.visible || playerRole === 'GM'));
}

async function quickButtonPosition(token) {
  const { min, max } = await OBR.scene.items.getItemBounds([token.id]);
  const [width, height, start, end] = await Promise.all([
    OBR.viewport.getWidth(), OBR.viewport.getHeight(),
    OBR.viewport.transformPoint(min), OBR.viewport.transformPoint(max),
  ]);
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
  const item = markers.get(id);
  if (!item?.visible) return undefined;
  const token = tokens.find((token) => token.id === item.attachedTo);
  const status = statusesOf(token).find(({ id }) => id === item.metadata[MARKER_CONDITION_KEY]);
  if (!token?.visible || !status) return undefined;
  return { id, status, token: token.id, position: item.position, size: sceneDpi * item.image.width / item.grid.dpi };
}

function showDetails(marker) {
  const request = ++clickVersion;
  detailOperation = detailOperation.then(async () => {
    if (request !== clickVersion) return;
    if (!marker) {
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
    await OBR.popover.open({
      id: DETAIL,
      url: `/detail.html?${params}`,
      ...placement,
      height: Math.min(240, maxHeight),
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
  // Only one connected GM writes these shared items, even with multiple GM windows open.
  const writer = playerRole === 'GM' && connectionId && !party.some((player) =>
    player.role === 'GM' && player.connectionId < connectionId);
  if (Boolean(writer) === canWriteMarkers) return;
  canWriteMarkers = Boolean(writer);
  if (canWriteMarkers) renderSoon();
  else {
    clearTimeout(markerRetry);
    markerRetry = undefined;
    markerFailures = 0;
  }
}

async function register() {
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

  OBR.broadcast.onMessage(QUICK_BUTTON, ({ data }) => {
    if (!quickButton || data !== quickButton.tokenId || data !== selectedToken()?.id) return;
    void openPanel(data, {
      anchorReference: 'POSITION',
      anchorPosition: { left: quickButton.left, top: quickButton.top },
      transformOrigin: { horizontal: 'RIGHT', vertical: 'BOTTOM' },
      marginThreshold: 8,
    }).catch(report);
  });
  // The SDK only exposes viewport reads, so check while a token is selected.
  setInterval(() => void positionQuickButton(), 250);

  OBR.scene.items.onChange(receiveItems);
  OBR.player.onChange((player) => {
    playerRole = player.role;
    latestSelection = player.selection;
    selectionRevision++;
    updateMarkerWriter();
    showSelection(player.selection);
  });
  OBR.party.onChange((players) => {
    party = players;
    updateMarkerWriter();
  });
  OBR.scene.onReadyChange((active) => void loadScene(active).catch(report));
  OBR.scene.grid.onChange((grid) => {
    if (grid.dpi && grid.dpi !== sceneDpi) {
      sceneDpi = grid.dpi;
      renderSoon();
    }
  });
  const [role, connection, players] = await Promise.all([
    OBR.player.getRole(), OBR.player.getConnectionId(), OBR.party.getPlayers(),
  ]);
  playerRole = role;
  connectionId = connection;
  party = players;
  updateMarkerWriter();
  await loadScene(await OBR.scene.isReady());
}

OBR.onReady(() => void register().catch(report));
