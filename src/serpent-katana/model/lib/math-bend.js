// The arc (sori) that bends the whole sword: a long, gentle circle in the blade's own plane.
// Straight space is [s, n, z]; bendP and unbend turn between it and the bent space.
import { V } from './math-core.js';

// Radius 360 gives a 1.7 cm sori over a 70 cm blade; the guard sits at s = 22.
export const R = 360;
export const S0 = 22;

// Angle of the point s along the arc, measured from the guard.
export const theta = s =>
  (s - S0) / R;

// A point at (s, n, z) in straight space, bent onto the circle. n is measured towards the spine.
export const bendP = (s, n = 0, z = 0, target = V()) => {
  const ang = theta(s);
  const rad = R - n;
  return target.set(rad * Math.sin(ang), R - rad * Math.cos(ang), z);
};

// Rotate a direction in the bend plane by the angle at s.
export const bendD = (s, d) => {
  const ang = theta(s);
  const cs = Math.cos(ang), sn = Math.sin(ang);
  const x = d.x, y = d.y;
  d.x = x * cs - y * sn;
  d.y = x * sn + y * cs;
  return d;
};

// Inverse of bendP: from bent space back to (s, n, z).
export const unbend = (p, target = V()) => {
  const rad = Math.hypot(p.x, R - p.y);
  return target.set(S0 + R * Math.atan2(p.x, R - p.y), R - rad, p.z);
};

// Bend a whole geometry in place, positions and normals together.
export function bend(g) {
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const v = V(), d = V();
  for (let i = 0; i < pos.count; i++) {
    const s = pos.getX(i);
    bendP(s, pos.getY(i), pos.getZ(i), v);
    pos.setXYZ(i, v.x, v.y, v.z);
    if (nor) {
      bendD(s, d.fromBufferAttribute(nor, i));
      nor.setXYZ(i, d.x, d.y, d.z);
    }
  }
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}
