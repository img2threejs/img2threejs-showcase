// Signed distance primitives, in centimetres. A field is a function (x, y, z >= 0) -> distance.
// The head is mirrored across z = 0, so a field is only ever asked for z >= 0.

// Smooth minimum: the two shapes blend over a band of k.
export const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * .25;
};
// Smooth maximum, the same blend with the roles turned round.
export function smax(a, b, k) {
  return -smin(-a, -b, k);
}

const length = (x, y, z) => Math.sqrt(x * x + y * y + z * z);

// A ball of radius r about (cx, cy, cz).
export const ball = (x, y, z, cx, cy, cz, r) => length(x - cx, y - cy, z - cz) - r;

// An ellipsoid with radii (rx, ry, rz) about (cx, cy, cz).
export function ell(x, y, z, cx, cy, cz, rx, ry, rz) {
  const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz;
  const k0 = length(a, b, c), k1 = length(a / rx, b / ry, c / rz);
  if (k1 < 1e-6) return -Math.min(rx, ry, rz);
  return k0 * (k0 - 1) / k1;
}

// A capsule from a to b whose radius runs from ra to rb.
export function cap(x, y, z, ax, ay, az, bx, by, bz, ra, rb = ra) {
  const px = x - ax, py = y - ay, pz = z - az;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const along = (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz);
  const t = Math.min(1, Math.max(0, along));
  return length(px - dx * t, py - dy * t, pz - dz * t) - (ra + (rb - ra) * t);
}

// A ring of radius R and thickness r around the unit axis n through c, squashed by q along the
// unit axis m. The squash is applied to the ring's own plane, not to the axis.
export function ring(x, y, z, c, n, m, R, r, q = 1) {
  const px = x - c[0], py = y - c[1], pz = z - c[2];
  const h = px * n[0] + py * n[1] + pz * n[2];
  let u = px * m[0] + py * m[1];
  u += pz * m[2];
  const rx = px - h * n[0] - u * m[0], ry = py - h * n[1] - u * m[1], rz = pz - h * n[2] - u * m[2];
  const v = length(rx, ry, rz);
  u /= q;
  const rad = Math.hypot(u, v) - R;
  return Math.hypot(rad, h) - r;
}
