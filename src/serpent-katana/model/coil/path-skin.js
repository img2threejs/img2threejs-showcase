// The blade's skin as a track for something that hugs it: at each place along the blade a smooth closed ring,
// the height above the steel that a body of a given girth needs, and the bilinear lookup both are read through.
import { clamp, lerp, PI, TAU } from '../lib/math.js';
import { section } from '../blade.js';

// One ring: points around it, rings along the blade, and how far the ring stands off the steel.
export const RING_POINTS = 256;
export const SKIN_START = 3, SKIN_STEP = 1.5, SKIN_RINGS = 42;
export const SKIN_OFFSET = .52;
// The girths (cm) the clearance is solved for.
export const GIRTHS = [.02, .2, .38, .56];
const GIRTH_COUNT = 4 + GIRTHS.length;
const CORNER_STEPS = 14, CORNER_PASSES = 26;
const CLEAR_WIDE = 9, CLEAR_PASSES = 40, CLEAR_TRIALS = 22, CLEAR_MAX = 2.5;
const EDGE_AIR = .10, EDGE_SPAN = .7;

// Signed distance from a point to one section of the steel (negative inside).
export function away(poly, x, z) {
  const n = poly.length;
  let d = 1e9, inside = true;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const ex = b[0] - a[0], ez = b[1] - a[1];
    const px = x - a[0], pz = z - a[1];
    const h = clamp((px * ex + pz * ez) / (ex * ex + ez * ez));
    if (ex * pz - ez * px > 0) inside = false;
    d = Math.min(d, Math.hypot(px - ex * h, pz - ez * h));
  }
  return inside ? -d : d;
}

