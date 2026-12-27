// The tiger's head as one carved surface. The skull and lower jaw are lofted through cross-sections traced
// from the reference's side view; brow, cheekbone, whisker pads, lips and ears are worked into them, and a
// few long S-curved locks grow from the ruff and jaw. Everything is symmetric in z.
import * as THREE from 'three';
import { smin, smax, ell, cone, polygon, box, raycast, project, gradient } from './sdf.js';
import { X, Y, P, A } from './px.js';
import { V, curve } from './lib/math.js';
import { BLOCK } from './block.js';
import { baked } from './bake.js';

const hyp = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);

// ---------------------------------------------------------------- lofts
// [px, top py, bottom py, half-width, top exponent, bottom exponent, py of the widest point]
function loft(stations) {
  const col = k => curve(stations.map(s => [X(s[0]), k === 1 || k === 2 || k === 6 ? Y(s[k]) : s[k]]));
  const top = col(1), bot = col(2), wid = col(3), nt = col(4), nb = col(5), mid = col(6);
  const x0 = X(stations[0][0]), x1 = X(stations.at(-1)[0]);
  return (x, y, z) => {
    const xc = Math.max(x0, Math.min(x1, x)), m = mid(xc), dy = y - m;
    const hy = Math.max(.02, dy >= 0 ? top(xc) - m : m - bot(xc)), hz = Math.max(.02, wid(xc)), n = dy >= 0 ? nt(xc) : nb(xc);
    const a = Math.abs(dy) / hy, b = Math.abs(z) / hz;
    const r = Math.pow(Math.pow(a, n) + Math.pow(b, n), 1 / n);
    let d;
    if (r < .05) d = -Math.min(hy, hz);
    else {
      const k = Math.pow(r, 1 - n), gy = Math.pow(a, n - 1) * k / hy, gz = Math.pow(b, n - 1) * k / hz;
      d = (r - 1) / Math.max(.2, hyp(gy, gz)) * .8;
    }
    const out = Math.max(x0 - x, x - x1);
    return out > 0 ? hyp(Math.max(d, 0), out) + Math.min(d, 0) * 0 : d;
  };
}
const skull = loft([
  [716, 92, 200, .22, 2, 2, 150], [735, 62, 236, .60, 2.1, 2.1, 150], [760, 43, 250, .84, 2.2, 2.2, 148], [790, 32, 256, .97, 2.3, 2.3, 142],
  [820, 28, 250, .97, 2.3, 2.3, 130], [845, 29, 228, .89, 2.3, 2.4, 116], [868, 33, 198, .75, 2.3, 2.5, 106], [890, 42, 170, .66, 2.3, 2.6, 106],
  [910, 57, 148, .62, 2.4, 2.6, 106], [932, 72, 138, .58, 3.0, 2.6, 108], [950, 82, 135, .54, 3.0, 2.4, 108], [966, 91, 132, .42, 2.6, 2.2, 108], [983, 101, 124, .14, 2, 2, 110],
]);
const jawLoft = loft([
  [838, 174, 250, .56, 2.2, 2.2, 212], [862, 188, 262, .70, 2.4, 2.2, 222], [885, 200, 263, .62, 2.8, 2.2, 228], [903, 214, 262, .55, 2.8, 2.2, 234],
  [922, 227, 258, .50, 2.8, 2.2, 240], [938, 232, 255, .44, 2.8, 2.2, 242], [950, 236, 251, .30, 2.4, 2, 243], [958, 240, 247, .08, 2, 2, 243],
]);

// ---------------------------------------------------------------- features
const chain = pts => (x, y, a) => {
  let d = 9;
  for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, cone(x, y, a, pts[i], pts[i + 1], pts[i][3], pts[i + 1][3]));
  return d;
};
const pt = (px, py, z, r) => [X(px), Y(py), z, r];
const brow = chain([pt(926, 84, .12, .09), pt(912, 72, .36, .19), pt(890, 63, .65, .22), pt(861, 59, .84, .15), pt(832, 65, .91, .07)]);
const zygoma = chain([pt(906, 116, .36, .06), pt(880, 118, .64, .12), pt(850, 112, .80, .13), pt(818, 110, .86, .09)]);
export const UPPER_LIP = [pt(976, 114, .08, .04), pt(968, 126, .32, .062), pt(953, 135, .51, .072), pt(937, 133, .57, .075), pt(920, 137, .61, .07), pt(906, 148, .62, .066), pt(894, 164, .61, .068), pt(890, 186, .58, .06)];
export const LOWER_LIP = [pt(956, 240, .07, .045), pt(946, 237, .32, .058), pt(932, 231, .49, .064), pt(915, 224, .55, .064), pt(901, 213, .57, .064), pt(892, 200, .58, .072), pt(890, 186, .58, .06)];
export const upperLip = chain(UPPER_LIP), lowerLip = chain(LOWER_LIP);
const web = chain([pt(908, 150, .50, .07), pt(886, 166, .50, .12), pt(880, 190, .50, .13), pt(892, 212, .48, .09)]);

