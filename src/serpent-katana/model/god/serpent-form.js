// The serpent's body plan: how thick it is along its length, how far the hood flares, and the cross-section
// that the GPU builds from the spine texture. The CPU twin of sect() is here for the clearance checks.
import { clamp, curve, ss, PI } from '../lib/math.js';

// A neck that can carry the head, a heavy muscular middle, and a fine tail.
export const BODY_LEN = 192;
export const radius = curve([
  [-3, 1.35], [0, 1.52], [4, 1.5], [9, 1.58], [20, 2.02], [42, 2.38],
  [72, 2.26], [106, 1.76], [136, 1.12], [166, .52], [192, .03],
]);
export const HEAD_SCALE = 1.14;

// The hood: a flare that grows from the neck, peaks behind the head, and is gone by u = 25.5.
export const hoodAt = (u, flare) => {
  const v = (u - 1.5) / 24;
  if (v <= 0 || v >= 1) return 0;
  const s = Math.sin(PI * Math.pow(v, .72));
  return 5.9 * flare * Math.pow(Math.max(0, s), 1.15);
};

// How many scale lanes cross the body, and how far the outer lanes wrap towards the belly.
export const LANES = 23, SIDE = 2.2;

// Cross-section at angle a (0 = spine, pi = belly): the spine ridge, the long back muscle,
// the flank, the belly keel and the hood. s: {r, u, hood, kx, ky, kz}, k the curvature and rattle.
export function sect(a, s) {
  const ca = Math.cos(a), sa = Math.sin(a), A = Math.abs(a);
  let r = s.r;
  const bump = (c, w) => Math.exp(-(((A - c) / w) ** 2));
  const form = .11 * bump(0, .2) + .05 * bump(.58, .24)
    - .045 * bump(.98, .15) + .05 * bump(2.2, .17);
  const push = clamp((ca * s.ky + sa * s.kx) * r, -.7, .7);
  const bend = Math.max(0, push);
  const fold = .10 - .16 * Math.pow(
    Math.abs(Math.sin(s.u * 2.6 + .7 * Math.sin(a * 2))), .55,
  );
  r *= 1 + form + bend * fold + s.kz * bump(1.2, .62);
  const w = s.hood, h = w / (w + s.r + 1e-4);
  let x = sa * 1.04 * r, y = ca * (ca > 0 ? .97 : .84) * r;
  y *= 1 - .5 * h * ss(.1, .9, Math.abs(sa));
  x += Math.sign(sa) * w * Math.pow(Math.abs(sa), .8);
  y -= w * .2 * sa * sa
    - .05 * w * h * Math.sin(s.u * 2.2) * ss(.5, 1, Math.abs(sa));
  return [x, y];
}
