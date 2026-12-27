// Signed distance primitives and a narrow-band surface-nets mesher.
// Organic forms (tiger head, paw, spirit body) are smooth unions meshed once at load.
import * as THREE from 'three';

// Math.hypot is several times slower than this in V8, and these run millions of times.
const hyp = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);

export const smin = (a, b, k) => {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * .25;
};
export const smax = (a, b, k) => -smin(-a, -b, k);

export function ell(x, y, z, cx, cy, cz, rx, ry, rz) {
  const px = x - cx, py = y - cy, pz = z - cz;
  const k0 = Math.sqrt((px / rx) ** 2 + (py / ry) ** 2 + (pz / rz) ** 2);
  const k1 = Math.sqrt((px / (rx * rx)) ** 2 + (py / (ry * ry)) ** 2 + (pz / (rz * rz)) ** 2);
  return k1 < 1e-9 ? -Math.min(rx, ry, rz) : k0 * (k0 - 1) / k1;
}
// Capsule whose radius changes from ra to rb.
export function cone(x, y, z, a, b, ra, rb) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  const t = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return hyp(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
}
// 2D polygon distance (negative inside), for carving a side-view profile through the whole depth.
export function polygon(x, y, pts) {
  let d = 1e18, s = 1;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const ex = pts[j][0] - pts[i][0], ey = pts[j][1] - pts[i][1], wx = x - pts[i][0], wy = y - pts[i][1];
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
    d = Math.min(d, (wx - ex * t) ** 2 + (wy - ey * t) ** 2);
    const c1 = y >= pts[i][1], c2 = y < pts[j][1], c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * Math.sqrt(d);
}
export function box(x, y, z, x0, x1, y0, y1, z0, z1) {
  const dx = Math.max(x0 - x, x - x1), dy = Math.max(y0 - y, y - y1), dz = Math.max(z0 - z, z - z1);
  return hyp(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dy, dz), 0);
}

export function gradient(f, p, e = .004) {
  return new THREE.Vector3(
    f(p.x + e, p.y, p.z) - f(p.x - e, p.y, p.z),
    f(p.x, p.y + e, p.z) - f(p.x, p.y - e, p.z),
    f(p.x, p.y, p.z + e) - f(p.x, p.y, p.z - e)).normalize();
}
// Move a point onto the surface.
export function project(f, p, lift = 0) {
  const q = p.clone();
  for (let i = 0; i < 8; i++) {
    const d = f(q.x, q.y, q.z) - lift;
    q.addScaledVector(gradient(f, q), -d);
    if (Math.abs(d) < 1e-4) break;
  }
  return q;
}
// First surface hit from o along dir, or null.
export function raycast(f, o, dir, max = 12) {
  let t = 0;
  for (let i = 0; i < 300 && t < max; i++) {
    const d = f(o.x + dir.x * t, o.y + dir.y * t, o.z + dir.z * t);
    if (d < .002) return o.clone().addScaledVector(dir, t);
    t += Math.max(.004, d * .7);
  }
  return null;
}

export function surfaceNets(f, min, max, h) {
  const B = 4;
  const nx = Math.ceil((max[0] - min[0]) / h) + 1, ny = Math.ceil((max[1] - min[1]) / h) + 1, nz = Math.ceil((max[2] - min[2]) / h) + 1;
  const vals = new Float32Array(nx * ny * nz).fill(NaN);
  const at = (i, j, k) => i + nx * (j + ny * k);
  const live = [];
  for (let bk = 0; bk < nz - 1; bk += B) for (let bj = 0; bj < ny - 1; bj += B) for (let bi = 0; bi < nx - 1; bi += B) {
    const d = f(min[0] + (bi + B / 2) * h, min[1] + (bj + B / 2) * h, min[2] + (bk + B / 2) * h);
    if (Math.abs(d) > B * h * 1.5) {
      for (let k = bk; k <= Math.min(bk + B, nz - 1); k++) for (let j = bj; j <= Math.min(bj + B, ny - 1); j++)
        for (let i = bi; i <= Math.min(bi + B, nx - 1); i++) if (Number.isNaN(vals[at(i, j, k)])) vals[at(i, j, k)] = d;
    } else live.push([bi, bj, bk]);
  }
  const done = new Uint8Array(nx * ny * nz);
  for (const [bi, bj, bk] of live)
    for (let k = bk; k <= Math.min(bk + B, nz - 1); k++) for (let j = bj; j <= Math.min(bj + B, ny - 1); j++)
      for (let i = bi; i <= Math.min(bi + B, nx - 1); i++) {
        const q = at(i, j, k);
        if (!done[q]) { done[q] = 1; const v = f(min[0] + i * h, min[1] + j * h, min[2] + k * h); vals[q] = v === 0 ? 1e-6 : v; }
      }

  const cell = new Int32Array(nx * ny * nz).fill(-1), P = [];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) { v[c] = vals[at(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2 & 1))]; if (v[c] < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let x = 0, y = 0, z = 0, n = 0;
    for (const [a, b] of EDGES) {
      if ((v[a] < 0) === (v[b] < 0)) continue;
      const t = v[a] / (v[a] - v[b]);
      x += (a & 1) + ((b & 1) - (a & 1)) * t; y += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; z += (a >> 2 & 1) + ((b >> 2 & 1) - (a >> 2 & 1)) * t; n++;
    }
    cell[at(i, j, k)] = P.length / 3;
    P.push(min[0] + (i + x / n) * h, min[1] + (j + y / n) * h, min[2] + (k + z / n) * h);
  }
  const I = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    flip ? I.push(a, c, b, b, c, d) : I.push(a, b, c, b, d, c);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = vals[at(i, j, k)] < 0;
    if (s !== (vals[at(i + 1, j, k)] < 0)) quad(cell[at(i, j - 1, k - 1)], cell[at(i, j, k - 1)], cell[at(i, j - 1, k)], cell[at(i, j, k)], !s);
    if (s !== (vals[at(i, j + 1, k)] < 0)) quad(cell[at(i - 1, j, k - 1)], cell[at(i - 1, j, k)], cell[at(i, j, k - 1)], cell[at(i, j, k)], !s);
    if (s !== (vals[at(i, j, k + 1)] < 0)) quad(cell[at(i - 1, j - 1, k)], cell[at(i, j - 1, k)], cell[at(i - 1, j, k)], cell[at(i, j, k)], !s);
  }
  // Snap onto the true surface and take normals from the field, so the mesh reads as carved, not faceted.
  // One four-point gradient serves both: it keeps the field reads per vertex low.
  const N = new Float32Array(P.length), e = h * .35;
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i], y = P[i + 1], z = P[i + 2];
    const a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), d = f(x + e, y + e, z + e);
    let gx = a - b - c + d, gy = -a - b + c + d, gz = -a + b - c + d;
    const l = hyp(gx, gy, gz) || 1;
    gx /= l; gy /= l; gz /= l;
    const dist = (a + b + c + d) / 4;
    if (Math.abs(dist) < h) { P[i] -= gx * dist; P[i + 1] -= gy * dist; P[i + 2] -= gz * dist; }
    N[i] = gx; N[i + 1] = gx || gy || gz ? gy : 1; N[i + 2] = gz;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.setIndex(I);
  geo.computeBoundingSphere();
  return geo;
}

// Cheap ambient occlusion read from the field itself.
export function occlusion(f, p, n, step = .07) {
  let o = 0, w = 1;
  for (let i = 1; i <= 3; i++) {
    const r = i * step * 1.5;
    o += w * Math.max(0, r - f(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r)) / r;
    w *= .62;
  }
  return Math.max(0, 1 - o * .64);
}
