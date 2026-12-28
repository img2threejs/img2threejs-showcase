// A tube swept along a curve: an ellipse (or superellipse) section that can vary along the length.
import * as THREE from 'three';
import { V, TAU } from './math.js';
import { surf } from './geo.js';

// pts: control points. a(t), b(t) are the radii in the bend plane and sideways.
// `mod(v, u)` adds a bump to both radii; `closed` joins the ends.
export function sweep(pts, {
  n = 80, m = 20, a, b = a, side = V(0, 0, 1), exp = 2, mod = null, closed = false,
} = {}) {
  const path = new THREE.CatmullRomCurve3(pts, closed, 'centripetal');
  const length = path.getLength();
  const frames = [];
  const radiusAt = typeof a === 'function' ? a : () => a;
  const radius2At = typeof b === 'function' ? b : () => b;
  // Walk the curve, carrying the side vector along so the section never twists suddenly.
  let carry = side.clone();
  for (let j = 0; j <= n; j++) {
    const t = j / n;
    const p = path.getPointAt(t);
    const T = path.getTangentAt(t);
    const B = carry.clone().addScaledVector(T, -carry.dot(T)).normalize();
    carry = B;
    frames.push([p, V().crossVectors(B, T), B, radiusAt(t), radius2At(t)]);
  }
  // Superellipse: exp 2 is an ellipse, higher values square the section off.
  const power = 2 / exp;
  const shape = x => Math.sign(x) * Math.pow(Math.abs(x), power);
  const g = surf(m, n, (u, v) => {
    const [p, N, B, ra, rb] = frames[Math.round(v * n)];
    const angle = u * TAU;
    const bump = mod ? mod(v, u) : 0;
    const x = shape(Math.cos(angle)) * (ra + bump);
    const y = shape(Math.sin(angle)) * (rb + bump);
    return [p.x + N.x * x + B.x * y, p.y + N.y * x + B.y * y, p.z + N.z * x + B.z * y];
  }, { closed: true, uv: (u, v) => [u, v * length] });
  return g;
}