// Small round ear: a cupped shell standing on the back corner of the skull.
const EC = V(X(766), Y(50), .62), EN = V(.74, .06, .66).normalize(), EU = V(-.30, .94, .16);
EU.addScaledVector(EN, -EU.dot(EN)).normalize();
const ES = V().crossVectors(EU, EN);
function ear(x, y, a) {
  const dx = x - EC.x, dy = y - EC.y, dz = a - EC.z;
  const u = dx * EU.x + dy * EU.y + dz * EU.z, s = dx * ES.x + dy * ES.y + dz * ES.z, n = dx * EN.x + dy * EN.y + dz * EN.z;
  const pinch = 1 + Math.max(0, u - .06) * 1.5;
  const outer = ell(s * pinch, u, n, 0, .02, 0, .26, .41, .14), inner = ell(s * pinch, u, n, 0, -.02, .115, .16, .26, .11);
  return smax(outer, -inner, .03);
}
// The hollow of the ear, for darkening it.
export function earCup(x, y, z) {
  const dx = x - EC.x, dy = y - EC.y, dz = Math.abs(z) - EC.z;
  const u = dx * EU.x + dy * EU.y + dz * EU.z, s = dx * ES.x + dy * ES.y + dz * ES.z, n = dx * EN.x + dy * EN.y + dz * EN.z;
  return ell(s * (1 + Math.max(0, u - .08) * .9), u, n, 0, -.02, .09, .135, .23, .12);
}

// Side view of the open mouth.
export const GAPE = [[889, 187], [896, 163], [906, 149], [921, 141], [945, 142], [1004, 134], [1004, 226], [952, 229], [932, 222], [915, 214], [899, 201]].map(([a, b]) => [X(a), Y(b)]);
export const gape = (x, y) => polygon(x, y, GAPE);
// The striking block's room in the mouth: the slimmer seat inside, the full section beyond the teeth.
export function blockRoom(x, y, z) {
  const B = BLOCK;
  const seat = box(x, y, z, B.x0 + .03, B.step + .08, B.seatY0 - .012, B.seatY1 + .05, -B.seatZ - .05, B.seatZ + .05);
  // a slot of shadow is left above and beside it, so the muzzle stands clear instead of draping over
  const full = box(x, y, z, B.step, 8, B.y0 - .012, B.y1 + .085, -B.hz - .045, B.hz + .045);
  return Math.min(seat, full);
}

// ---------------------------------------------------------------- the face
export const EYE = { n: V(.75, .08, .66).normalize(), inner: [916, 95], outer: [873, 76] };
export const GEM_PX = [897, 41];
function face(x, y, z) {
  const a = Math.abs(z);
  let d = skull(x, y, z);
  d = smin(d, jawLoft(x, y, z), .10);
  d = smin(d, cone(x, y, z, A(806, 190), A(836, 268), .64, .42), .2);
  d = smin(d, ell(x, y, a, X(786), Y(172), .70, .48, .70, .28), .22);
  d = smin(d, zygoma(x, y, a), .11);
  d = smin(d, ell(x, y, a, X(945), Y(115), .37, .28, .22, .27), .05);
  d = smin(d, brow(x, y, a), .11);
  d = smin(d, ear(x, y, a), .05);
  // chin tuft
  d = smin(d, ell(x, y, z, X(922), Y(254), 0, .27, .13, .34), .1);
  // the mouth is opened through both jaws, then rimmed with lips
  d = smax(d, -Math.max(gape(x, y), a - 1.3), .045);
  d = smin(d, web(x, y, a), .09);
  d = smin(d, upperLip(x, y, a), .11);
  d = smin(d, lowerLip(x, y, a), .11);
  if (x > X(850) && y > Y(140)) {
    // forehead furrow, bridge wrinkles of the snarl, the split of the lip
    d = smax(d, -cone(x, y, z, [X(914), Y(61), 0], [X(866), Y(31), 0], .012, .03), .05);
    for (const [px, py, w] of [[930, 71.5, .2], [944, 79, .17], [956, 85, .13]]) d = smax(d, -cone(x, y, a, [X(px), Y(py), 0], [X(px - 9), Y(py + 1), w], .017, .012), .022);
    d = smax(d, -cone(x, y, a, A(968, 95, .2), A(934, 92, .34), .016, .01), .025);
  }
  d = smax(d, -cone(x, y, z, A(979, 114), A(964, 138), .016, .016), .02);
  return d;
}

