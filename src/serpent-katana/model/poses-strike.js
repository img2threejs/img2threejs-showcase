// A judging aid for the open mouth (not a deliverable).
import { lerp, ss } from './lib/math.js';

export const STRIKE_POINTS = [
  [86, -6, -6], [78, 4, -8], [66, 9, 0], [56, 3, 8],
  [49, 6.5, 8], [44, 10.5, 7], [37, 11, 7.5],
];

export const STRIKE_OPTIONS = {
  wave: { amp: k => lerp(1, .1, ss(3, 5, k)) },
  extra: {
    engr: .9, intensity: 1, alpha: 1, motes: .3, sway: 0,
    gape: 1.12, fang: 1, tongue: .3, flare: .8, throat: 1, slit: 1,
  },
};
