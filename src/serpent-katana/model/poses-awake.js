// Fully awake: one long weave from below the grip, over and behind the blade, roaring at the lens.
import { V } from './lib/math.js';

export const AWAKE_POINTS = [
  [-32, 9, -2], [-18, -6, 5], [-4, -9, 2], [8, 1, -6],
  [19, 9.5, -7], [31, 4, -8], [40, -7, -2], [52, -11, 7],
  [66, -9.5, 6], [77.5, 2.5, 0], [68, 14.8, -3], [54, 16.5, 7],
  [42, 15, 18], [30, 14, 27],
];

export const AWAKE_OPTIONS = {
  extra: {
    engr: 1, intensity: 1, alpha: 1, motes: 1, cast: 1.8,
    lookK: .85, look: V(-.55, -.2, .8),
    gape: .62, fang: .8, flare: .9, throat: .7, tongue: .5,
  },
};