// ---------------------------------------------------------------- mane
// Flame-shaped locks drawn as S-curves in the side view and carved in relief, the way an ivory carver
// would: their outline breaks the back of the head, their ridges stand proud of the cheek.
// Points in px: root, two bends, tip. Then half-width px, relief height, outward flare at the tip.
export const LOCKS = [
  { p: [[826, 62], [790, 48], [752, 84], [710, 46]], w: 17, h: .09, flare: .04 },
  { p: [[844, 88], [802, 70], [766, 128], [706, 84]], w: 23, h: .11, flare: .12 },
  { p: [[850, 120], [808, 100], [772, 172], [702, 126]], w: 25, h: .13, flare: .20 },
  { p: [[854, 154], [818, 138], [782, 216], [702, 172]], w: 26, h: .14, flare: .26 },
  { p: [[864, 182], [828, 174], [798, 246], [712, 214]], w: 26, h: .14, flare: .24 },
  { p: [[874, 208], [846, 204], [812, 276], [734, 252]], w: 25, h: .13, flare: .16 },
  { p: [[892, 228], [868, 234], [846, 292], [784, 278]], w: 21, h: .11, flare: .06 },
  { p: [[872, 150], [850, 148], [840, 206], [796, 204]], w: 13, h: .17, flare: .10 },
  { p: [[936, 243], [922, 250], [930, 280], [896, 290]], w: 13, h: .06, flare: 0 },
  { p: [[900, 236], [884, 250], [884, 284], [856, 296]], w: 12, h: .06, flare: 0 },
];
let cache = null;
export function lockCurves() {
  if (cache) return cache;
  return cache = LOCKS.map(L => {
    const c = new THREE.CatmullRomCurve3(L.p.map(([a, b]) => V(X(a), Y(b), 0)), false, 'centripetal'), n = 24;
    const width = t => L.w / 100 * Math.pow(Math.max(0, 1 - t), .72) * (.5 + .5 * Math.min(1, t * 3.2)) + .012;
    const pts = c.getSpacedPoints(n).map((p, i) => [p.x, p.y, width(i / n), i / n]);
    const box = new THREE.Box2();
    for (const [x, y] of pts) box.expandByPoint(new THREE.Vector2(x, y));
    return { ...L, curve: c, width, pts, box: box.expandByScalar(L.w / 100 + .06) };
  });
}
// The locks as seen from the side: distance to their outline, and the height of the carving there.
const flame = { d: 1, h: 0, flare: 0 };
function mane2(x, y) {
  flame.d = 1; flame.h = 0; flame.flare = 0; flame.u = -2;
  for (const L of lockCurves()) {
    if (x < L.box.min.x || x > L.box.max.x || y < L.box.min.y || y > L.box.max.y) continue;
    let d = 1, lat = 0, w = .1, t = 0;
    for (let i = 0; i < L.pts.length - 1; i++) {
      const p = L.pts[i], q = L.pts[i + 1], ex = q[0] - p[0], ey = q[1] - p[1];
      const k = Math.max(0, Math.min(1, ((x - p[0]) * ex + (y - p[1]) * ey) / (ex * ex + ey * ey)));
      const ox = x - p[0] - ex * k, oy = y - p[1] - ey * k, wi = p[2] + (q[2] - p[2]) * k, di = Math.sqrt(ox * ox + oy * oy) - wi;
      if (di < d) { d = di; w = wi; t = p[3] + (q[3] - p[3]) * k; lat = (ex * oy - ey * ox >= 0 ? 1 : -1) * Math.sqrt(ox * ox + oy * oy); }
    }
    if (d < flame.d) flame.d = d;
    if (d < 0) {
      const u = lat / w, ridge = Math.pow(Math.max(0, 1 - u * u), .6);
      const g = (u + .28) / .2, groove = .032 * Math.exp(-g * g) * Math.min(1, w * 7);
      const h = L.h * ridge * (.45 + .55 * Math.min(1, t * 2.4)) * (1 - .35 * Math.max(0, t - .7) / .3) - groove;
      if (h > flame.h) { flame.h = h; flame.flare = L.flare * t * (.4 + .6 * t); flame.u = u; }
    }
  }
  return flame;
}
// Where a point lies across its lock, 0..1 from edge to edge, or -1 outside every lock: the carver's lines follow it.
export function lockAcross(x, y) {
  const u = mane2(x, y).u;
  return u > -1.5 ? Math.max(0, Math.min(1, (u + 1) / 2)) : -1;
}
// Half-width of the head under each point of the side view; past the outline it thins away.
let widths = null;
const G = { x0: X(690), y0: Y(300), step: .04, nx: 0, ny: 0 };
function widthAt(x, y) {
  if (!widths) {
    G.nx = Math.ceil((X(960) - G.x0) / G.step) + 1; G.ny = Math.ceil((Y(10) - G.y0) / G.step) + 1;
    const hit = new Float32Array(G.nx * G.ny);
    for (let j = 0; j < G.ny; j++) for (let i = 0; i < G.nx; i++)
      hit[i + G.nx * j] = raycast(face, V(G.x0 + i * G.step, G.y0 + j * G.step, 2.2), V(0, 0, -1))?.z ?? -1;
    // spread the edge value outwards, losing thickness with distance
    for (let pass = 0; pass < 24; pass++) {
      const prev = hit.slice();
      for (let j = 1; j < G.ny - 1; j++) for (let i = 1; i < G.nx - 1; i++) {
        const q = i + G.nx * j;
        if (prev[q] >= 0) continue;
        const best = Math.max(prev[q - 1], prev[q + 1], prev[q - G.nx], prev[q + G.nx]);
        if (best >= 0) hit[q] = Math.max(.07, best - .045);
      }
    }
    for (let i = 0; i < hit.length; i++) if (hit[i] < 0) hit[i] = .07;
    // soften the step at the outline
    for (let pass = 0; pass < 3; pass++) {
      const prev = hit.slice();
      for (let j = 1; j < G.ny - 1; j++) for (let i = 1; i < G.nx - 1; i++) { const q = i + G.nx * j; hit[q] = (prev[q] * 4 + prev[q - 1] + prev[q + 1] + prev[q - G.nx] + prev[q + G.nx]) / 8; }
    }
    widths = hit;
  }
  const u = Math.max(0, Math.min(G.nx - 1.001, (x - G.x0) / G.step)), v = Math.max(0, Math.min(G.ny - 1.001, (y - G.y0) / G.step));
  const i = u | 0, j = v | 0, fu = u - i, fv = v - j, q = i + G.nx * j;
  return (widths[q] * (1 - fu) + widths[q + 1] * fu) * (1 - fv) + (widths[q + G.nx] * (1 - fu) + widths[q + G.nx + 1] * fu) * fv;
}
const CREASES = [
  [[918, 56], [896, 48], [870, 46], [846, 52], .040], [[934, 72], [922, 80], [916, 92], [917, 100], .024],
  [[946, 80], [934, 89], [928, 100], [930, 108], .022], [[957, 86], [948, 94], [944, 104], [948, 110], .018],
  [[972, 126], [950, 124], [930, 130], [912, 148], .024], [[902, 108], [884, 122], [874, 142], [872, 160], .024],
].map(([a, b, c, d, depth]) => {
  const curve = new THREE.CatmullRomCurve3([a, b, c, d].map(([p, q]) => V(X(p), Y(q), 0)), false, 'centripetal');
  return { pts: curve.getSpacedPoints(14), depth };
});
function creased(d, x, y, a) {
  if (x < X(832) || a < .12 || Math.abs(d) > .09) return d;
  let cut = 0;
  for (const C of CREASES) {
    let best = .0036;
    for (let i = 0; i < 14; i++) {
      const p = C.pts[i], q = C.pts[i + 1], ex = q.x - p.x, ey = q.y - p.y;
      const t = Math.max(0, Math.min(1, ((x - p.x) * ex + (y - p.y) * ey) / (ex * ex + ey * ey)));
      const ox = x - p.x - ex * t, oy = y - p.y - ey * t, r = ox * ox + oy * oy;
      if (r < best) { best = r; C.at = (i + t) / 14; }
    }
    if (best < .0036) cut = Math.max(cut, C.depth * Math.exp(-best / .0007) * Math.sin(Math.PI * (.08 + .84 * C.at)));
  }
  return d + cut;
}
function furred(x, y, z) {
  let d = face(x, y, z);
  if (x > X(950) || d > .6) return d;
  const F = mane2(x, y);
  if (F.d > .1) return d;
  const w = widthAt(x, y) - .025 + F.h + F.flare;
  const slab = smax(F.d, (Math.abs(z) - w) * .7, .035);
  // near the crown the carving must follow the dome, or it shows from the front as a flat shelf
  const lim = .11 + .6 * Math.max(0, Math.min(1, (Y(56) - y) / 1.1));
  return smin(d, smax(slab, d - lim, .05), .022);
}

