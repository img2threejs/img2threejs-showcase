// The head's profile: width, skull roof, lip line and jaw depth along x, plus the fixed points
// of the face. Centimetres, +X forward, +Y up, origin at the back of the skull.
import { V, curve, ss } from '../lib/math.js';

// The profiles are asked for millions of times, so each is tabulated once at 2048 steps and
// read back by linear interpolation.
const table = stops => {
  const f = curve(stops), a = stops[0][0], b = stops[stops.length - 1][0], N = 2048;
  const T = Float64Array.from({ length: N + 2 }, (_, i) => f(a + (b - a) * Math.min(1, i / N))), k = N / (b - a);
  return x => {
    const u = x <= a ? 0 : x >= b ? N : (x - a) * k, i = u | 0;
    return T[i] + (T[i + 1] - T[i]) * (u - i);
  };
};

// Half-width of the skull at x, from the back of the jaw to the tip of the snout.
export const W = table([
  [-1.4, 1.35], [-.4, 1.72], [.8, 2.5], [2.1, 3.02], [3.3, 2.92], [4.6, 2.3], [5.8, 1.92],
  [7, 1.7], [8, 1.46], [8.6, 1.22], [9.0, .9], [9.22, .52], [9.33, .1],
]);
// Height of the skull roof above the lip line.
export const TOP = table([
  [-1.4, 1.16], [0, 1.36], [1.6, 1.66], [3.2, 1.7], [4.6, 1.62], [5.8, 1.5],
  [7, 1.2], [8, .98], [8.7, .84], [9.1, .62], [9.33, .08],
]);
// The lip line: where the upper and lower jaws meet.
export const LIP = table([
  [-1.4, -.1], [0, -.5], [1.2, -.92], [2.6, -.86], [4.2, -.46], [6, -.3],
  [7.6, -.33], [8.6, -.22], [9.33, -.02],
]);
// Depth of the lower jaw below the lip line.
export const DEEP = table([
  [-1.4, 1.0], [0, 1.28], [1.4, 1.42], [3, 1.22], [4.5, .92], [6, .82],
  [7.5, .74], [8.3, .62], [8.8, .42], [9.12, .05],
]);
// The eye: centre, radius, and the direction it looks out of the skull.
export const EYE = { p: [5.72, .56, 1.42], r: .68, n: [.36, .1, .928] };
// The jaw hinge, and the fang socket on the upper jaw.
export const HINGE = V(.15, -.35, 0);
export const FANG_AT = [7.55, .66];

// Superellipse exponent of the loft: how square the cross-section is.
export const EXP = table([[-1.4, 2.1], [2, 2.2], [5, 2.6], [8, 3], [9.3, 2.4]]);

// A superellipse loft: the cross-section is |z/w|^e + |y-l|^e/h^e = 1, blended towards a
// rounded box. Returns the distance outside it.
export const loft = (x, y, z, w, h, l, e) => {
  if (w < .02 || h < .02) {
    const out = Math.hypot(Math.max(0, Math.abs(z) - w), Math.max(0, Math.abs(y - l) - h));
    return out + .05;
  }
  const f = Math.pow(
    Math.pow(z / w, e) + Math.pow(Math.abs(y - l) / h, e), 1 / e,
  );
  const inside = f < 1 ? .9 : 1;
  return (f - 1) * Math.min(w, h) * inside;
};
// The distance beyond the ends of a run along x.
export const endcap = (x, a, b) => Math.max(a - x, x - b);

// The roof of the mouth, and the floor of the lower jaw, each a shallow dome across the width.
export const palateY = (x, z) => {
  const w = W(x) * .84, q = Math.min(1, z / w);
  return LIP(x) + .52 * (1 - q * q) * ss(9.2, 7.2, x) + .1;
};
export const floorY = (x, z) => {
  const w = W(x) * .8, q = Math.min(1, z / w);
  return LIP(x) - .1 - .4 * (1 - q * q) * ss(9.0, 7, x);
};
// The half-width of the wet cavity at x, as a fraction of the skull.
export const cavityW = (x, k) => W(x) * k - .14;

// The horn roots: x, y, z and the collar radius where each breaks through the skull.
export const ROOTS = [
  [4.0, 1.62, 1.5, .62], [2.35, 1.22, 2.36, .46], [1.0, .55, 2.62, .33],
  [.1, -.05, 2.16, .24], [2.3, 1.72, .62, .32],
];
