// Distance-field kit for the dragon head. Every helper is a pure function of
// (x, y, z) in head space; the skull and jaw fields are evaluated at |z| by the
// surface-nets mesher, so the whole head is mirrored about the bore plane.
import * as THREE from 'three';
import { V, clamp, lerp } from './weapon-geo.js';

const { hypot, max, min, abs } = Math;

// Polynomial soft union of two distances over a band of width k.
export const blendIn = (a, b, k) => {
  const h = max(k - abs(a - b), 0) / k;
  return min(a, b) - h * h * k * .25;
};

// Polynomial soft subtraction: a with b carved away, softened over k.
export const blendOut = (a, b, k) => -blendIn(-a, -b, k);

// Approximate ellipsoid distance (IQ bound): centre c, radii r.
export function ellipsoid(x, y, z, cx, cy, cz, rx, ry, rz) {
  x -= cx; y -= cy; z -= cz;
  const k0 = hypot(x / rx, y / ry, z / rz);
  const k1 = hypot(x / rx / rx, y / ry / ry, z / rz / rz);
  return k1 < 1e-6 ? -min(rx, ry, rz) : k0 * (k0 - 1) / k1;
}

// Tapered capsule between a and b, each [x, y, z, radius].
export function capsule(x, y, z, a, b) {
  const X = b[0] - a[0], Y = b[1] - a[1], Z = b[2] - a[2];
  const t = clamp(((x - a[0]) * X + (y - a[1]) * Y + (z - a[2]) * Z) / (X * X + Y * Y + Z * Z));
  return hypot(x - a[0] - X * t, y - a[1] - Y * t, z - a[2] - Z * t) - lerp(a[3], b[3], t);
}

// Distance to a chain of tapered capsules: a polyline of [x, y, z, r] points.
export function polyline(x, y, z, pts) {
  let d = 9;
  for (let i = 1; i < pts.length; i++) d = min(d, capsule(x, y, z, pts[i - 1], pts[i]));
  return d;
}

// Sample a centripetal Catmull-Rom spline into [x, y, z, 0] points for the SDF.
export function spline(pts, count) {
  return new THREE.CatmullRomCurve3(pts.map(p => V(...p))).getPoints(count).map(p => [p.x, p.y, p.z, 0]);
}
