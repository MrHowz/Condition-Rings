import { namespace } from './constants.js';

export const ICON_CHANNEL = namespace + '/personal-icons';
export const defaults = Object.freeze({ size: 19, gap: 5, distance: 6, start: 315 });
export const ranges = {
  size: [12, 36], gap: [0, 60], distance: [0, 100],
};
export const directions = ['บน', 'ขวาบน', 'ขวา', 'ขวาล่าง', 'ล่าง', 'ซ้ายล่าง', 'ซ้าย', 'ซ้ายบน'];

export function iconSettings(input) {
  const result = { ...defaults };
  for (const [key, [low, high]] of Object.entries(ranges)) {
    const value = input?.[key];
    if (Number.isFinite(value)) result[key] = Math.max(low, Math.min(high, Math.round(value)));
  }
  const angle = input?.start;
  if (Number.isInteger(angle) && angle >= 0 && angle < 360 && angle % 45 === 0) result.start = angle;
  return result;
}

export function sameLayout(a, b) {
  return Object.keys(defaults).every(key => a?.[key] === b?.[key]);
}

export function iconKey(playerId) {
  return ICON_CHANNEL + '/' + playerId;
}

export function readIconsState(playerId, storage) {
  try {
    const store = storage === undefined ? globalThis.localStorage : storage;
    if (!store) return { layout: { ...defaults }, readable: false, stored: false };
    const raw = store.getItem(iconKey(playerId));
    if (!raw) return { layout: { ...defaults }, readable: true, stored: false };
    return { layout: iconSettings(JSON.parse(raw)), readable: true, stored: true };
  } catch {
    return { layout: { ...defaults }, readable: false, stored: false };
  }
}

export function readIcons(playerId, storage) {
  return readIconsState(playerId, storage).layout;
}

export function saveIcons(playerId, draft, storage) {
  const layout = iconSettings(draft);
  try {
    const store = storage === undefined ? globalThis.localStorage : storage;
    store.setItem(iconKey(playerId), JSON.stringify(layout));
    return { layout, persisted: true };
  } catch {
    return { layout, persisted: false };
  }
}
