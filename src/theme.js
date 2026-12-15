import OBR from '@owlbear-rodeo/sdk';

export function followTheme() {
  const root = document.documentElement;
  const preference = window.matchMedia?.('(prefers-color-scheme: light)');
  const applyPreference = () => { root.dataset.theme = preference?.matches ? 'light' : 'dark'; };
  applyPreference();
  if (!OBR.isAvailable) {
    preference?.addEventListener?.('change', applyPreference);
    return;
  }

  OBR.onReady(() => {
    const set = (name, value) => {
      if (typeof value === 'string' && value.trim()) root.style.setProperty(name, value);
      else root.style.removeProperty(name);
    };
    const apply = (theme) => {
      if (!theme || typeof theme !== 'object') return;
      root.dataset.theme = theme.mode === 'LIGHT' ? 'light' : 'dark';
      set('--background', theme.background?.default);
      set('--surface', theme.background?.paper);
      set('--text', theme.text?.primary);
      set('--muted', theme.text?.secondary);
      set('--primary', theme.primary?.main);
    };
    let receivedChange = false;
    OBR.theme.onChange((theme) => {
      receivedChange = true;
      apply(theme);
    });
    void OBR.theme.getTheme().then((theme) => {
      if (!receivedChange) apply(theme);
    }).catch((error) => console.error('Condition Rings', error));
  });
}
