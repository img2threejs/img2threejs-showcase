// Tubes and the twisted shrine rope: two strands wound round a curve, each a flattened ribbon.
import * as THREE from 'three';
import { V, ss, PI, TAU, bend } from './lib/math.js';
import { sweep, mesh } from './lib/geo.js';
import { withData } from './spirit/head.js';

// A tube along pts, its radius a(t) in the bend plane, m segments round.
export const tube = (pts, a, m, parent, o = {}) => mesh(
  bend(sweep(pts, { n: 120, m: 12, a, ...o })), m, parent,
);

// A two-strand twisted rope along pts.
export function rope(pts, r, mat, parent, { closed = false, n = 260, pitch = .95, side = V(0, 0, 1) } = {}) {
  const c = new THREE.CatmullRomCurve3(pts, closed, 'centripetal');
  const L = c.getLength();
  // A closed rope closes on a whole number of turns.
  const turns = closed ? Math.round(L / pitch) : L / pitch;   // whole turns if closed
  let prev = side.clone();
  // A parallel-transport frame: B stays square to the tangent and to the previous B.
  const F = [];
  for (let j = 0; j <= n; j++) {
    const t = j / n;
    const at = t % 1 || (closed ? 0 : t);
    const p = c.getPointAt(at);
    const T = c.getTangentAt(at);
    const B = prev.clone().addScaledVector(T, -prev.dot(T)).normalize();
    prev = B;
    const N = V().crossVectors(B, T).normalize();
    F.push({ p, B, N, t });
  }
  for (const phase of [0, PI]) {
    const strand = F.map(f => {
      const { p, B, N, t } = f;
      const a = t * turns * TAU + phase;
      const k = r * .52 * (closed ? 1 : 1 - .45 * ss(.93, 1, t));
      const q = p.clone().addScaledVector(B, Math.cos(a) * k);
      return q.addScaledVector(N, Math.sin(a) * k);
    });
    const g = sweep(strand, {
      n: n * 2, m: 14, a: r * .62, closed, side,
    });
    const data = (u, v) => [(Math.cos(u * TAU) + 1) / 2, v, 0, Math.sin(u * TAU)];
    withData(g, data);
    mesh(bend(g), mat, parent);
  }
}
