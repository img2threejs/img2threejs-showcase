// Marching from outside onto the skin, used to seat scales, horns and lights.
import { V, clamp, lerp, ss, rng } from '../lib/math.js';
import { EYE, LIP, ROOTS } from './sculpt-profile.js';
import { upperField, lowerField } from './sculpt-fields.js';
import { occl } from './sculpt-shields.js';

// Step inwards along dir until the field says we are on the skin.
export function seat(f, from, dir) {
  let x = from[0], y = from[1];
  let z = from[2];
  for (let i = 0; i < 60; i++) {
    const d = f(x, y, Math.abs(z));
    if (d < .004 || d > 9) break;
    x += dir[0] * d * .7; y += dir[1] * d * .7; z += dir[2] * d * .7;
  }
  return [x, y, z];
}

// The surface normal at a point, by central differences (mirrored across z = 0).
export function gradient(
  f, x, y, z, e = .06,
) {
  const s = z < 0 ? -1 : 1;
  const g = V(
    f(x + e, y, Math.abs(z)) - f(x - e, y, Math.abs(z)),
    f(x, y + e, Math.abs(z)) - f(x, y - e, Math.abs(z)),
    s * (f(x, y, Math.abs(z) + e) - f(x, y, Math.max(0, Math.abs(z) - e))),
  );
  if (g.lengthSq() > 1e-12) return g.normalize();
  return V(0, 1, 0);
}

// Seats for the small keeled scales: rows running back over the skull, the cheeks and the throat.
// Each seat: position, growth direction (towards the tail), normal, length, width, random and occlusion.
export function scaleSeats(up) {
  const f = up ? upperField
    : lowerField;
  const out = [], R = rng(up ? 21 : 22);
  let row = 0;
  const x0 = up ? 6.5 : 4.2, x1 = up ? -1.35 : -1.0;
  for (let x = x0; x > x1; row++) {
    const size = up ? lerp(.3, .62, ss(6.4, .6, x)) : lerp(.42, .62, ss(4, 0, x));
    const cy = up ? LIP(x) + .35 : LIP(x) - .3;
    // Unroll this cross-section from the midline out to the side.
    const pts = [];
    let prev = null, arc = 0;
    for (let i = 0; i <= 90; i++) {
      const a = i / 90 * (up ? 1.86 : 1.5);
      const d = [0, (up ? 1 : -1) * Math.cos(a), Math.sin(a)];
      const from = [x, cy + d[1] * 4.2, d[2] * 4.2];
      const p = seat(f, from, d.map(v => -v));
      if (prev) arc += Math.hypot(p[1] - prev[1], p[2] - prev[2]);
      pts.push([p, arc]); prev = p;
    }
    const wid = size * .8;
    for (let k = 0; ; k++) {
      const want = (k + (row % 2) * .5) * wid;
      if (!(want <= arc) || k > 80) break;
      let j = 1;
      while (j < 90 && pts[j][1] < want) j++;
      const t = clamp((want - pts[j - 1][1]) / (pts[j][1] - pts[j - 1][1] || 1));
      const p = pts[j - 1][0].map((v, i) => lerp(v, pts[j][0][i], t));
      const l = LIP(x);
      const gap = up ? p[1] - l : l - p[1];
      const inHinge = gap < .55 && (x > .4 || !up || gap < .34);
      if (inHinge) continue;   // none inside the hinge of the jaw
      const e = Math.hypot(
        p[0] - EYE.p[0], p[1] - EYE.p[1], p[2] - EYE.p[2],
      );
      const inEye = e < 1.02 || (x > 5.7 && p[1] < 1.2) || (p[1] > 1.32 && x > 3.3 && p[2] > 1.12 && p[2] < 2.4);
      if (up && inEye) continue;
      const small = up
        ? .62 + .38 * ss(1.0, 1.9, e)
        : 1;
      const sides = want < 1e-6 ? [1] : [1, -1];
      for (const s of sides) {
        const j1 = 1 + (R() - .5) * .16;
        const q = V(p[0] + (R() - .5) * .05, p[1], p[2] * s), n = gradient(f, q.x, q.y, q.z);
        if (n.x < -.5) continue;
        const atRoot = ROOTS.some(r => Math.hypot(q.x - r[0], q.y - r[1], Math.abs(q.z) - r[2]) < r[3] * 1.22);
        if (up && atRoot) continue;
        // Scales lie back along the head and fan out over the cheeks.
        const back = V(-1, 0, 0);
        back.addScaledVector(n, n.x).normalize();
        const rec = { p: q, back, n, l: size * 1.5 * j1 * small, w: size * .98 * j1 * small };
        rec.r = R();
        rec.ao = occl(f, q.x, q.y, q.z, n.x, n.y, n.z);
        out.push(rec);
      }
    }
    x -= size * .62;
  }
  return out;
}
