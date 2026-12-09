import OBR from '@owlbear-rodeo/sdk';

export function followTheme() {
  const root = document.documentElement;
  const preference = window.matchMedia('(prefers-color-scheme: light)');
  const applyPreference = () => { root.dataset.theme = preference.matches ? 'light' : 'dark'; };
  applyPreference();
  if (!OBR.isAvailable) {
    preference.addEventListener('change', applyPreference);
    return;
  }

  OBR.onReady(() => {
    const apply = (theme) => {
      root.dataset.theme = theme.mode === 'LIGHT' ? 'light' : 'dark';
      root.style.setProperty('--background', theme.background.default);
      root.style.setProperty('--surface', theme.background.paper);
      root.style.setProperty('--text', theme.text.primary);
      root.style.setProperty('--muted', theme.text.secondary);
      root.style.setProperty('--primary', theme.primary.main);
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
