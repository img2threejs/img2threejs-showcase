// The shrine rope: two rings round the scabbard, a knot with two loops, a crossing strand,
// two tasselled tails and two folded paper streamers.
import { V, TAU } from './lib/math.js';
import { rz, sayaPoint } from './saya-section.js';
import { rope } from './saya-rope.js';
import { tassel } from './saya-tassel.js';
import { shide } from './saya-shide.js';

export function cord(M, parent) {
  // Two closed rings of rope round the scabbard.
  const loop = s => Array.from({ length: 64 }, (_, i) => sayaPoint(s, i / 64 * TAU, .26));   // one ring
  for (const s of [20.1, 20.85]) {
    rope(loop(s), .34, M.sageo, parent, { closed: true, side: V(1, 0, 0), pitch: .78 });
  }
  // The knot stands on the front face at K, a little below the middle.
  const z = s => rz(s) * 1.06;
  const K = 20.5, n = -.55;
  const P = (s, y, dz) => V(s, y, z(s) + dz);   // a point on the front face
  const lead = [P(17.4, n, .9), P(18.6, n - .2, .66), P(19.6, n, .76), P(K, n, .8)];
  rope(lead, .3, M.sageo, parent, { n: 90 });
  // Two loops out of the knot.
  for (const f of [-1, 1]) {
    const pts = [
      P(K, n + .2, .8), P(K + f * 1.5, n + 1.45, .68), P(K + f * 3.0, n + 1.15, .56),
      P(K + f * 3.2, n + .1, .56), P(K + f * 2.1, n - .4, .66), P(K, n - .12, .86),
    ];
    rope(pts, .3, M.sageo, parent, { n: 200 });   // a loop
  }
  // The short strand that crosses the knot.
  const cross = [P(K - .2, n + 1.3, .5), P(K - .1, n + .66, 1.08), P(K, n, 1.22), P(K + .1, n - .66, 1.08), P(K + .2, n - 1.3, .5)];
  rope(cross, .36, M.sageo, parent, { n: 90 });
  // Two tails, each with a tassel at its end.
  const tails = [
    [-1, 7.6, -1.7], [1, 6.2, 2.3],
  ];
  tails.forEach(([f, len, sw], i) => {
    const pts = [
      P(K + f * .15, n - .2, 1.0), P(K + f * .7, n - 1.6, 1.15), P(K + f * .9 + sw * .25, n - 3.5, .75),
      P(K + f * .5 + sw * .7, n - len * .74, .45), P(K + f * .7 + sw, n - len, .4),
    ];
    rope(pts, .3, M.sageo, parent, { n: 200 });   // a tail
    tassel(M, parent, pts[4], pts[4].clone().sub(pts[3]), 40 + i);   // the tassel at the tail's end
  });
  // Two folded paper streamers, one on each side of the knot.
  shide(V(K - 3.0, n - .55, z(K) + .75), .05, M, parent);   // left
  shide(V(K + 2.1, n - .75, z(K) + .8), -.05, M, parent);   // right
}
