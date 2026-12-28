// The scabbard on its own, mouth towards the lens.
import { HERO_SAYA } from './views-shared.js';

export const scabbard = {
  saya_at: [14.5, -1.9, 0], az: 5, el: 16, dist: 46, fov: 22, roll: 4,
  light: {
    key: [-.45, .85, .4], rim: [.7, .5, -.6],
    keyI: 1.7, rimI: 1.5, envI: .9,
  },
  saya: HERO_SAYA, spirit: 'none', time: 2, glint: 40,
};