// ---------------------------------------------------------------- hollows: eye sockets, crystal seat, block
// A dark throat behind the block, so the open mouth never shows daylight.
const throat = (x, y, z) => Math.max(gape(x, y) + .02, Math.abs(z) - .2, x - X(942));
const carved = (x, y, z) => Math.min(smax(creased(furred(x, y, z), x, y, Math.abs(z)), -blockRoom(x, y, z), .02), throat(x, y, z));
const measureEye = () => {
  const ahead = EYE.n, hit = ([px, py]) => raycast(carved, P(px, py, .5).addScaledVector(ahead, 2), ahead.clone().negate()) ?? project(carved, P(px, py, .5));
  const inner = hit(EYE.inner), outer = hit(EYE.outer), c = inner.clone().add(outer).multiplyScalar(.5);
  const along = outer.clone().sub(inner), len = along.length();
  along.normalize();
  const n = ahead.clone().addScaledVector(along, -ahead.dot(along)).normalize();
  const up = V().crossVectors(n, along).normalize();
  if (up.y < 0) up.negate();
  return { inner, outer, c, along, n, up, len };
};
const measureGem = () => {
  const n = V(.52, .854, 0).normalize();
  const p = raycast(carved, P(...GEM_PX).addScaledVector(n, 2), n.clone().negate()) ?? project(carved, P(...GEM_PX));
  const normal = gradient(carved, p, .06);
  normal.z = 0; normal.normalize();
  return { p, n: normal, t: V(normal.y, -normal.x, 0) };
};
// Measured once; a baked page carries the answers as plain numbers.
const frame = (name, measure) => Object.fromEntries(Object.entries(baked(name, () => Object.fromEntries(Object.entries(measure()).map(([k, v]) => [k, v.isVector3 ? v.toArray() : v]))))
  .map(([k, v]) => [k, Array.isArray(v) ? V(...v) : v]));
