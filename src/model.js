import { defaults as iconDefaults } from './room-icons.js';
import { byId } from './conditions.js';
import {
  DETAIL, EFFECT_KEY, MARKER_CONDITION_KEY, MARKER_KEY, ORBIT_KEY, PANEL,
  PREFS_CHANNEL, PREFS_STORAGE_KEY, QUICK_BUTTON, STATUS_KEY, effectId, namespace,
} from './constants.js';

export {
  DETAIL, EFFECT_KEY, MARKER_CONDITION_KEY, MARKER_KEY, ORBIT_KEY, PANEL,
  PREFS_CHANNEL, PREFS_STORAGE_KEY, QUICK_BUTTON, STATUS_KEY, effectId, namespace,
};

export function isToken(item) {
  return item?.type === 'IMAGE' && ['CHARACTER', 'MOUNT'].includes(item.layer);
}

// The extension edits its own status metadata. Owlbear validates each write
// under the originating account. Never expose a GM's hidden token to players.
export function canEditToken(token, player) {
  return isToken(token) && (player?.role === 'GM' || (player?.role === 'PLAYER' && Boolean(token.visible)));
}

export function statusesOf(item) {
  const data = item?.metadata?.[STATUS_KEY];
  if (!Array.isArray(data)) return [];
  const unique = new Map();
  for (const entry of data) {
    if (!byId.has(entry?.id)) continue;
    const level = Number.isInteger(entry.level) ? Math.max(1, Math.min(6, entry.level)) : 1;
    unique.set(entry.id, entry.id === 'exhaustion' ? { id: entry.id, level } : { id: entry.id });
  }
  return [...unique.values()];
}

export function writeStatus(item, id, enabled, level = 1) {
  if (!item?.metadata || !byId.has(id)) return;
  const statuses = statusesOf(item);
  const index = statuses.findIndex((entry) => entry.id === id);
  const remaining = statuses.filter((entry) => entry.id !== id);
  if (enabled) {
    const status = id === 'exhaustion'
      ? { id, level: Number.isInteger(level) ? Math.max(1, Math.min(6, level)) : 1 }
      : { id };
    remaining.splice(index < 0 ? remaining.length : index, 0, status);
  }

  if (remaining.length) item.metadata[STATUS_KEY] = remaining;
  else delete item.metadata[STATUS_KEY];
}

export function restoreStatuses(item, statuses) {
  if (!item?.metadata) return;
  const clean = [];
  const seen = new Set();
  for (const entry of Array.isArray(statuses) ? statuses : []) {
    if (!byId.has(entry?.id) || seen.has(entry.id)) continue;
    seen.add(entry.id);
    const level = Number.isInteger(entry.level) ? Math.max(1, Math.min(6, entry.level)) : 1;
    clean.push(entry.id === 'exhaustion' ? { id: entry.id, level } : { id: entry.id });
  }
  if (clean.length) item.metadata[STATUS_KEY] = clean;
  else delete item.metadata[STATUS_KEY];
}

export function clearStatuses(item) {
  if (item?.metadata) delete item.metadata[STATUS_KEY];
}

export function tokenCircle(item, sceneDpi) {
  const dpi = item?.grid?.dpi;
  const sx = item?.scale?.x;
  const sy = item?.scale?.y;
  const imgW = item?.image?.width;
  const imgH = item?.image?.height;
  const offX = Number.isFinite(item?.grid?.offset?.x) ? item.grid.offset.x : 0;
  const offY = Number.isFinite(item?.grid?.offset?.y) ? item.grid.offset.y : 0;
  const posX = Number.isFinite(item?.position?.x) ? item.position.x : 0;
  const posY = Number.isFinite(item?.position?.y) ? item.position.y : 0;
  const rot = Number.isFinite(item?.rotation) ? item.rotation : 0;

  if (!Number.isFinite(sceneDpi) || sceneDpi <= 0 || !Number.isFinite(dpi) || dpi <= 0
    || !Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(imgW) || !Number.isFinite(imgH)) {
    return { x: posX, y: posY, radius: 0, width: 0, height: 0, rotation: 0, size: 0 };
  }

  const ratio = sceneDpi / dpi;
  const drawnWidth = imgW * ratio * Math.abs(sx);
  const drawnHeight = imgH * ratio * Math.abs(sy);
  if (!Number.isFinite(drawnWidth) || !Number.isFinite(drawnHeight) || drawnWidth <= 0 || drawnHeight <= 0) {
    return { x: posX, y: posY, radius: 0, width: 0, height: 0, rotation: 0, size: 0 };
  }

  const centerX = (imgW / 2 - offX) * ratio * sx;
  const centerY = (imgH / 2 - offY) * ratio * sy;
  const radians = rot * Math.PI / 180;
  return {
    x: posX + centerX * Math.cos(radians) - centerY * Math.sin(radians),
    y: posY + centerX * Math.sin(radians) + centerY * Math.cos(radians),
    radius: Math.max(drawnWidth, drawnHeight) / 2,
    width: drawnWidth,
    height: drawnHeight,
    rotation: radians,
    size: Math.min(drawnWidth, drawnHeight) * 0.19,
  };
}

