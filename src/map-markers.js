import { buildImage } from '@owlbear-rodeo/sdk';
import { byId, mapBadgeImageUrl } from './conditions.js';
import { MARKER_KEY, MARKER_CONDITION_KEY } from './constants.js';
import { EFFECT_KEY, ORBIT_KEY, effectId, sceneMarkers, tokenMarkers, effectMarkers } from './marker-layout.js';
import { statusEffects } from './status-effects.js';

const BADGE_PIXELS = 384;
const ATTACHMENT_BEHAVIOR = ['ROTATION', 'SCALE', 'LOCKED', 'COPY'];
export { EFFECT_KEY, ORBIT_KEY, effectId, sceneMarkers, tokenMarkers, effectMarkers };

function fallbackHashBytes(text) {
  const encoded = new TextEncoder().encode(text);
  const seeds = [0x811c9dc5, 0x9e3779b1, 0x85ebca77, 0xc2b2ae3d];
  const bytes = new Uint8Array(16);
  const view = new DataView(bytes.buffer);
  for (let lane = 0; lane < 4; lane++) {
    let hash = seeds[lane] >>> 0;
    for (let i = 0; i < encoded.length; i++) {
      hash ^= encoded[i] ^ ((i + lane) & 0xff);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    hash ^= hash >>> 16;
    hash = Math.imul(hash, 0x7feb352d) >>> 0;
    hash ^= hash >>> 15;
    view.setUint32(lane * 4, hash >>> 0, false);
  }
  return bytes;
}

async function deterministicId(tokenId, statusId) {
  const payload = JSON.stringify([tokenId, statusId]);
  let bytes;
  if (globalThis.crypto?.subtle?.digest) {
    bytes = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload)));
  } else {
    bytes = fallbackHashBytes(payload);
  }
  // A deterministic UUIDv8 makes concurrent writes refer to one scene item.
  bytes[6] = (bytes[6] & 15) | 128;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes.subarray(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function markerText({ status, effect }) {
  const entry = byId.get(effect?.id ?? status.id);
  const name = entry?.name ?? status.id;
  const thai = entry?.thai ?? '';
  const summary = entry?.summary ?? '';
  return { name: effect ? `${name} · Effect` : name, description: `${thai} · ${summary}` };
}

function markerImage({ status, effect }) {
  const art = effect && statusEffects.get(effect.id);
  let src;
  if (art) {
    if (effect.staticOnly) src = art.static ?? art.resting;
    else if (effect.intro && art.intro) src = art.intro;
    else src = art.resting;
  }
  const url = art ? new URL(src, window.location.origin) : new URL(mapBadgeImageUrl(status));
  const pixels = art?.pixels ?? BADGE_PIXELS;
  return {
    width: pixels,
    height: pixels,
    mime: url.pathname.endsWith('.webm') ? 'video/webm' : 'image/png',
    url: url.href,
  };
}

function markerGrid(image, marker) {
  return {
    offset: { x: image.width / 2, y: image.height / 2 },
    dpi: marker.sceneDpi * image.width / marker.size,
  };
}

export async function markerItem(marker) {
  const { name, description } = markerText(marker);
  const id = await deterministicId(marker.token, marker.status.id);
  const image = markerImage(marker);
  return buildImage(image, markerGrid(image, marker))
    .id(id)
    .name(name)
    .description(description)
    .position(marker.position)
    .layer('ATTACHMENT')
    .zIndex(marker.zIndex)
    .attachedTo(marker.token)
    .disableAttachmentBehavior([...ATTACHMENT_BEHAVIOR])
    .visible(marker.visible)
    .locked(true)
    .disableAutoZIndex(true)
    .disableHit(Boolean(marker.effect))
    .metadata({ [marker.effect ? EFFECT_KEY : MARKER_KEY]: true, [MARKER_CONDITION_KEY]: marker.status.id })
    .build();
}

export function markerChanges(item, marker) {
  const changes = {};
  const { name, description } = markerText(marker);
  if (item.name !== name) changes.name = name;
  if (item.description !== description) changes.description = description;
  if (item.attachedTo !== marker.token) changes.attachedTo = marker.token;
  if (Math.hypot((item.position?.x ?? 0) - marker.position.x, (item.position?.y ?? 0) - marker.position.y) > 0.01) {
    changes.position = marker.position;
  }
  const image = markerImage(marker);
  if (item.image?.url !== image.url || item.image?.mime !== image.mime
    || item.image?.width !== image.width || item.image?.height !== image.height) {
    changes.image = { ...item.image, ...image };
  }
  const grid = markerGrid(image, marker);
  if (Math.abs((item.grid?.dpi ?? 0) - grid.dpi) > 0.01
    || item.grid?.offset?.x !== grid.offset.x || item.grid?.offset?.y !== grid.offset.y) {
    changes.grid = { ...item.grid, ...grid };
  }
  if (item.zIndex !== marker.zIndex) changes.zIndex = marker.zIndex;
  if (item.visible !== marker.visible) changes.visible = marker.visible;
  if (!item.locked) changes.locked = true;
  if (item.rotation !== 0) changes.rotation = 0;
  if (item.scale?.x !== 1 || item.scale?.y !== 1) changes.scale = { x: 1, y: 1 };
  const hitDisabled = Boolean(marker.effect);
  if (Boolean(item.disableHit) !== hitDisabled) changes.disableHit = hitDisabled;
  if (!item.disableAutoZIndex) changes.disableAutoZIndex = true;
  const behavior = Array.isArray(item.disableAttachmentBehavior) ? item.disableAttachmentBehavior : [];
  if (ATTACHMENT_BEHAVIOR.some((flag) => !behavior.includes(flag))) {
    changes.disableAttachmentBehavior = [...ATTACHMENT_BEHAVIOR];
  }
  return changes;
}
