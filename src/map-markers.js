import { buildImage } from '@owlbear-rodeo/sdk';
import { byId, mapBadgeImageUrl } from './conditions.js';
import { MARKER_KEY, MARKER_CONDITION_KEY, statusesOf, tokenCircle, ringLayout } from './model.js';

const BADGE_PIXELS = 384;

export function tokenMarkers(token, sceneDpi) {
  const statuses = statusesOf(token);
  if (!statuses.length || !token.grid.dpi) return [];
  const circle = tokenCircle(token, sceneDpi);
  if (!circle.size) return [];
  const positions = ringLayout(circle, statuses.length);
  return statuses.map((status, index) => ({
    status, token: token.id, position: positions[index], size: circle.size,
    sceneDpi, zIndex: token.zIndex, visible: token.visible,
  }));
}

function markerText({ id }) {
  const { name, thai, summary } = byId.get(id);
  return { name, description: `${thai} · ${summary}` };
}

export async function markerItem(marker) {
  const { name, description } = markerText(marker.status);
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode(JSON.stringify([marker.token, marker.status.id]))));
  // A deterministic UUIDv8 makes concurrent writes refer to one scene item.
  bytes[6] = (bytes[6] & 15) | 128;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes.subarray(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const id = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  return buildImage({
    width: BADGE_PIXELS, height: BADGE_PIXELS, mime: 'image/png', url: mapBadgeImageUrl(marker.status),
  }, {
    offset: { x: BADGE_PIXELS / 2, y: BADGE_PIXELS / 2 },
    dpi: marker.sceneDpi * BADGE_PIXELS / marker.size,
  })
    .id(id)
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

export function markerChanges(item, marker) {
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
