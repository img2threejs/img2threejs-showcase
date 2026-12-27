// The two wide views: the sword at rest in its scabbard, and the god fully awake.
import { HERO_SAYA } from './views-shared.js';

// The sword at rest, the scabbard beside it, the soul coiled around the blade.
export const hero = {
  at: [23, -1.8, 0],
  az: 7, el: 7, dist: 160, fov: 22, roll: -7,
  saya: HERO_SAYA,
  spirit: 'rest', time: 3.2, glint: 52,
  soul: {
    presence: 1, eye: 1.3, lid: .8, beacon: 1.6,
  },
  fx: {
    embers: .45, mist: .14, relight: .9,
  },
};

// The god awake: one long weave, roaring at the viewer.
export const awake = {
  at: [21, 1, 0],
  az: 9, el: 9, dist: 163, fov: 22,
  saya: null,
  spirit: 'awake', time: 5.1, glint: 40,
  fx: {
    embers: .6, mist: .25, arcs: 0,
    god: {
      k: .5, rise: 1, y: 15, x: -76, yaw: .3, eyes: .6, fade: .85,
    },
    relight: .35,
  },
  light: {
    key: [-.5, .8, .35], rim: [.75, .5, -.7],
    keyI: .85, rimI: 1.5, envI: .5,
  },
};
