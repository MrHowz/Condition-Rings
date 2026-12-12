export const namespace = 'app.condition-rings';
export const STATUS_KEY = `${namespace}/statuses`;
export const MARKER_KEY = `${namespace}/marker`;
export const MARKER_CONDITION_KEY = `${namespace}/marker-condition`;
export const EFFECT_KEY = `${namespace}/status-effect`;
export const ORBIT_KEY = `${namespace}/hexblade-orbit`;
export const PANEL = `${namespace}/panel`;
export const DETAIL = `${namespace}/detail`;
export const QUICK_BUTTON = `${namespace}/quick-button`;
export const PREFS_CHANNEL = `${namespace}/prefs`;
export const PREFS_STORAGE_KEY = `${namespace}/prefs`;

export const effectId = (id) => `effect/${id}`;
export const extensionIconUrl = () => new URL('/condition-rings-logo.png?v=mono-outline', window.location.origin).href;
