// Close-up: the head held high above the blade.
import { lerp, ss } from './lib/math.js';

export const CLOSE_POINTS = [
  [86, -8, -6], [77, 1, -9], [66, 8, -3], [56, 2, 8],
  [46.5, 0, 10], [40, 5, 10.5], [37.5, 11.5, 9.5], [30, 14, 8.5],
];

export const CLOSE_OPTIONS = {
  wave: { amp: k => lerp(.7, .05, ss(2, 4, k)) },
  extra: {
    engr: .9, intensity: 1, alpha: 1, motes: .4, sway: .1,
    flare: .46, tongue: .35,
  },
};