export const eyeFrame = frame('eyeFrame', measureEye);
export const gemFrame = frame('gemFrame', measureGem);
// The spirit's head: the same carving, but its mouth holds no block. It has a throat and a tongue instead.
const tongue = (x, y, z) => smin(
  cone(x, y * 1.0, z * .55, A(868, 232), A(912, 230), .11, .09),
  cone(x, y, z * .62, A(912, 230), A(946, 214), .085, .035), .08);
const opened = (x, y, z) => {
  let d = creased(furred(x, y, z), x, y, Math.abs(z));
  d = smax(d, -ell(x, y, z, X(905), Y(186), 0, .55, .40, .40), .08);
  // cheek skin over the corners of the gape, so the open mouth is a round maw from the front, not a box
  const round = Math.hypot(z / .43, (y - Y(183)) / .43) - 1;
  d = smin(d, Math.max(gape(x, y) + .015, -round * .36, Math.abs(z) - .6, x - X(924), X(884) - x), .07);
  return smin(d, tongue(x, y, z), .05);
};
export function spiritSDF(x, y, z) { return sockets(opened(x, y, z), x, y, z); }
export function headSDF(x, y, z) { return sockets(carved(x, y, z), x, y, z); }
function sockets(d, x, y, z) {
  const a = Math.abs(z), E = eyeFrame;
  let dx = x - E.c.x, dy = y - E.c.y, dz = a - E.c.z;
  if (dx * dx + dy * dy + dz * dz < .2) {
    const u = dx * E.along.x + dy * E.along.y + dz * E.along.z, v = dx * E.up.x + dy * E.up.y + dz * E.up.z, w = dx * E.n.x + dy * E.n.y + dz * E.n.z;
    d = smax(d, -ell(u, v, w, 0, 0, .02, E.len * .56, .10, .095), .022);
  }
  const G = gemFrame;
  dx = x - G.p.x; dy = y - G.p.y; dz = z - G.p.z;
  if (dx * dx + dy * dy + dz * dz < .2) {
    const u = dx * G.t.x + dy * G.t.y, w = dx * G.n.x + dy * G.n.y;
    d = smax(d, -ell(u, dz, w, 0, 0, .03, .235, .185, .09), .025);
  }
  return d;
}