export function ringLayout({ x, y, width, height, size, rotation = 0 }, count, layout = iconDefaults) {
  // Visible art covers 86% of the canvas. Gap and clearance scale with
  // the badge, while the angle is measured clockwise from twelve o'clock.
  const chord = size * ((86 + layout.gap) / 100);
  const edgeClearance = size * (0.5 + layout.distance / 100);
  // Preserve the original 22-slot radius while adjusting the gap, so
  // changing only the gap does not nudge the first badge inwards.
  const originalRadius = layout.size === iconDefaults.size && layout.distance === iconDefaults.distance && count > 1
    ? size * 0.91 / (2 * Math.sin(Math.PI / 22)) : 0;
  const diameter = Math.max(Math.min(width, height) + 2 * edgeClearance, 2 * originalRadius);
  const step = Math.min(2 * Math.PI / Math.max(1, count),
    2 * Math.asin(Math.min(1, chord / diameter)));
  const start = (layout.start - 90) * Math.PI / 180;
  const fittingRadius = count > 1 ? chord / (2 * Math.sin(step / 2)) : 0;
  const radiusX = Math.max(width / 2 + edgeClearance, fittingRadius);
  const radiusY = Math.max(height / 2 + edgeClearance, fittingRadius);
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);

  return Array.from({ length: count }, (_, index) => {
    const angle = start - step * index;
    const dx = Math.cos(angle) * radiusX;
    const dy = Math.sin(angle) * radiusY;
    return { x: x + dx * cos - dy * sin, y: y + dx * sin + dy * cos };
  });
}

export function detailPlacement(point, radius, width, height) {
  const margin = 8;
  const separation = radius + 10;
  const cardWidth = Math.min(350, width - margin * 2);
  let cardHeight = Math.min(390, height - margin * 2);
  const clamp = (position, extent, size) => Math.max(margin, Math.min(position, extent - size - margin));
  const right = width - point.x - separation - margin;
  const left = point.x - separation - margin;

  if (Math.max(right, left) >= cardWidth) {
    const top = Math.max(margin, point.y - 16);
    const bottom = Math.min(height - margin, point.y + 16);
    const openDown = height - margin - top >= cardHeight || height - margin - top >= bottom - margin;
    const preferredLeft = right >= cardWidth ? point.x + separation : point.x - separation - cardWidth;
    return {
      width: cardWidth, height: cardHeight,
      anchorPosition: {
        left: clamp(preferredLeft, width, cardWidth),
        top: openDown ? clamp(top, height, cardHeight) : clamp(bottom - cardHeight, height, cardHeight) + cardHeight,
      },
      transformOrigin: { horizontal: 'LEFT', vertical: openDown ? 'TOP' : 'BOTTOM' },
    };
  }

  const below = height - point.y - separation - margin;
  const above = point.y - separation - margin;
  const openBelow = below >= above;
  const verticalSpace = Math.max(above, below);
  if (verticalSpace >= 96) cardHeight = Math.min(cardHeight, verticalSpace);
  return {
    width: cardWidth, height: cardHeight,
    anchorPosition: {
      left: clamp(point.x - cardWidth / 2, width, cardWidth),
      top: openBelow ? clamp(point.y + separation, height, cardHeight) : clamp(point.y - separation - cardHeight, height, cardHeight) + cardHeight,
    },
    transformOrigin: { horizontal: 'LEFT', vertical: openBelow ? 'TOP' : 'BOTTOM' },
  };
}
