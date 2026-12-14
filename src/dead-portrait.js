import { effectId } from './constants.js';
import { tokenCircle } from './model.js';

// Local-only portrait. Keep the stamp and other attachment colors untouched.
export const deadFilter = 'grayscale(1) brightness(0.78)';
const MAX_PORTRAIT_DIM = 512;

export async function readDeadPortrait(url) {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.referrerPolicy = 'no-referrer';
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  const ratio = Math.min(1, MAX_PORTRAIT_DIM / Math.max(image.naturalWidth, image.naturalHeight));
  const width = canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
  const height = canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
  const ctx = canvas.getContext('2d');
  ctx.filter = deadFilter;
  ctx.drawImage(image, 0, 0, width, height);
  const data = canvas.toDataURL('image/webp', .82);
  return { width, height, url: data, mime: data.startsWith('data:image/webp') ? 'image/webp' : 'image/png' };
}

export function deadPortraitMarker(token, dpi, portrait) {
  const circle = tokenCircle(token, dpi);
  return {
    status: { id: effectId('dead/portrait') }, effect: { id: 'dead', intro: false },
    token: token.id, position: { x: circle.x, y: circle.y }, rotation: token.rotation ?? 0,
    sceneDpi: dpi, size: circle.width, visible: token.visible, zIndex: token.zIndex + .5,
    scale: { x: Math.sign(token.scale.x),
      y: Math.sign(token.scale.y) * circle.height * portrait.width / (circle.width * portrait.height) },
    gradient: portrait,
  };
}
