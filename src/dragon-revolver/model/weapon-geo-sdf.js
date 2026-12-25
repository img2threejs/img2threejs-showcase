// Naive surface nets over a signed-distance field f(x, y, |z|) that is symmetric in z.
import * as THREE from 'three';

// The twelve cube edges as pairs of corner bits: bit 0 = x, bit 1 = y, bit 2 = z.
const CUBE_EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

// Evaluate the field on a grid; only the +z side is needed, then mirrored.
function sampleGrid(f, [x0, y0, x1, y1, z1], h) {
  const nx = Math.ceil((x1 - x0) / h) + 1, ny = Math.ceil((y1 - y0) / h) + 1;
  const hz = Math.ceil(z1 / h), nz = 2 * hz + 1;
  const G = new Float32Array(nx * ny * nz);
  const id = (i, j, k) => i + nx * (j + ny * k);
  for (let k = 0; k <= hz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v = f(x0 + i * h, y0 + j * h, k * h);
    G[id(i, j, hz + k)] = v;
    G[id(i, j, hz - k)] = v;
  }
  return { nx, ny, nz, hz, G, id };
}

// One vertex per sign-changing cube, at the mean of its edge crossings.
function marchGrid({ nx, ny, nz, hz, G, id }, h, x0, y0) {
  const M = new Int32Array(G.length).fill(-1), P = [], I = [], c = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let m = 0;
    for (let q = 0; q < 8; q++) {
      c[q] = G[id(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))];
      if (c[q] < 0) m |= 1 << q;
    }
    if (!m || m === 255) continue;
    let X = 0, Y = 0, Z = 0, n = 0;
    for (const [a, b] of CUBE_EDGES) if ((c[a] < 0) !== (c[b] < 0)) {
      const t = c[a] / (c[a] - c[b]);
      X += (a & 1) + t * ((b & 1) - (a & 1));
      Y += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1));
      Z += (a >> 2) + t * ((b >> 2) - (a >> 2));
      n++;
    }
    M[id(i, j, k)] = P.length / 3;
    P.push(x0 + (i + X / n) * h, y0 + (j + Y / n) * h, (k - hz + Z / n) * h);
  }
  // Quads between neighbouring sign changes, wound by which side is inside.
  const quad = (a, b, c, d, s) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; s ? I.push(a, b, c, a, c, d) : I.push(a, c, b, a, d, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v = G[id(i, j, k)] < 0;
    if (v !== (G[id(i + 1, j, k)] < 0)) quad(M[id(i, j - 1, k - 1)], M[id(i, j, k - 1)], M[id(i, j, k)], M[id(i, j - 1, k)], v);
    if (v !== (G[id(i, j + 1, k)] < 0)) quad(M[id(i - 1, j, k - 1)], M[id(i - 1, j, k)], M[id(i, j, k)], M[id(i, j, k - 1)], v);
    if (v !== (G[id(i, j, k + 1)] < 0)) quad(M[id(i - 1, j - 1, k)], M[id(i, j - 1, k)], M[id(i, j, k)], M[id(i - 1, j, k)], v);
  }
  return { P, I };
}

// Normals from the field gradient, not from the triangles: much smoother on an SDF.
function fieldNormals(P, f, h) {
  const N = new Float32Array(P.length), e = h * .6, F = (x, y, z) => f(x, y, Math.abs(z));
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i], y = P[i + 1], z = P[i + 2];
    const a = F(x + e, y, z) - F(x - e, y, z);
    const b = F(x, y + e, z) - F(x, y - e, z);
    const d = F(x, y, z + e) - F(x, y, z - e);
    const l = Math.hypot(a, b, d) || 1;
    N[i] = a / l; N[i + 1] = b / l; N[i + 2] = d / l;
  }
  return N;
}

export function sdfMesh(f, bounds, h) {
  const grid = sampleGrid(f, bounds, h);
  const { P, I } = marchGrid(grid, h, bounds[0], bounds[1]);
  const N = fieldNormals(P, f, h);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setIndex(I);
  return g;
}
