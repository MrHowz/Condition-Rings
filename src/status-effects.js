const root = '/effects';

// Supplied portraits include their own transparent margins. Fit their height
// to the token and keep the native aspect ratio, independently of VFX padding.
export const stillImages = new Map([
  ['concentration',358,360], ['dead',400,369], ['unconscious',400,381],
  ['poisoned',400,369], ['invisible',400,369], ['frightened',400,369],
  ['charmed',400,369], ['blinded',400,369],
].map(([id,width,height]) => [id, {
  width, height, mime:'image/png', url:`${root}/${id}-still.png?v=1`,
}]));

export const statusEffects = new Map([
  ['radiant-soul', {
    slot: 'aura',
    priority: 10,
    // A full wing silhouette sits below both mounted and unmounted characters.
    layer: 'PROP',
    intro: `${root}/heavenly-wings-intro.webm?v=behind60-512`,
    resting: `${root}/heavenly-wings-active.webm?v=behind60-512`,
    static: `${root}/heavenly-wings-static.png?v=behind60-512`,
    duration: 1200,
    pixels: 512,
    scale: 1024 / 380,
  }],
  ['hexblades-curse', {
    slot: 'aura',
    priority: 20,
    intro: `${root}/hexblade-strike.webm?v=ritual2-512`,
    resting: `${root}/hexblade-orbit.webm?v=fire7-512`,
    static: `${root}/hexblade-orbit-static.png?v=fire7-512`,
    duration: 2000,
    pixels: 512,
    scale: 1024 / 454,
  }],
  ['concentration', {
    slot: 'aura',
    priority: 25,
    intro: `${root}/concentration-intro.webm?v=depth4-512`,
    resting: `${root}/concentration-active.webm?v=depth4-512`,
    static: `${root}/concentration-static.png?v=depth4-512`,
    underlay: {
      intro: `${root}/concentration-rings-intro.webm?v=depth4-512`,
      resting: `${root}/concentration-rings-active.webm?v=depth4-512`,
      static: `${root}/concentration-rings-static.png?v=depth4-512`,
    },
    duration: 1400,
    pixels: 512,
    scale: 1024 / 584,
  }],
  ['restrained', {
    slot: 'overlay',
    priority: 30,
    intro: `${root}/restrained-cinch-intro.webm?v=wrap2-512`,
    resting: `${root}/restrained-cinch-active.png?v=wrap2-512`,
    static: `${root}/restrained-cinch-active.png?v=wrap2-512`,
    duration: 1400,
    pixels: 512,
    scale: 1024 / 568,
  }],
  ['poisoned', {
    slot: 'overlay',
    priority: 40,
    intro: `${root}/poisoned-intro.webm?v=mist-soft1-512`,
    resting: `${root}/poisoned-active.webm?v=mist-soft1-512`,
    static: `${root}/poisoned-active.png?v=mist-soft1-512`,
    duration: 1400,
    pixels: 512,
    scale: 1024 / 584,
  }],
  ['frightened', {
    slot: 'overlay',
    priority: 50,
    intro: `${root}/frightened-intro.webm?v=terror4-512`,
    resting: `${root}/frightened-active.webm?v=terror4-512`,
    static: `${root}/frightened-active.png?v=terror4-512`,
    duration: 1400,
    pixels: 512,
    scale: 1024 / 584,
  }],
  ['stunned', {
    slot: 'overlay',
    priority: 60,
    intro: `${root}/stunned-intro.webm?v=orbit3-512`,
    resting: `${root}/stunned-active.webm?v=orbit3-512`,
    static: `${root}/stunned-static.png?v=orbit3-512`,
    duration: 1400,
    pixels: 512,
    scale: 1024 / 584,
  }],
  ['paralyzed', {
    slot: 'overlay',
    priority: 70,
    intro: `${root}/paralyzed-intro.webm?v=golden-pulse1-512`,
    resting: `${root}/paralyzed-active.webm?v=golden-pulse1-512`,
    static: `${root}/paralyzed-static.png?v=golden-frame75-512`,
    duration: 1400,
    pixels: 512,
    scale: 1024 / 584,
  }],
  ['invisible', {
    slot: 'overlay',
    priority: 80,
    intro: `${root}/invisible-intro.webm?v=moonveil3-512`,
    resting: `${root}/invisible-active.webm?v=moonveil3-512`,
    static: `${root}/invisible-static.png?v=moonveil3-512`,
    duration: 1400,
    pixels: 512,
    scale: 1024 / 584,
  }],
  ['grappled', {
    slot: 'overlay',
    priority: 90,
    intro: `${root}/grappled-intro.webm?v=lock3-512`,
    resting: `${root}/grappled-active.webm?v=lock3-512`,
    static: `${root}/grappled-static.png?v=lock3-512`,
    duration: 1400,
    pixels: 512,
    scale: 1024 / 584,
  }],
  ['charmed', {
    slot: 'overlay',
    priority: 100,
    intro: `${root}/charmed-intro.webm?v=mist1-512`,
    resting: `${root}/charmed-active.webm?v=mist1-512`,
    static: `${root}/charmed-static.png?v=mist1-512`,
    duration: 1400,
    pixels: 512,
    scale: 1024 / 584,
  }],
  ['unconscious', {
    slot: 'overlay',
    priority: 110,
    intro: `${root}/unconscious-intro.webm?v=hush2-512`,
    resting: `${root}/unconscious-active.webm?v=hush2-512`,
    static: `${root}/unconscious-static.png?v=hush2-512`,
    duration: 1400,
    pixels: 512,
    scale: 1024 / 584,
  }],
  ['blinded', {
    slot: 'overlay',
    priority: 115,
    resting: stillImages.get('blinded').url,
    static: stillImages.get('blinded').url,
  }],
  ['dead', {
    slot: 'overlay',
    priority: 120,
    intro: `${root}/dead-intro.webm?v=verdict1-512`,
    resting: `${root}/dead-active.webm?v=verdict1-512`,
    static: `${root}/dead-static.png?v=verdict1-512`,
    duration: 1400,
    pixels: 512,
    scale: 1024 / 584,
  }],
]);

export const effectQualities = new Map([
  ['performance', { pixels: 512, label: 'ลื่นไหล' }],
  ['high', { pixels: 1024, label: 'คมชัด' }],
  ['ultra', { pixels: 1536, label: 'Ultra' }],
]);

function resolutionVariant(art, pixels) {
  const url = src => src?.replace(root + '/', `${root}/${pixels}/`).replace(/-512$/, '-' + pixels);
  return {
    ...art, pixels,
    intro: url(art.intro), resting: url(art.resting), static: url(art.static),
    underlay: art.underlay && resolutionVariant(art.underlay, pixels),
  };
}

// Keep supplied stills at their native dimensions. Only generated art has variants.
const variants = new Map();
for (const [quality, { pixels }] of effectQualities) {
  if (quality === 'performance') continue;
  const effects = new Map();
  for (const [id, art] of statusEffects) {
    if (art.pixels) effects.set(id, resolutionVariant(art, pixels));
  }
  variants.set(quality, effects);
}

export function effectArt(id, quality) {
  return variants.get(quality)?.get(id) ?? statusEffects.get(id);
}

export function supportsAnimation(art) {
  return Boolean(art?.intro || art?.resting?.split('?')[0].endsWith('.webm'));
}

export function effectiveMode(id, globalMode, overrides = {}) {
  const art = statusEffects.get(id);
  if (!art || globalMode === 'off' || overrides[id] === 'off') return 'off';
  if (globalMode === 'static' || overrides[id] === 'static') return 'static';
  return supportsAnimation(art) ? 'animated' : 'off';
}
