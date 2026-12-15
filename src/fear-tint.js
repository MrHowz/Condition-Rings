import { effectId } from './constants.js';
import { tintMarker } from './poison-tint.js';

const pallor = effectId('frightened/pallor');
const shadow = effectId('frightened/gradient');
// Recognize the retired paths so the next local reconciliation removes them.
export const FEAR_TINT_IDS = new Set([pallor, ...Array.from({length:5}, (_,i) => effectId('frightened/shade-' + i))]);

const pixels = 768;

function depthAt(x) {
  return (238 + 117 * Math.abs(2*x-1) ** 1.6 + 3 * Math.sin(x*30)) / 584;
}

export function shadowAlpha(x, y, depth = depthAt(x)) {
  const t = Math.min(1, Math.max(0, y / depth));
  const smooth = t*t*(3-2*t);
  return .82 * (1 - smooth*smooth);
}

// Load from the same origin as the sweat animation. This remains available
// for videos, unreadable portraits and while a contour is being decoded.
export const shadowImage = {
  width:pixels, height:pixels, mime:'image/png', url:'/effects/frightened-shadow.png?v=1',
};

export function fearMarkers(token, dpi, commands) {
  const base = tintMarker(token, dpi, commands);
  const size = Math.max(Math.abs(base.scale.x),Math.abs(base.scale.y));
  if (!size) return [];
  const zIndex = Number.isFinite(token.zIndex) ? token.zIndex : 0;
  const layers = [];
  if (commands) layers.push({
    ...base, status:{id:pallor}, tintName:'Frightened · Pallor',
    color:'#c4cfdf', opacity:.15, zIndex:zIndex+3,
  });
  layers.push({
    status:{id:shadow}, token:token.id, position:base.position, rotation:base.rotation,
    visible:base.visible, zIndex:zIndex+4, sceneDpi:dpi, size:size*256,
    scale:{x:base.scale.x/size,y:base.scale.y/size},
    gradient:shadowImage,
    effect:{id:'frightened',intro:false},
  });
  return layers;
}
