import { byId } from './conditions.js';

export const namespace = 'app.condition-rings';
export const STATUS_KEY = `${namespace}/statuses`;
export const MARKER_KEY = `${namespace}/marker`;
export const MARKER_CONDITION_KEY = `${namespace}/marker-condition`;
export const PANEL = `${namespace}/panel`;
export const DETAIL = `${namespace}/detail`;
export const QUICK_BUTTON = `${namespace}/quick-button`;

export function isToken(item) {
  return item?.type === 'IMAGE' && ['CHARACTER', 'MOUNT'].includes(item.layer);
}

export function canEditToken(token, player, permissions) {
  if (!isToken(token)) return false;
  if (player?.role === 'GM') return true;
  if (player?.role !== 'PLAYER' || !token.visible || !permissions.includes(`${token.layer}_UPDATE`)) return false;
  return token.layer !== 'CHARACTER' || !permissions.includes('CHARACTER_OWNER_ONLY')
    || token.createdUserId === player.id;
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
  if (!byId.has(id)) return;
  const stored = item.metadata[STATUS_KEY];
  const statuses = Array.isArray(stored) ? [...stored] : [];
  const index = statuses.findIndex((entry) => entry?.id === id);
  const remaining = statuses.filter((entry) => entry?.id !== id);
  if (enabled) {
    const status = { ...statuses[index], id };
    if (id === 'exhaustion') status.level = Number.isInteger(level) ? Math.max(1, Math.min(6, level)) : 1;
    remaining.splice(index < 0 ? remaining.length : index, 0, status);
  }

  if (remaining.length) item.metadata[STATUS_KEY] = remaining;
  else delete item.metadata[STATUS_KEY];
}

export function tokenCircle(item, sceneDpi) {
  const ratio = sceneDpi / item.grid.dpi;
  const drawnWidth = item.image.width * ratio * Math.abs(item.scale.x);
  const drawnHeight = item.image.height * ratio * Math.abs(item.scale.y);
  const centerX = (item.image.width / 2 - item.grid.offset.x) * ratio * item.scale.x;
  const centerY = (item.image.height / 2 - item.grid.offset.y) * ratio * item.scale.y;
  const radians = item.rotation * Math.PI / 180;
  return {
    x: item.position.x + centerX * Math.cos(radians) - centerY * Math.sin(radians),
    y: item.position.y + centerX * Math.sin(radians) + centerY * Math.cos(radians),
    radius: Math.max(drawnWidth, drawnHeight) / 2,
    width: drawnWidth,
    height: drawnHeight,
    rotation: radians,
    size: drawnWidth * 0.19,
  };
}

export function ringLayout({ x, y, width, height, size, rotation = 0 }, count) {
  const step = 2 * Math.PI / Math.max(22, count);
  const start = -3 * Math.PI / 4;
  // Visible artwork fits inside 86% of the transparent badge canvas.
  const fittingRadius = count > 1 ? (size * 0.91) / (2 * Math.sin(step / 2)) : 0;
  const edgeClearance = size / 2 + size * 0.06;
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
    return {
      width: cardWidth, height: cardHeight,
      anchorPosition: {
        left: right >= cardWidth ? point.x + separation : point.x - separation - cardWidth,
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
