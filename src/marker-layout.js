import { defaults } from './room-icons.js';
import { EFFECT_KEY, ORBIT_KEY, effectId } from './constants.js';
import { statusesOf, tokenCircle, ringLayout } from './model.js';
import { effectiveMode, statusEffects, stillImages } from './status-effects.js';

export { EFFECT_KEY, ORBIT_KEY, effectId };

const BADGE_Z_OFFSET = 30;
const SLOT_ORDER = { aura: 0, overlay: 1 };

export function tokenMarkers(token, sceneDpi, resolvedCircle, layout = defaults) {
  const statuses = statusesOf(token);
  if (!statuses.length) return [];
  const circle = resolvedCircle ?? tokenCircle(token, sceneDpi);
  if (!circle.size) return [];
  const size = Math.min(circle.width, circle.height) * (layout.size / 100);
  const positions = ringLayout({ ...circle, size }, statuses.length, layout);
  const baseZ = Number.isFinite(token.zIndex) ? token.zIndex : 0;
  return statuses.map((status, index) => ({
    status,
    token: token.id,
    position: positions[index],
    size,
    sceneDpi,
    // Place condition badges strictly above all aura/overlay status effects.
    zIndex: baseZ + BADGE_Z_OFFSET,
    visible: token.visible,
  }));
}

export function effectMarkers(token, sceneDpi, isIntro = () => false, effectMode = 'animated', resolvedCircle, overrides) {
  if (effectMode === 'off') return [];
  const active = statusesOf(token)
    .filter(({ id }) => effectiveMode(id, effectMode, overrides) !== 'off')
    .map((status) => ({ status, art: statusEffects.get(status.id) }));
  if (!active.length) return [];

  const circle = resolvedCircle ?? tokenCircle(token, sceneDpi);
  if (!circle.size) return [];

  active.sort((a, b) => {
    const slotDiff = (SLOT_ORDER[a.art.slot] ?? 1) - (SLOT_ORDER[b.art.slot] ?? 1);
    if (slotDiff !== 0) return slotDiff;
    const priorityDiff = (a.art.priority ?? 100) - (b.art.priority ?? 100);
    if (priorityDiff !== 0) return priorityDiff;
    return a.status.id.localeCompare(b.status.id);
  });

  let auraIndex = 0;
  let overlayIndex = 0;
  const baseZ = Number.isFinite(token.zIndex) ? token.zIndex : 0;
  const effectSpan = Math.min(
    Math.max(circle.width, circle.height),
    Math.min(circle.width, circle.height) * 2,
  );

  return active.flatMap(({ status, art }) => {
    const staticOnly = effectiveMode(status.id, effectMode, overrides) === 'static';
    const isAura = art.slot === 'aura';
    const zOffset = isAura
      ? 1 + Math.min(auraIndex++, 8)
      : 10 + Math.min(overlayIndex++, 19);
    const marker = {
      status: { id: effectId(status.id) },
      effect: {
        id: status.id,
        intro: !staticOnly && Boolean(art.intro && isIntro?.(status.id)),
        staticOnly,
      },
      token: token.id,
      layer: art.layer ?? 'ATTACHMENT',
      position: { x: circle.x, y: circle.y },
      size: effectSpan * (art.scale ?? 1.8),
      sceneDpi,
      zIndex: baseZ + zOffset,
      visible: token.visible,
    };
    const still = staticOnly && stillImages.get(status.id);
    if (still) {
      marker.still = still;
      marker.size = circle.height * still.width / still.height;
      return [marker];
    }
    if (!art.underlay) return [marker];
    return [{
      ...marker, layer: 'PROP', underlay: true,
      status: { id: effectId(status.id + '/underlay') },
    }, marker];
  });
}

export function sceneMarkers(token, sceneDpi, isIntro = () => false, effectMode = 'animated', overrides) {
  const circle = tokenCircle(token, sceneDpi);
  if (!circle.size) return [];
  return [
    ...tokenMarkers(token, sceneDpi, circle),
    ...effectMarkers(token, sceneDpi, isIntro, effectMode, circle, overrides),
  ];
}
