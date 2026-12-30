import { effectQualities, statusEffects } from './status-effects.js';
import { PREFS_STORAGE_KEY } from './constants.js';

export const EFFECT_MODES = ['animated', 'static', 'off'];

export const DEFAULT_EFFECT_QUALITY = 'high';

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
  const effectQuality = effectQualities.has(input.effectQuality)
    ? input.effectQuality : DEFAULT_EFFECT_QUALITY;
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
  const view = input.view === 'grid' ? 'grid' : 'list';
  const effectOverrides = {};
  for (const id of statusEffects.keys()) {
    const mode = input.effectOverrides?.[id];
    if (mode === 'off' || mode === 'static') effectOverrides[id] = mode;
  }
  return { effectMode, effectQuality, hideLegacy, pinned, view, effectOverrides };
}

export function readPreferences(validIds, storage) {
  try {
    const raw = (storage === undefined ? globalThis.localStorage : storage)?.getItem(PREFS_STORAGE_KEY);
    if (!raw) return sanitizePreferences(null, validIds);
    return sanitizePreferences(JSON.parse(raw), validIds);
  } catch {
    return sanitizePreferences(null, validIds);
  }
}

export function storePreferences(prefs, validIds, storage) {
  const clean = sanitizePreferences(prefs, validIds);
  try {
    const store = storage === undefined ? globalThis.localStorage : storage;
    if (!store) return { prefs: clean, persisted: false };
    store.setItem(PREFS_STORAGE_KEY, JSON.stringify(clean));
    return { prefs: clean, persisted: true };
  } catch {
    // Ignore storage quota or iframe restrictions.
    return { prefs: clean, persisted: false };
  }
}

export function writePreferences(prefs, validIds, storage) {
  return storePreferences(prefs, validIds, storage).prefs;
}
