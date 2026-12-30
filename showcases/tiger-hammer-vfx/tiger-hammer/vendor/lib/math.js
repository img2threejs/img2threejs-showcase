// Shared math: easing, seeded PRNG, and the sword's one arc.
// Everything is modelled in "straight space" (x = arc length s, y = normal offset
// towards the spine, z = towards the viewer) and then bent onto a circle of radius R.
import * as THREE from 'three';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
export const lerp = (a, b, t) => a + (b - a) * t;
export const PI = Math.PI, TAU = Math.PI * 2;

export function rng(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Piecewise smooth curve through [x, y] stops (monotone x).
export const curve = stops => x => {
  const n = stops.length;
  if (x <= stops[0][0]) return stops[0][1];
  if (x >= stops[n - 1][0]) return stops[n - 1][1];
  let i = 1; while (x > stops[i][0]) i++;
  const p0 = stops[Math.max(0, i - 2)], p1 = stops[i - 1], p2 = stops[i], p3 = stops[Math.min(n - 1, i + 1)];
  const h = p2[0] - p1[0], t = (x - p1[0]) / h;
  const m1 = (p2[1] - p0[1]) / (p2[0] - p0[0]) * h, m2 = (p3[1] - p1[1]) / (p3[0] - p1[0]) * h;
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * m2;
};

// --- The arc ----------------------------------------------------------------
export const R = 15, S0 = 1.8;
export const theta = s => (s - S0) / R;
export const bendP = (s, n = 0, z = 0, out = V()) => {
  const a = theta(s), r = R - n;
  return out.set(r * Math.sin(a), R - r * Math.cos(a), z);
};
// Rotate a straight-space direction into bent space at arc length s.
export const bendD = (s, d) => {
  const a = theta(s), c = Math.cos(a), q = Math.sin(a), x = d.x, y = d.y;
  d.x = x * c - y * q; d.y = x * q + y * c;
  return d;
};
export function bend(g) {
  const p = g.attributes.position, n = g.attributes.normal, v = V(), d = V();
  for (let i = 0; i < p.count; i++) {
    const s = p.getX(i);
    bendP(s, p.getY(i), p.getZ(i), v);
    p.setXYZ(i, v.x, v.y, v.z);
    if (n) { bendD(s, d.fromBufferAttribute(n, i)); n.setXYZ(i, d.x, d.y, d.z); }
  }
  g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}
// Put a rigid object at arc position (s, n, z), following the arc's tangent.
export function place(obj, s, n = 0, z = 0) {
  bendP(s, n, z, obj.position); obj.rotation.z = theta(s);
  return obj;
}
// A group that slides along the arc: set(ds, dn) moves it ds along the blade and dn towards the spine.
export function slider() {
  const outer = new THREE.Group(), turn = new THREE.Group(), inner = new THREE.Group();
  turn.position.set(0, R, 0); inner.position.set(0, -R, 0); turn.add(inner); outer.add(turn);
  outer.body = inner;
  outer.set = (ds, dn = 0, dz = 0) => { turn.rotation.z = ds / R; outer.position.set(-dn * Math.sin(ds / R), dn, dz); };
  return outer;
}
