import { effectId } from './constants.js';
import { tokenCircle } from './model.js';
import { loadImage } from './poison-tint.js';

// Local-only portrait. Keep the stamp and other attachment colors untouched.
export const deadFilter = 'grayscale(1) brightness(0.78)';
const DEAD_BRIGHTNESS = 0.78;
const MAX_PORTRAIT_DIM = 512;
const PNG_FALLBACK_DIM = 256;

function supportsCanvasFilter(ctx) {
  if (!('filter' in ctx)) return false;
  const previous = ctx.filter;
  ctx.filter = deadFilter;
  const supported = ctx.filter === deadFilter;
  ctx.filter = previous ?? 'none';
  return supported;
}

function applyDeadFilterPixels(ctx, width, height) {
  const imageData = ctx.getImageData(0, 0, width, height);
  const d = imageData.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const gray = Math.min(255, Math.round((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) * DEAD_BRIGHTNESS));
    d[i] = d[i + 1] = d[i + 2] = gray;
  }
  ctx.putImageData(imageData, 0, 0);
}

function renderDeadCanvas(canvas, image, maxDim) {
  const ratio = Math.min(1, maxDim / Math.max(image.naturalWidth, image.naturalHeight));
  const width = canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
  const height = canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  if (supportsCanvasFilter(ctx)) {
    ctx.filter = deadFilter;
    ctx.drawImage(image, 0, 0, width, height);
  } else {
    ctx.drawImage(image, 0, 0, width, height);
    applyDeadFilterPixels(ctx, width, height);
  }
  return { width, height };
}

export async function readDeadPortrait(url, signal) {
  const image = await loadImage(url, signal);
  if (!image) return null;
  if (!image.naturalWidth || !image.naturalHeight) return null;
  const canvas = document.createElement('canvas');
  try {
    let dims = renderDeadCanvas(canvas, image, MAX_PORTRAIT_DIM);
    if (!dims || signal?.aborted) return null;
    let data = canvas.toDataURL('image/webp', .82);
    const mime = data.startsWith('data:image/webp') ? 'image/webp' : 'image/png';
    if (mime === 'image/png' && Math.max(dims.width, dims.height) > PNG_FALLBACK_DIM) {
      if (signal?.aborted) return null;
      dims = renderDeadCanvas(canvas, image, PNG_FALLBACK_DIM);
      if (!dims || signal?.aborted) return null;
      data = canvas.toDataURL('image/png');
    }
    return { width: dims.width, height: dims.height, url: data, mime };
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export function deadPortraitMarker(token, dpi, portrait) {
  const circle = tokenCircle(token, dpi);
  const rotation = Number.isFinite(token.rotation) ? token.rotation : 0;
  const zIndex = Number.isFinite(token.zIndex) ? token.zIndex : 0;
  const sx = Number.isFinite(token.scale?.x) ? token.scale.x : 1;
  const sy = Number.isFinite(token.scale?.y) ? token.scale.y : 1;
  return {
    status: { id: effectId('dead/portrait') }, effect: { id: 'dead', intro: false },
    token: token.id, position: { x: circle.x, y: circle.y }, rotation,
    sceneDpi: dpi, size: circle.width, visible: token.visible, zIndex: zIndex + .5,
    scale: { x: Math.sign(sx),
      y: Math.sign(sy) * circle.height * portrait.width / (circle.width * portrait.height) },
    gradient: portrait,
  };
}
