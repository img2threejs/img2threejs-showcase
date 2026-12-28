// What the young serpent does as it crawls: the tongue flicks, and the two stops where it rears, looks to both
// sides and tastes the air.
import { ss } from '../lib/math.js';

// A tongue flick: out, quivering, and back again within .34 s.
export const tongueFlick = x => ss(0, .07, x) * (1 - ss(.24, .34, x));

// What it does at a stop, x seconds from the middle of it: rears, looks to both sides, tastes the air.
export const stopAct = (x, k) => {
  const on = ss(-1.15, -.45, x)
    * (1 - ss(.55, 1.2, x));
  return {
    lift: on * (.62 + .10 * Math.sin(x * 2.6)),
    turn: on * k * .62 * Math.sin(x * 2.5 + .3),
    tongue: Math.max(tongueFlick(x + .62), tongueFlick(x + .12), .9 * tongueFlick(x - .42)),
    on,
  };
};
