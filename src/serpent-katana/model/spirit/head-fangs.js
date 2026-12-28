// A long curved fang (tip at FANG_TIP) and the fleshy sheath it grows from.
import { V, lerp, ss, TAU } from '../lib/math.js';   // head space, +X forward
import { sweep } from '../lib/geo.js';
import { withData } from './head-data.js';

export const FANG_TIP = V(-.62, -3.3, 0);   // the point of the fang, in head space

export function fangGeo(side) {
  const pts = [
    V(0, .15, 0), V(.34, -.75, side * .08), V(.3, -1.85, side * .12),
    V(-.12, -2.75, side * .08), V(FANG_TIP.x, FANG_TIP.y, side * .02),
  ];
  const g = sweep(pts, { n: 64, m: 18, a: t => .27 * Math.pow(1 - t, .72) + .004 });
  return withData(g, (u, v) => [8, u, 4, v / 3.6]);   // kind 4, length in cm
}

export function sheathGeo(side) {
  const pts = [
    V(-.05, .35, 0), V(.16, -.2, side * .03), V(.31, -.75, side * .08), V(.33, -1.15, side * .1),
  ];
  const r = t => lerp(.5, .24, t) + .04 * ss(.8, 1, t);   // the sheath flares at its lip
  const g = sweep(pts, {
    n: 30, m: 24, a: r, b: t => r(t) * .82,
    mod: (t, u) => .022 * Math.sin(u * TAU * 3 + t * 5) * t,
  });
  return withData(g, (u, v) => [8, u, 9, v / 1.55]);   // kind 9, length in cm
}
