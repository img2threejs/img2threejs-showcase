// The scabbard's section: a faceted lacquer tube, wider at the mouth and tapering to the end.
// Sword space [s, n, z]: s along the sword from the guard, n towards the spine, z to the viewer.
import { V, clamp, lerp, TAU } from './lib/math.js';
import { tube } from './saya-rope.js';

// The scabbard runs from just before the guard to a little past the point.
export const SAYA = { s0: -.06, s1: 73.6 };   // its span along the sword
// Half-height and half-thickness at s, tapering from mouth to end.
export const ry = s => lerp(2.24, 1.86, clamp(s / 73));   // half-height
export const rz = s => lerp(1.32, 1.08, clamp(s / 73));   // half-thickness

// Half the section, [n, z] as fractions, from the spine edge to the cutting edge over the front
// face. The back is the mirror of the front, so the section has crisp ridges on both faces.
const SEC = [
  [1, 0], [.97, .4], [.78, .8], [.06, 1.06], [-.06, 1.06], [-.78, .8], [-.97, .4], [-1, 0],
];
export const ring = [...SEC, ...SEC.slice(1, -1).reverse().map(([n, z]) => [n, -z])];

// Height of the faceted surface at n, as a fraction of rz.
export const faceZ = n => {
  const x = clamp(n, -1, 1);
  for (let i = 0; i < SEC.length - 1; i++) {
    if (x <= SEC[i][0] && x >= SEC[i + 1][0]) {
      const a = SEC[i], b = SEC[i + 1];
      return lerp(b[1], a[1], (x - b[0]) / (a[0] - b[0] || 1));
    }
  }
  return 0;
};

// A point on the faceted section at s, angle a in radians (0 = spine), lifted out by k.
export const sayaPoint = (s, a, k = 0) => {
  const t = ((a / TAU) % 1 + 1) % 1 * ring.length;
  const i = Math.floor(t), f = t - i;
  const p = ring[i % ring.length], q = ring[(i + 1) % ring.length];
  const n = lerp(p[0], q[0], f);
  const z = lerp(p[1], q[1], f);
  const y = n * (ry(s) + k);
  const w = z * (rz(s) + k);
  return V(s, y, w);
};

// A thin rim tube round the section at s, lifted out by k.
export const rim = (s, k, r, m, parent) => tube(
  Array.from({ length: 96 }, (_, i) => sayaPoint(s, i / 96 * TAU, k)),
  r, m, parent, { closed: true, side: V(1, 0, 0), n: 240 },
);
