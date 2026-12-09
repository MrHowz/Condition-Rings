import OBR, { buildImage, buildLabel } from '@owlbear-rodeo/sdk';
import { badgeImageUrl, byId, iconUrl } from './conditions.js';
import {
  DETAIL, MARKER_KEY, MODE, PANEL, TOOL, isToken, namespace, ringLayout, statusesOf, tokenCircle,
} from './model.js';

const HOVER = `${namespace}/hover`;
const BADGE_PIXELS = 96;
const icon = iconUrl('ring');
let ready = false;
let inspecting = false;
let sceneVersion = 0;
let requested = false;
let rendering = false;
let tokens = [];
let itemsRevision = 0;
let sceneDpi = 150;
let markers = new Map();
let hoverIntent;
let hoverDrawn;
let hoverRunning = false;
let hoveredId;
let clickVersion = 0;

const report = (error) => console.error('Condition Rings', error);

function desiredMarkers() {
  const desired = new Map();
  for (const token of tokens) {
    const statuses = statusesOf(token);
    if (!token.visible || !statuses.length || !token.grid.dpi) continue;
    const circle = tokenCircle(token, sceneDpi);
    const positions = ringLayout(circle, statuses.length);
    statuses.forEach((status, index) => {
      const id = `${namespace}/${token.id}/${status.id}`;
      desired.set(id, {
        id,
        status,
        token: token.id,
        position: positions[index],
        size: circle.size,
        sceneDpi,
        zIndex: token.zIndex,
        disableHit: !inspecting,
      });
    });
  }
  return desired;
}

function markerItem(marker) {
  const condition = byId.get(marker.status.id);
  return buildImage({
    width: BADGE_PIXELS, height: BADGE_PIXELS, mime: 'image/png', url: badgeImageUrl(marker.status),
  }, {
    offset: { x: BADGE_PIXELS / 2, y: BADGE_PIXELS / 2 },
    dpi: marker.sceneDpi * BADGE_PIXELS / marker.size,
  })
    .id(marker.id)
    .name(condition.name)
    .description(`${condition.thai} · ${condition.summary}`)
    .position(marker.position)
    .layer('ATTACHMENT')
    .zIndex(marker.zIndex)
    .attachedTo(marker.token)
    .disableAttachmentBehavior(['ROTATION', 'SCALE', 'LOCKED', 'COPY'])
    .locked(true)
    .disableAutoZIndex(true)
    .disableHit(marker.disableHit)
    .metadata({ [MARKER_KEY]: true })
    .build();
}

function sameMarker(previous, next) {
  return previous.position.x === next.position.x && previous.position.y === next.position.y &&
    previous.size === next.size && previous.sceneDpi === next.sceneDpi && previous.zIndex === next.zIndex &&
    previous.status.level === next.status.level && previous.disableHit === next.disableHit;
}

function renderSoon() {
  requested = true;
  if (rendering || !ready) return;
  void renderMarkers();
}

async function renderMarkers() {
  rendering = true;
  try {
    while (requested && ready) {
      requested = false;
      const version = sceneVersion;
      const desired = desiredMarkers();
      const removed = [...markers.keys()].filter((id) => !desired.has(id));
      const updated = [];
      const added = [];
      for (const [id, next] of desired) {
        const prior = markers.get(id);
        if (!prior) added.push(next);
        else if (!sameMarker(prior, next)) updated.push(next);
      }

      if (removed.length) await OBR.scene.local.deleteItems(removed);
      if (version !== sceneVersion) continue;
      removed.forEach((id) => markers.delete(id));
      if (updated.length) {
        const items = new Map(updated.map((marker) => [marker.id, markerItem(marker)]));
        await OBR.scene.local.updateItems([...items.keys()], (drafts) => {
          for (const draft of drafts) {
            const next = items.get(draft.id);
            draft.position = next.position;
            draft.image = next.image;
            draft.grid = next.grid;
            draft.zIndex = next.zIndex;
            draft.disableHit = next.disableHit;
          }
        });
      }
      if (version !== sceneVersion) continue;
      updated.forEach((marker) => markers.set(marker.id, marker));
      if (added.length) await OBR.scene.local.addItems(added.map(markerItem));
      if (version !== sceneVersion) continue;
      added.forEach((marker) => markers.set(marker.id, marker));

      if (hoveredId && !markers.has(hoveredId)) setHover(undefined);
    }
  } catch (error) {
    report(error);
  } finally {
    rendering = false;
    if (requested && ready) renderSoon();
  }
}

function receiveItems(items) {
  itemsRevision++;
  tokens = items.filter(isToken);
  renderSoon();
}

async function loadScene(active) {
  const version = ++sceneVersion;
  const revision = itemsRevision;
  ready = false;
  clickVersion++;
  setHover(undefined);
  markers = new Map();
  hoverDrawn = undefined;
  tokens = [];
  if (!active) return;

  const [dpi, items, local] = await Promise.all([
    OBR.scene.grid.getDpi(), OBR.scene.items.getItems(), OBR.scene.local.getItems(),
  ]);
  if (version !== sceneVersion) return;
  const leftovers = local.filter((item) => item.metadata[MARKER_KEY] || item.id === HOVER);
  if (leftovers.length) await OBR.scene.local.deleteItems(leftovers.map((item) => item.id));
  if (version !== sceneVersion) return;
  sceneDpi = dpi;
  ready = true;
  if (itemsRevision === revision) receiveItems(items);
  else renderSoon();
}

