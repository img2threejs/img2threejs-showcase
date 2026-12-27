// Surface nets: turns the zero level set of a mirrored field into a smooth high-poly mesh.
// The field is sampled on a grid of cells of size h. Each cell the surface crosses gets one
// vertex at the mean of its edge crossings, and the faces between cells are quads. The mesh is
// mirrored across z = 0 at the end, so only z >= 0 is ever sampled.

const length = (x, y, z) => Math.sqrt(x * x + y * y + z * z);

// The grid is split into blocks of BLOCK cells. A block is "live" when the field at its centre
// is near the surface; only live blocks are meshed, and their corners are sampled on demand.
const BLOCK = 4;
const CUBE = [
  [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
  [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
];
const EDGES = [
  [0, 1], [2, 3], [4, 5], [6, 7],
  [0, 2], [1, 3], [4, 6], [5, 7],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

export function polygonize(
  f, lo, hi, h, slack = 1.7,
) {
  const blocks = [0, 1].map(i => Math.ceil((hi[i] - lo[i]) / h / BLOCK)).concat(Math.ceil(hi[2] / h / BLOCK));
  const nx = blocks[0] * BLOCK + 1, ny = blocks[1] * BLOCK + 1, nz = blocks[2] * BLOCK + 1;
  const at = (i, j, k) => i + nx * (j + ny * k);
  const val = new Float32Array(nx * ny * nz).fill(NaN);
  const X = i => lo[0] + i * h, Y = j => lo[1] + j * h, Z = k => k * h;
  const live = [], half = BLOCK * h / 2, reach = half * 1.74 * slack;
  // Sample the block centres, then the corners of every live block. A corner shared by several
  // blocks is only asked for once.
  for (let c = 0; c < blocks[2]; c++) for (let b = 0; b < blocks[1]; b++) for (let a = 0; a < blocks[0]; a++) {
    const d = f(X(a * BLOCK) + half, Y(b * BLOCK) + half, Z(c * BLOCK) + half);
    const on = Math.abs(d) < reach;
    if (on) live.push([a, b, c]);
    for (let k = 0; k <= BLOCK; k++) for (let j = 0; j <= BLOCK; j++) for (let i = 0; i <= BLOCK; i++) {
      const q = at(a * BLOCK + i, b * BLOCK + j, c * BLOCK + k);
      if (on) { if (!(Math.abs(val[q]) < 1e8)) val[q] = f(X(a * BLOCK + i), Y(b * BLOCK + j), Z(c * BLOCK + k)); }
      else if (val[q] !== val[q]) {
        val[q] = d > 0 ? 1e9 : -1e9;
      }
    }
  }
  // One vertex per cell the surface crosses, at the mean of its edge crossings.
  const cell = new Map(), P = [];
  const key = (i, j, k) => i + nx * (j + ny * k);
  const corner = new Float64Array(8);
  for (const [a, b, c] of live) for (let k = c * BLOCK; k < c * BLOCK + BLOCK; k++) for (let j = b * BLOCK; j < b * BLOCK + BLOCK; j++) for (let i = a * BLOCK; i < a * BLOCK + BLOCK; i++) {
    let neg = 0;
    for (let n = 0; n < 8; n++) { corner[n] = val[at(i + CUBE[n][0], j + CUBE[n][1], k + CUBE[n][2])]; if (corner[n] < 0) neg++; }
    if (!neg || neg === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [p, q] of EDGES) if ((corner[p] < 0) !== (corner[q] < 0)) {
      const t = Math.min(1, Math.max(0, corner[p] / (corner[p] - corner[q])));
      sx += CUBE[p][0] + (CUBE[q][0] - CUBE[p][0]) * t;
      sy += CUBE[p][1] + (CUBE[q][1] - CUBE[p][1]) * t;
      sz += CUBE[p][2] + (CUBE[q][2] - CUBE[p][2]) * t;
      n++;
    }
    cell.set(key(i, j, k), P.length / 3);
    P.push(X(i + sx / n), Y(j + sy / n), Z(k + sz / n));
  }
  const N = P.length / 3, idx = [];
  // Vertex ids on the two sides of the mirror: k < 0 reads the k = 0 cell, and the far side is
  // offset by N.
  const id = (i, j, k, m) => {
    const q = k < 0 ? cell.get(key(i, j, 0)) : cell.get(key(i, j, k));
    return q === undefined ? -1 : (k < 0) !== m ? q + N : q;
  };
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    flip ? idx.push(a, c, b, a, d, c) : idx.push(a, b, c, a, c, d);
  };
  // Each cell that the surface crosses faces its neighbours whose sign differs.
  for (const q of cell.keys()) {
    const i = q % nx, j = Math.floor(q / nx) % ny, k = Math.floor(q / nx / ny);
    const o = val[at(i, j, k)] < 0;
    if (i + 1 < nx && (val[at(i + 1, j, k)] < 0) !== o && j > 0) {
      quad(id(i, j - 1, k - 1, false), id(i, j, k - 1, false), id(i, j, k, false), id(i, j - 1, k, false), !o);
      if (k > 0) quad(id(i, j - 1, k - 1, true), id(i, j, k - 1, true), id(i, j, k, true), id(i, j - 1, k, true), o);
    }
    if (j + 1 < ny && (val[at(i, j + 1, k)] < 0) !== o && i > 0) {
      quad(id(i - 1, j, k - 1, false), id(i, j, k - 1, false), id(i, j, k, false), id(i - 1, j, k, false), o);
      if (k > 0) quad(id(i - 1, j, k - 1, true), id(i, j, k - 1, true), id(i, j, k, true), id(i - 1, j, k, true), !o);
    }
    if (k + 1 < nz && (val[at(i, j, k + 1)] < 0) !== o && i > 0 && j > 0) for (const m of [false, true]) {
      quad(id(i - 1, j - 1, k, m), id(i, j - 1, k, m), id(i, j, k, m), id(i - 1, j, k, m), m ? o : !o);
    }
  }
  // Shading normals from the field, then one step onto the true surface to remove the stair
  // pattern the grid leaves behind.
  const pos = new Float32Array(N * 6), nor = new Float32Array(N * 6);
  const e = h * .8;
  for (let i = 0; i < N; i++) {
    let x = P[i * 3], y = P[i * 3 + 1];
    let z = P[i * 3 + 2];
    const sample = (a, b, c) => f(x + a * e, y + b * e, Math.abs(z + c * e));
    const s0 = sample(1, -1, -1), s1 = sample(-1, -1, 1), s2 = sample(-1, 1, -1), s3 = sample(1, 1, 1);
    let gx = s0 - s1 - s2 + s3, gy = -s0 - s1 + s2 + s3, gz = -s0 + s1 - s2 + s3;
    const l = length(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l;
    const d = Math.max(-h, Math.min(h, f(x, y, z))) * .8;
    x -= gx * d; y -= gy * d; z = Math.max(0, z - gz * d);
    pos.set([x, y, z], i * 3); pos.set([x, y, -z], (i + N) * 3);
    nor.set([gx, gy, gz], i * 3); nor.set([gx, gy, -gz], (i + N) * 3);
  }
  const mesh = { pos, nor, idx: new Uint32Array(idx), half: N };
  return mesh;
}
