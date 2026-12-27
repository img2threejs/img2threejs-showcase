// Tassel: a short tapered knot with 150 thin bent threads, each seeded.
import { V, TAU, rng, bend } from './lib/math.js';
import { sweep, mesh } from './lib/geo.js';
import { withData } from './spirit/head.js';
import { tube } from './saya-rope.js';

export function tassel(M, parent, at, dir, seed) {
  const R = rng(seed);
  const d = dir.clone().normalize();
  // The knot: a short tube, a little fatter in the middle.
  tube([at.clone().addScaledVector(d, -.2), at.clone().addScaledVector(d, .6)],
    t => .36 - .05 * t + .03 * Math.sin(t * 30), M.gold, parent, { n: 40, m: 24 });
  // The strands: thin threads that bend as they fall.
  for (let i = 0; i < 150; i++) {
    const a = R() * TAU, r = Math.sqrt(R());
    const o = V(Math.cos(a) * r, 0, Math.sin(a) * r), l = 2.3 + R() * .6;
    const p0 = at.clone().addScaledVector(d, .45);
    p0.addScaledVector(o, .24);
    const p2 = at.clone().addScaledVector(d, .45 + l);
    p2.addScaledVector(o, .66).add(V(Math.sin(i) * .1, 0, 0));
    const mid = p0.clone().lerp(p2, .5).addScaledVector(o, .18);
    const g = sweep([p0, mid, p2], { n: 10, m: 4, a: t => .028 * (1 - .5 * t) });
    withData(g, (u, v) => [.5, v, 0, 1]);
    mesh(bend(g), M.sageo, parent);
  }
}
