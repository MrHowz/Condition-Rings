import { effectId } from './constants.js';
import { tintMarker } from './poison-tint.js';

// Local-only dark ash silhouette beneath the red DEATH stamp. Uses a vector
// path (matching Poisoned and Frightened) instead of a base64 data: URL so
// Owlbear Rodeo never rejects local image payloads.
export const DEAD_PORTRAIT_ID = effectId('dead/portrait');
export const DEAD_SHADE_COLOR = '#14161a';
export const DEAD_SHADE_OPACITY = 0.48;

export function deadPortraitMarker(token, dpi, commands) {
  if (!Array.isArray(commands) || !commands.length) return null;
  const base = tintMarker(token, dpi, commands);
  const zIndex = Number.isFinite(token.zIndex) ? token.zIndex : 0;
  return {
    ...base,
    status: { id: DEAD_PORTRAIT_ID },
    effect: { id: 'dead', intro: false },
    tintName: 'Dead · Shade',
    color: DEAD_SHADE_COLOR,
    opacity: DEAD_SHADE_OPACITY,
    zIndex: zIndex + 0.5,
  };
}
