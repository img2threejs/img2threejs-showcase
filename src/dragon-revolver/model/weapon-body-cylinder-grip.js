// The grip: a swept superellipse of quilted leather, a steel strap through the
// middle, gold side strips, studs on the quilt crossings, and a bolster.
import * as THREE from 'three';
import { V, sweep, table } from './weapon-geo.js';
import { PI, mesh } from './weapon-body-cylinder-helpers.js';
import { buildButt } from './weapon-body-cylinder-butt.js';

// Centre line of the grip, from inside the frame down to the butt.
const LINE = [V(-1.10, .12), V(-1.15, -.2), V(-1.27, -.56), V(-1.50, -.92), V(-1.84, -1.18)];

// Seven even stations along the length: half depth (side view) and half width (z).
const DEPTH = table([.10, .18, .235, .23, .215, .24, .255]);
const WIDTH = table([.10, .15, .185, .18, .17, .175, .19]);

// Quilting is real geometry: two sets of diagonal seams, 9 along the grip and 6
// around, giving pillows 0.017 high with sharp valleys.
const triangle = x => Math.abs(((x % 1) + 1) % 1 - .5) * 2;
const quilt = (t, u) => { const A = t * 9 + u * 6, B = t * 9 - u * 6, k = Math.min(triangle(A), triangle(B)); return .017 * Math.pow(k, .55) - .012; };

// Gold studs where the quilt seams cross, on both sides. Each stud sits on the
// leather surface: the sweep frame's point plus its N and B axes, scaled by the
// superellipse coordinates of the seam crossing.
function addStuds(g, strap, M) {
  const frames = strap.userData.frames, points = [];
  for (let i = 0; i < 18; i++) for (let q = 0; q < 12; q++) {
    if ((i + q) % 2) continue;
    const t = (i + 1) / 18, u = q / 12;
    if (Math.abs(Math.sin(u * 2 * PI)) < .4 || t > .97 || t < .22) continue;
    const frame = frames[Math.round(t * 120)], exponent = 2 / 2.3, signedPow = x => Math.sign(x) * Math.abs(x) ** exponent;
    const cn = signedPow(Math.cos(u * 2 * PI)), cb = signedPow(Math.sin(u * 2 * PI));
    points.push(frame[0].clone().addScaledVector(frame[1], cn * (DEPTH(t) - .010)).addScaledVector(frame[2], cb * (WIDTH(t) - .010)));
  }
  const studs = new THREE.InstancedMesh(new THREE.SphereGeometry(.0165, 18, 12), M.gold, points.length);
  points.forEach((p, i) => studs.setMatrixAt(i, new THREE.Matrix4().setPosition(p)));
  g.add(studs);
}

// Gold bolster ring where the leather meets the frame.
function addBolster(g, M) {
  const c = new THREE.CatmullRomCurve3(LINE, false, 'centripetal');
  for (const [t, k, h, m] of [[.245, 1.0, .030, M.steel], [.215, 1.03, .014, M.gold], [.277, 1.03, .014, M.gold]]) {
    const p = c.getPointAt(t), d = c.getTangentAt(t);
    g.add(mesh(sweep([p.clone().addScaledVector(d, -h), p, p.clone().addScaledVector(d, h)], {
      n: 20, m: 90,
      a: q => .212 * k + .016 * Math.sqrt(Math.max(0, 1 - (q * 2 - 1) ** 2)),
      b: q => .178 * k + .016 * Math.sqrt(Math.max(0, 1 - (q * 2 - 1) ** 2)),
      exp: 2.6,
    }), m));
  }
}

export function buildGrip(M) {
  const g = new THREE.Group();
  // Leather body.
  g.add(mesh(sweep(LINE, { n: 420, m: 300, a: DEPTH, b: WIDTH, exp: 2.3, mod: quilt }), M.leather));
  // Steel strap through the middle, seen from the front and the back.
  const strap = sweep(LINE, { n: 120, m: 64, a: t => DEPTH(t) + .022, b: () => .062, exp: 7, uvs: [1, 1] });
  g.add(mesh(strap, M.steel));
  // A thin gold strip on each side of the strap.
  for (const z of [.066, -.066]) g.add(mesh(sweep(LINE.map(p => p.clone().setZ(z)), { n: 160, m: 64, a: t => DEPTH(t) + .012, b: () => .008, exp: 3 }), M.gold));
  addStuds(g, strap, M);
  addBolster(g, M);
  buildButt(g, M);
  return g;
}
