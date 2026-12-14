import { namespace } from './constants.js';

export const ICON_KEY = namespace + '/room-icons';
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

// An event received during the initial read takes precedence over its snapshot.
export async function watchRoomIcons(room, receive) {
  let current;
  const update = metadata => {
    const layout = iconSettings(metadata?.[ICON_KEY]);
    if (sameLayout(current, layout)) return;
    current = layout;
    receive(layout);
  };
  room.onMetadataChange(update);
  const retries = [0, 300, 1200];
  for (const delay of retries) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    if (current) return;
    let snapshot;
    try {
      snapshot = await room.getMetadata();
    } catch (error) {
      if (current) return;
      if (delay === retries.at(-1)) throw error;
      continue;
    }
    if (!current) update(snapshot);
    return;
  }
}

export async function saveRoomIcons(obr, roomId, expected, draft) {
  const [metadata, role] = await Promise.all([obr.room.getMetadata(), obr.player.getRole()]);
  if (role !== 'GM' || obr.room.id !== roomId) throw new Error('Access changed');
  const current = iconSettings(metadata?.[ICON_KEY]);
  if (!sameLayout(expected, current)) return { conflict: true, layout: current };
  const layout = iconSettings(draft);
  await obr.room.setMetadata({ [ICON_KEY]: layout });
  return { conflict: false, layout };
}
