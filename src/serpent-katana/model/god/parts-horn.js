// A grown horn along pts. Rings crowd towards the root; the tip is worn smooth and blunt.
// aS = (t along, around 0..1, ring height 0..1, length, cm).
import * as THREE from 'three';
import { V, lerp, ss, rng, PI, TAU } from '../lib/math.js';
import { fixNormals } from '../lib/geo.js';

export function hornGeo(pts, r0, {
  n = 120, m = 30, rings = 22, flat = .82, seed = 1, side = V(0, 0, 1), blunt = .05,
} = {}) {
  const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), L = c.getLength();
  const R = rng(seed * 71 + 3), F = [];
  let prev = side.clone();
  // Walk the curve once, carrying the binormal so the rings do not twist.
  for (let j = 0; j <= n; j++) {
    const t = Math.pow(j / n, .92), p = c.getPointAt(Math.min(1, t)), T = c.getTangentAt(Math.min(1, t));
    const B = prev.clone().addScaledVector(T, -prev.dot(T)).normalize();
    prev = B;
    F.push([p, V().crossVectors(B, T), B, t, T]);
  }
  const ph = [R() * 9, R() * 9, R() * 9];
  const P = [], A = [], I = [];
  for (let j = 0; j <= n; j++) {
    const [p, N, B, t, T] = F[j];
    const cap = j === n ? 0 : 1;
    const taper = Math.pow(1 - t * (1 - blunt), .82)
      * (1 + .22 * Math.exp(-t / .045));
    for (let i = 0; i <= m; i++) {
      const u = (i % m) / m, a = u * TAU;
      const wob = .35 * Math.sin(a * 2 + ph[0]) + .25 * Math.sin(a * 3 + ph[1]);
      const x = rings * Math.pow(t, .72) + wob * .34 + .55 * Math.sin(t * 21 + ph[2]) + .3 * Math.sin(t * 47 + ph[1]);
      const saw = x - Math.floor(x), ring = Math.pow(Math.sin(PI * Math.pow(saw, .62)), .7);
      const strength = ss(0, .05, t) * Math.pow(1 - t, .8);
      const keel = Math.pow(Math.max(0, Math.cos(a)), 6);
      const bulge = 1 + .1 * keel + .06 * (ring - .6) * strength * (.65 + .5 * Math.sin(t * 33 + ph[0]))
        + .018 * Math.sin(a * 11 + t * 5) * (1 - t);
      const r = r0 * taper * bulge * cap;
      P.push(
        p.x + (N.x * Math.cos(a) + B.x * Math.sin(a) * flat) * r,
        p.y + (N.y * Math.cos(a) + B.y * Math.sin(a) * flat) * r,
        p.z + (N.z * Math.cos(a) + B.z * Math.sin(a) * flat) * r,
      );
      const ringH = lerp(.6, ring, strength);
      A.push(t, u, ringH, L);
    }
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < m; i++) {
    const a = j * (m + 1) + i, b = a + 1, q = a + m + 1, d = q + 1;
    I.push(a, b, q, b, d, q);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('aS', new THREE.Float32BufferAttribute(A, 4));
  g.setIndex(I); g.computeVertexNormals();
  const nor = g.attributes.normal;
  // The seam of the ring: average the two sides so the horn reads as one surface.
  for (let j = 0; j <= n; j++) {
    const a = j * (m + 1), b = a + m;
    const v = V(nor.getX(a) + nor.getX(b), nor.getY(a) + nor.getY(b), nor.getZ(a) + nor.getZ(b)).normalize();
    nor.setXYZ(a, v.x, v.y, v.z); nor.setXYZ(b, v.x, v.y, v.z);
  }
  for (let i = 0; i <= m; i++) { const T = F[n][4]; nor.setXYZ(n * (m + 1) + i, T.x, T.y, T.z); }
  fixNormals(g);
  // The faces must look away from the axis.
  const k = 3 * (m + 1);
  const v = V().fromBufferAttribute(g.attributes.position, k).sub(F[3][0]);
  if (V().fromBufferAttribute(nor, k).dot(v) < 0) {
    const ix = g.index.array;
    for (let t = 0; t < ix.length; t += 3) { const s = ix[t]; ix[t] = ix[t + 1]; ix[t + 1] = s; }
    for (let i = 0; i < nor.count - m - 1; i++) nor.setXYZ(i, -nor.getX(i), -nor.getY(i), -nor.getZ(i));
  }
  return g;
}

// A dorsal spine: unit height, leaning back along +x.
export const spineGeo = () => hornGeo(
  [V(-.05, 0, -.14), V(.02, 0, .2), V(.22, 0, .62), V(.62, 0, 1)],
  .27, { n: 34, m: 16, rings: 6, flat: .6, side: V(0, 1, 0), blunt: .025 },
);