// One smooth closed ring at s: the section's corners rounded, resampled to RING_POINTS, eased, started at the
// middle of the front face, then turned into (foot, outward normal) pairs and the clearances for each girth.
export function ring(s) {
  const e = section(s);
  const poly = [[e.nE, 0], [e.nR, e.t], [e.nM, e.tm], [e.nM + e.peak, 0], [e.nM, -e.tm], [e.nR, -e.t]];
  const n = poly.length, raw = [];
  // The outward normal of the section's side i, as an angle.
  const nrm = i => {
    const a = poly[i % n], b = poly[(i + 1) % n];
    const x = b[0] - a[0], z = b[1] - a[1], l = Math.hypot(x, z);
    return Math.atan2(x / l, -z / l);
  };
  // Walk the corners, rounding each with a turn of radius SKIN_OFFSET.
  for (let i = 0; i < n; i++) {
    const a = nrm((i + n - 1) % n);
    let b = nrm(i);
    while (b - a > PI) b -= TAU;
    while (b - a < -PI) b += TAU;
    for (let j = 0; j <= CORNER_STEPS; j++) {
      const q = lerp(a, b, j / CORNER_STEPS);
      raw.push([poly[i][0] + Math.cos(q) * SKIN_OFFSET, poly[i][1] + Math.sin(q) * SKIN_OFFSET]);
    }
  }
  raw.push(raw[0]);
  // Arc length along the raw ring.
  const L = [0];
  for (let i = 1; i < raw.length; i++) {
    L.push(L[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  }
  const total = L[L.length - 1];
  let P = [];
  // Resample the raw ring to RING_POINTS points, equally spaced by arc length.
  for (let k = 0, i = 1; k < RING_POINTS; k++) {
    const d = k / RING_POINTS * total;
    while (L[i] < d) i++;
    const f = (d - L[i - 1]) / (L[i] - L[i - 1] || 1);
    P.push([lerp(raw[i - 1][0], raw[i][0], f), lerp(raw[i - 1][1], raw[i][1], f)]);
  }
  // The section's corners are eased, so the body rolls over the ridge instead of ticking over it.
  for (let pass = 0; pass < CORNER_PASSES; pass++) {
    P = P.map((p, i) => {
      const a = P[(i + RING_POINTS - 1) % RING_POINTS], b = P[(i + 1) % RING_POINTS];
      return [p[0] * .5 + (a[0] + b[0]) * .25, p[1] * .5 + (a[1] + b[1]) * .25];
    });
  }
  // Begin at the middle of the front face, going towards the spine of the blade.
  let k0 = 0, best = 1e9;
  P.forEach((p, i) => { if (p[1] > 0 && Math.abs(p[0]) < best) { best = Math.abs(p[0]); k0 = i; } });
  const dir = P[(k0 + 1) % RING_POINTS][0] > P[k0][0] ? 1 : -1;
  P = P.map((_, i) => P[(k0 + dir * i + RING_POINTS * 4) % RING_POINTS]);
  // (foot on the steel, outward normal) for each point of the ring.
  const G = P.map((p, i) => {
    const a = P[(i + RING_POINTS - 1) % RING_POINTS], b = P[(i + 1) % RING_POINTS];
    let x = b[1] - a[1], z = -(b[0] - a[0]);
    const l = Math.hypot(x, z);
    x /= l; z /= l;
    if (x * p[0] + z * p[1] < 0) { x = -x; z = -z; }
    return [p[0] - x * SKIN_OFFSET, p[1] - z * SKIN_OFFSET, x, z];
  });
  // For each girth: the least height along the normal at which a body of it is clear of the steel.
  const H = GIRTHS.map(g => {
    let h = G.map(([x, z, nx, nz]) => {
      let a = 0, b = CLEAR_MAX;
      for (let i = 0; i < CLEAR_TRIALS; i++) {
        const m = (a + b) / 2;
        if (away(poly, x + nx * m, z + nz * m) < g) a = m; else b = m;
      }
      return b;
    });
    // Widen the clearance so a body does not catch on a corner, then ease it.
    h = h.map((_, i) => {
      let m = 0;
      for (let k = -CLEAR_WIDE; k <= CLEAR_WIDE; k++) m = Math.max(m, h[(i + k + RING_POINTS) % RING_POINTS]);
      return m;
    });
    for (let pass = 0; pass < CLEAR_PASSES; pass++) {
      h = h.map((v, i) => v * .5 + (h[(i + RING_POINTS - 1) % RING_POINTS] + h[(i + 1) % RING_POINTS]) * .25);
    }
    return h;
  });
  // A little more air over the sharp edge, so the gap there can be seen from the side.
  return G.map((q, i) => {
    const air = EDGE_AIR * Math.exp(-(((P[i][0] - e.nE + SKIN_OFFSET) / EDGE_SPAN) ** 2));
    return [...q, ...H.map(h => h[i] + air)];
  });
}

export const RINGS = Array.from({ length: SKIN_RINGS }, (_, i) => ring(Math.min(64, SKIN_START + i * SKIN_STEP)));
const F = new Float64Array(GIRTH_COUNT);

// The ring at (s, w): s along the blade, w the way round it. Writes the shared F and returns it.
export function foot(s, w) {
  const a = clamp((s - SKIN_START) / SKIN_STEP, 0, SKIN_RINGS - 1.001);
  const i = Math.floor(a), f = a - i;
  const b = (w - Math.floor(w)) * RING_POINTS;
  const j = Math.floor(b) % RING_POINTS, g = b - Math.floor(b), k = (j + 1) % RING_POINTS;
  const A = RINGS[i][j], B = RINGS[i][k];
  const C = RINGS[i + 1][j], D = RINGS[i + 1][k];
  for (let c = 0; c < GIRTH_COUNT; c++) {
    F[c] = (A[c] * (1 - g) + B[c] * g) * (1 - f) + (C[c] * (1 - g) + D[c] * g) * f;
  }
  return F;
}

// Height over the foot just found, for a body whose middle must stay g cm off the steel.
export function over(g) {
  const a = clamp((g - GIRTHS[0]) / (GIRTHS[1] - GIRTHS[0]), 0, GIRTHS.length - 1.001);
  const i = Math.floor(a);
  return lerp(F[4 + i], F[5 + i], a - i) + Math.max(0, g - GIRTHS.at(-1));
}
