// The serpent head's shape in centimetres: +X forward, +Y up, origin at the back of the skull.
// A pit viper's broad triangle, with a heavy angular brow, keeled scales, a crown of swept-back
// blade-horns, thick jaws with lip flesh, a ribbed palate, glottis, teeth and long sheathed fangs.
// The same geometry serves the living spirit, the soul inside the steel and the metal carvings.
import { V, ss, curve, PI } from '../lib/math.js';

// Half-width of the skull along its length (piecewise cubic through these stops).
export const W = curve([
  [-1.2, 1.25], [0, 1.78], [1.1, 2.68], [2.3, 3.14], [3.5, 2.92], [4.9, 2.22],
  [6.1, 1.72], [7.3, 1.36], [8.3, 1.08], [8.75, .86], [9.02, .62], [9.15, .38], [9.2, .03],
]);
// Top line of the skull, lip line and jaw depth, likewise.
const TOP = curve([
  [-1.2, 1.2], [0, 1.4], [1.5, 1.66], [3, 1.62], [4.5, 1.54], [5.8, 1.46],
  [7, 1.16], [8, .96], [8.7, .8], [9.05, .58], [9.2, .08],
]);
export const LIP = curve([
  [-1.2, -.2], [0, -.52], [1.3, -.86], [2.7, -.76], [4.4, -.42], [6, -.32],
  [7.6, -.34], [8.6, -.24], [9.2, -.04],
]);
const DEEP = curve([
  [-1.2, 1.18], [0, 1.34], [1.5, 1.5], [3, 1.34], [4.5, 1.0], [6, .98],
  [7.5, .88], [8.3, .74], [8.8, .5], [9.04, .03],
]);
// The skull ends at X1, the lower jaw a little earlier at LX1.
export const X1 = 9.2, LX1 = 9.04;
// The eye's seat: x along the head, p across it (fraction of the half width), r its radius.
export const EYE = { x: 5.95, p: .642, r: .76 };   // the eye sits high on the cheek

// A round bump centred on (cx, cq) with the given spread in x and across the head.
function gauss(x, q, cx, cq, sx, sq) {
  const dx = (x - cx) / sx, dq = (q - cq) / sq;
  return Math.exp(-(dx ** 2) - (dq ** 2));
}

// The relief of the skull's upper surface: brow, sockets, pits and glands, all in cm of lift.
function bumps(x, p) {
  const q = Math.abs(p);
  // The brow: a hard angular shelf rising towards the back and overhanging the eye.
  const browWidth = q < .47 ? .15 : .06;   // its inner edge is softer than its outer
  const shelf = Math.exp(-(((q - .47) / browWidth) ** 2)) * ss(7.6, 6.3, x) * ss(3.2, 4.8, x);
  const socket = gauss(x, q, 6.0, .66, .72, .11);
  const canthus = gauss(x, q, 7.6, .47, 1.1, .045);
  const loreal = gauss(x, q, 7.7, .62, .9, .09);
  const pit = gauss(x, q, 7.3, .71, .26, .065);
  const nostril = gauss(x, q, 8.45, .56, .17, .055);
  const gland = gauss(x, q, 2.2, .72, 1.25, .17);
  const groove = gauss(x, q, 3.4, .48, 1.5, .065);
  const crownDip = gauss(x, q, 4.4, 0, 2.0, .2);
  const rostral = gauss(x, q, 8.95, 0, .28, .3);
  return .58 * shelf - .34 * socket + .22 * canthus - .11 * loreal - .24 * pit
    - .11 * nostril + .46 * gland - .16 * groove - .18 * crownDip + .12 * rostral;
}

// A point on the upper skull: x along the head, p across (-1 spine side .. 1 cheek side),
// lift pushed out along the surface normal. The section is a superellipse from lip to spine.
export function upper(x, p, lift = 0) {
  const a = p * PI / 2;
  const w = W(x), l = LIP(x), h = Math.max(0, TOP(x) - l);
  const sa = Math.sin(a);
  const ca = Math.abs(Math.cos(a));
  const z = w * Math.sign(sa) * Math.pow(Math.abs(sa), .72) * (1 - .17 * Math.pow(ca, 1.4));
  const y = l + h * Math.pow(ca, .7);
  // Push out from the section's centre line so the relief follows the surface.
  const cy = l + h * .2;
  const dy = y - cy;
  const len = Math.hypot(dy, z) || 1;
  const edge = .08 * Math.exp(-(((Math.abs(p) - .95) / .05) ** 2)) * ss(X1, X1 - .5, x);
  const k = bumps(x, p) * ss(X1, X1 - .35, x) + lift + edge;
  const yy = y + dy / len * k;
  const zz = z + z / len * k;
  return V(x, yy, zz);
}

// A point on the lower jaw: the same section, deeper and a little narrower, with a jaw muscle.
export function lower(x, p, lift = 0) {
  const a = p * PI / 2;
  const w = W(x) * .95, l = LIP(x) - .05, h = DEEP(x);
  const sa = Math.sin(a);
  const ca = Math.abs(Math.cos(a));
  const z = w * Math.sign(sa) * Math.pow(Math.abs(sa), .64);
  const y = l - h * Math.pow(ca, .8);
  const muscle = .2 * Math.exp(-(((Math.abs(p) - .6) / .2) ** 2)) * Math.exp(-(((x - 2) / 1.6) ** 2));
  const k = lift + muscle;
  const dy = y - (l - h * .15);
  const len = Math.hypot(dy, z) || 1;
  const yy = y + dy / len * k;
  const zz = z + z / len * k;
  return V(x, yy, zz);
}

// The outward normal of a surface f at (x, p), by differences, turned away from the jaw line.
export function normalAt(f, x, p) {
  const e = .03;
  const along = f(x + e, p).sub(f(x - e, p));
  const across = f(x, p + e).sub(f(x, p - e));
  const n = V().crossVectors(along, across).normalize();
  const out = V(x, LIP(x) + (f === upper ? .2 : -.4), 0);
  if (n.dot(f(x, p).sub(out)) < 0) n.negate();
  return n;
}
