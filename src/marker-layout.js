import { EFFECT_KEY, ORBIT_KEY, effectId } from './constants.js';
import { statusesOf, tokenCircle, ringLayout } from './model.js';
import { statusEffects } from './status-effects.js';

export { EFFECT_KEY, ORBIT_KEY, effectId };

const BADGE_Z_OFFSET = 10;
const SLOT_ORDER = { aura: 0, overlay: 1 };

export function tokenMarkers(token, sceneDpi, resolvedCircle) {
  const statuses = statusesOf(token);
  if (!statuses.length) return [];
  const circle = resolvedCircle ?? tokenCircle(token, sceneDpi);
  if (!circle.size) return [];
  const positions = ringLayout(circle, statuses.length);
  return statuses.map((status, index) => ({
    status,
    token: token.id,
    position: positions[index],
    size: circle.size,
    sceneDpi,
    // Place condition badges strictly above all aura/overlay status effects.
    zIndex: token.zIndex + BADGE_Z_OFFSET,
    visible: token.visible,
  }));
}

export function effectMarkers(token, sceneDpi, isIntro = () => false, effectMode = 'animated', resolvedCircle) {
  if (effectMode === 'off') return [];
  const active = statusesOf(token)
    .filter(({ id }) => statusEffects.has(id))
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

  const staticOnly = effectMode === 'static';
  let auraIndex = 0;
  let overlayIndex = 0;

  return active.map(({ status, art }) => {
    const isAura = art.slot === 'aura';
    const zOffset = isAura
      ? 1 + Math.min(auraIndex++, 3)
      : 5 + Math.min(overlayIndex++, 4);
    return {
      status: { id: effectId(status.id) },
      effect: {
        id: status.id,
        intro: !staticOnly && Boolean(art.intro && isIntro?.(status.id)),
        staticOnly,
      },
      token: token.id,
      position: { x: circle.x, y: circle.y },
      size: Math.max(circle.width, circle.height) * (art.scale ?? 1.8),
      sceneDpi,
      zIndex: token.zIndex + zOffset,
      visible: token.visible,
    };
  });
}

export function sceneMarkers(token, sceneDpi, isIntro = () => false, effectMode = 'animated') {
  const circle = tokenCircle(token, sceneDpi);
  if (!circle.size) return [];
  return [
    ...tokenMarkers(token, sceneDpi, circle),
    ...effectMarkers(token, sceneDpi, isIntro, effectMode, circle),
  ];
}