function markerTarget(event) {
  if (!ready || !inspecting || !event.target?.metadata[MARKER_KEY]) return undefined;
  const marker = markers.get(event.target.id);
  if (!marker) return undefined;
  const token = tokens.find((item) => item.id === marker.token);
  const status = statusesOf(token).find(({ id }) => id === marker.status.id);
  if (!token?.visible || !status) return undefined;
  return { ...marker, position: event.target.position, status };
}

function setHover(marker) {
  hoveredId = marker?.id;
  hoverIntent = marker;
  if (!hoverRunning) void drawHover();
}

async function drawHover() {
  hoverRunning = true;
  try {
    while (ready && hoverIntent?.id !== hoverDrawn) {
      const version = sceneVersion;
      const marker = hoverIntent;
      if (hoverDrawn) {
        await OBR.scene.local.deleteItems([HOVER]);
        hoverDrawn = undefined;
      }
      if (version !== sceneVersion || marker !== hoverIntent) continue;
      if (!marker) break;

      const condition = byId.get(marker.status.id);
      const level = marker.status.level ? ` ${marker.status.level}` : '';
      const label = buildLabel()
        .id(HOVER)
        .layer('ATTACHMENT')
        .zIndex(Number.MAX_SAFE_INTEGER)
        .disableAutoZIndex(true)
        .disableHit(true)
        .locked(true)
        .position({ x: marker.position.x, y: marker.position.y - marker.size / 2 - 8 })
        .plainText(`${condition.name}${level} · ${condition.summary}`)
        .fontSize(16)
        .fontWeight(600)
        .padding(8)
        .backgroundColor('#151d2c')
        .fillColor('#eff6ff')
        .build();
      await OBR.scene.local.addItems([label]);
      if (version === sceneVersion) hoverDrawn = marker.id;
    }
  } catch (error) {
    report(error);
  } finally {
    hoverRunning = false;
  }
}

async function inspectMarker(marker) {
  const request = ++clickVersion;
  setHover(undefined);
  if (!marker) {
    await OBR.popover.close(DETAIL);
    return;
  }
  const point = await OBR.viewport.transformPoint(marker.position);
  if (request !== clickVersion || !ready || !inspecting) return;
  const params = new URLSearchParams({ token: marker.token, condition: marker.status.id });
  await OBR.popover.open({
    id: DETAIL,
    url: `/detail.html?${params}`,
    width: 350,
    height: 390,
    anchorReference: 'POSITION',
    anchorPosition: { left: point.x + 16, top: point.y },
    transformOrigin: { horizontal: 'LEFT', vertical: 'TOP' },
  });
}

function setInspecting(active) {
  if (active === inspecting) return;
  inspecting = active;
  renderSoon();
  if (!active) {
    clickVersion++;
    setHover(undefined);
    void OBR.popover.close(DETAIL).catch(report);
  }
}

async function register() {
  await OBR.tool.createMode({
    id: MODE,
    icons: [{ icon, label: 'ตรวจสถานะ', filter: { activeTools: [TOOL] } }],
    cursors: [{ cursor: 'pointer', filter: { target: [{ key: ['metadata', MARKER_KEY], value: true }] } }],
    preventDrag: { target: [{ key: ['metadata', MARKER_KEY], value: true }] },
    onActivate: () => setInspecting(true),
    onDeactivate: () => setInspecting(false),
    onToolMove: (_, event) => {
      const marker = markerTarget(event);
      if (marker?.id !== hoveredId) setHover(marker);
    },
    onToolClick: (_, event) => { void inspectMarker(markerTarget(event)).catch(report); },
    onToolDragStart: () => setHover(undefined),
  });
  await OBR.tool.create({ id: TOOL, icons: [{ icon, label: 'Condition Rings · ตรวจสถานะ' }], defaultMode: MODE });
  OBR.tool.onToolChange((active) => setInspecting(active === TOOL));
  await OBR.contextMenu.create({
    id: `${namespace}/menu`,
    icons: ['CHARACTER', 'MOUNT'].map((layer) => ({
      icon,
      label: 'Condition Rings · สถานะ',
      filter: { min: 1, max: 1, every: [{ key: 'layer', value: layer }, { key: 'type', value: 'IMAGE' }] },
    })),
    onClick: (context, elementId) => {
      const item = context.items.find(isToken);
      if (!item) return;
      const params = new URLSearchParams({ token: item.id });
      void OBR.popover.open({ id: PANEL, url: `/index.html?${params}`, width: 412, height: 620, anchorElementId: elementId }).catch(report);
    },
  });

  OBR.scene.items.onChange(receiveItems);
  OBR.scene.onReadyChange((active) => void loadScene(active).catch(report));
  OBR.scene.grid.onChange((grid) => {
    if (grid.dpi && grid.dpi !== sceneDpi) {
      sceneDpi = grid.dpi;
      renderSoon();
    }
  });
  await loadScene(await OBR.scene.isReady());
}

OBR.onReady(() => void register().catch(report));
