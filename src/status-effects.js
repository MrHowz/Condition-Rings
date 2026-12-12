const root = '/effects';

export const statusEffects = new Map([
  ['radiant-soul', {
    slot: 'aura',
    priority: 10,
    intro: `${root}/heavenly-wings-intro.webm?v=anime-gold-wings-640`,
    resting: `${root}/heavenly-wings-active.webm?v=anime-gold-wings-640`,
    static: `${root}/heavenly-wings-static.png?v=anime-gold-wings-640`,
    duration: 1250,
    pixels: 640,
    scale: 2.40,
  }],
  ['hexblades-curse', {
    slot: 'aura',
    priority: 20,
    intro: `${root}/hexblade-strike.webm?v=green-flame-640`,
    resting: `${root}/hexblade-orbit.webm?v=green-flame-640`,
    static: `${root}/hexblade-orbit-static.png?v=green-flame-640`,
    duration: 1000,
    pixels: 640,
  }],
  ['restrained', {
    slot: 'overlay',
    priority: 30,
    intro: `${root}/restrained-cinch-intro.webm?v=precision-rim-768`,
    resting: `${root}/restrained-cinch-active.png?v=precision-rim-768`,
    static: `${root}/restrained-cinch-active.png?v=precision-rim-768`,
    duration: 1350,
    pixels: 768,
  }],
  ['poisoned', {
    slot: 'overlay',
    priority: 40,
    resting: `${root}/poisoned-active.png?v=static-400`,
    static: `${root}/poisoned-active.png?v=static-400`,
    pixels: 400,
    scale: 1.18,
  }],
  ['frightened', {
    slot: 'overlay',
    priority: 50,
    resting: `${root}/frightened-active.png?v=static-400`,
    static: `${root}/frightened-active.png?v=static-400`,
    pixels: 400,
    scale: 1.18,
  }],
]);
