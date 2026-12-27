// The handle's section: a superellipse with a gentle waist, shared by every fitting.
// Straight space: s along the sword, n towards the spine, z towards the viewer.
import { V, curve, lerp, TAU } from './lib/math.js';
import { surf } from './lib/geo.js';

// The handle's half-height (n) and half-thickness (z), with a gentle waist.
export const hn = curve([
  [-26.3, 1.8], [-23, 1.72], [-19, 1.58], [-14, 1.5],
  [-9, 1.57], [-5, 1.72], [-2.4, 1.86], [-1, 1.9],
]);

export const hz = s => hn(s) * .69;

// A superellipse point: the handle's rounded-rectangle section.
export const sq = (a, e = 2.3) => {
  const p = 2 / e, c = Math.cos(a), q = Math.sin(a);
  return [
    Math.sign(c) * Math.abs(c) ** p,
    Math.sign(q) * Math.abs(q) ** p,
  ];
};

// A point of the handle section, lifted outward by k.
export const onHandle = (s, a, k = 0) => {
  const [c, q] = sq(a);
  return V(s, c * (hn(s) + k), q * (hz(s) + k));
};

// A closed superellipse loft from s0 to s1, with ry and rz giving the two radii.
export const loftS = (s0, s1, ry, rz, { n = 24, m = 96, e = 2.3 } = {}) =>
  surf(m, n, (u, v) => {
    const s = lerp(s0, s1, v);
    const [c, q] = sq(u * TAU, e);
    const y = c * ry(s, v), z = q * rz(s, v);
    return [s, y, z];
  }, {
    closed: true,
    uv: (u, v) => [u, lerp(s0, s1, v)],
  });

// The guard: its seat along the sword and the two radii of its rim.
export const TSUBA = {
  s: -.52, rn: 4.15, rz: 3.85,
};
