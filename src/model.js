import { byId } from './conditions.js';

export const namespace = 'app.condition-rings';
export const STATUS_KEY = `${namespace}/statuses`;
export const MARKER_KEY = `${namespace}/marker`;
export const TOOL = `${namespace}/inspect`;
export const MODE = `${TOOL}/pointer`;
export const PANEL = `${namespace}/panel`;
export const DETAIL = `${namespace}/detail`;

export function isToken(item) {
  return item?.type === 'IMAGE' && ['CHARACTER', 'MOUNT'].includes(item.layer);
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
  const statuses = statusesOf(item);
  const index = statuses.findIndex((entry) => entry.id === id);
  if (enabled) {
    const status = id === 'exhaustion' ? { id, level } : { id };
    if (index < 0) statuses.push(status);
    else statuses[index] = status;
  } else if (index >= 0) {
    statuses.splice(index, 1);
  }

  if (statuses.length) item.metadata[STATUS_KEY] = statuses;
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
    size: Math.min(42, Math.max(16, Math.min(drawnWidth, drawnHeight) * 0.27)),
  };
}

export function ringLayout({ x, y, radius, size }, count, gap = 4) {
  const step = count > 4 ? 2 * Math.PI / count : Math.PI / 4;
  const start = -Math.PI / 2 - (count <= 4 ? step * (count - 1) / 2 : 0);
  const fittingRadius = count > 1 ? (size + gap) / (2 * Math.sin(step / 2)) : 0;
  const distance = Math.max(radius + size / 2 + gap, fittingRadius);

  return Array.from({ length: count }, (_, index) => {
    const angle = start + step * index;
    return { x: x + Math.cos(angle) * distance, y: y + Math.sin(angle) * distance };
  });
}
