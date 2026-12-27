// Hero: the god coiled round the sword, head raised over the blade, watching.
import { V, lerp, ss } from './lib/math.js';

export const REST_POINTS = [
  [-34, 2, -8], [-18, -9, -5], [2, -8, -9], [20, 7, -11],
  [36, 13, -9], [54, 8, -8], [68, -3, -6], [78, -3, 3],
  [75, 9, 8], [64, 13.5, 12], [52, 13.5, 17], [41, 10.5, 22],
];

export const REST_OPTIONS = {
  wave: { amp: k => lerp(.5, .08, ss(6, 9, k)) },
  extra: {
    engr: .5, intensity: .66, alpha: .8, cast: 1.6, motes: .7,
    sway: .12, lookK: .8, look: V(-.62, -.22, .75),
    flare: .46, gape: .2, fang: .25,
  },
};
