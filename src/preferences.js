import { PREFS_STORAGE_KEY } from './constants.js';

export const EFFECT_MODES = ['animated', 'static', 'off'];

export function defaultEffectMode() {
  try {
    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return 'static';
  } catch {
    // Ignore matchMedia errors in restricted contexts.
  }
  return 'animated';
}

export function sanitizePreferences(raw, validIds) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const effectMode = EFFECT_MODES.includes(input.effectMode) ? input.effectMode : defaultEffectMode();
  const hideLegacy = Boolean(input.hideLegacy);
  const pinned = [];
  if (Array.isArray(input.pinned)) {
    const seen = new Set();
    for (const id of input.pinned) {
      if (typeof id !== 'string' || seen.has(id)) continue;
      if (validIds && !validIds.has(id)) continue;
      seen.add(id);
      pinned.push(id);
    }
  }
  return { effectMode, hideLegacy, pinned };
}

export function readPreferences(validIds, storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(PREFS_STORAGE_KEY);
    if (!raw) return sanitizePreferences(null, validIds);
    return sanitizePreferences(JSON.parse(raw), validIds);
  } catch {
    return sanitizePreferences(null, validIds);
  }
}

export function writePreferences(prefs, validIds, storage = globalThis.localStorage) {
  const clean = sanitizePreferences(prefs, validIds);
  try {
    storage?.setItem(PREFS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota or iframe restrictions.
  }
  return clean;
}
