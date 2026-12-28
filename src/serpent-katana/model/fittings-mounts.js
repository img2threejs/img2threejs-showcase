// Washers (seppa), the collar (fuchi) and the pommel (kashira) with its blue stone.
import * as THREE from 'three';
import { V, PI, TAU, ss, bend } from './lib/math.js';
import { extrude, mesh } from './lib/geo.js';
import { serpentGeo, carvedHead } from './carve.js';
import { hn, hz, sq, loftS } from './fittings-shape.js';
import { tube } from './fittings-tube.js';

// The washers: thin scalloped plates either side of the guard.
export function buildSeppa(parent, M) {
  const washer = (s0, s1, rn, rz, m) => {
    const pts = [];
    for (let i = 0; i < 480; i++) {
      const a = i / 480 * TAU;
      const k = 1 - .045 * Math.abs(Math.sin(a * 24));
      pts.push(new THREE.Vector2(Math.sin(a) * rz * k, Math.cos(a) * rn * k));
    }
    const g = extrude(new THREE.Shape(pts), s1 - s0, .035, 2);
    g.rotateY(PI / 2);
    g.translate((s0 + s1) / 2, 0, 0);
    mesh(bend(g), m, parent);
  };
  washer(-.23, -.04, 2.3, 1.45, M.gold);
  washer(-.99, -.81, 2.3, 1.5, M.gold);
  washer(
    -.17, -.02, 2.0, 1.18, M.silver,
  );
  washer(
    -1.04, -.93, 2.1, 1.34, M.silver,
  );
}

// The collar: a carved band at the guard end of the handle.
export function buildFuchi(parent, M) {
  const s0 = -2.5, s1 = -1.02;
  const ry = s => hn(s) + .2;
  const rz = s => hz(s) + .2;
  mesh(bend(loftS(s0, s1, ry, rz)), M.carved, parent);
  const P = (s, a, k) => {
    const [c, q] = sq(a);
    return V(s, c * (ry(s) + k), q * (rz(s) + k));
  };
  const around = (s, k, r, m) => tube(
    Array.from({ length: 96 }, (_, i) => P(s, i / 96 * TAU, k)),
    r, m, parent, { n: 200, seg: 10, closed: true },
  );
  around(s0 + .06, .02, .08, M.gold);
  around(s0 + .24, .005, .032, M.silver);
  around(s1 - .07, .02, .075, M.gold);
  // A scaled serpent winds round the collar, its head on the front face.
  const w = [];
  for (let i = 0; i <= 140; i++) {
    const t = i / 140;
    w.push(P(
      -1.74 + .27 * Math.sin(t * TAU * 6) * ss(0, .1, t),
      1.45 + t * TAU * .94, .05,
    ));
  }
  const rad = t => .02 + .2 * (1 - .82 * t);
  mesh(bend(serpentGeo(w, rad, { face: V(0, .1, 1), flat: .6, n: 420 })), M.menuki, parent);
  const head = carvedHead(.075, { crown: true, scales: .8 });
  head.rotateZ(-PI / 2 - .25);
  const at = P(-1.7, 1.45, .12);
  head.translate(at.x, at.y + .12, at.z);
  mesh(bend(head), M.menuki, parent);
}

// The pommel: a carved cap at the far end, with a blue stone in its heart.
export function buildKashira(parent, M) {
  const s1 = -24.55, s0 = -26.35;
  const neck = -25.55;
  const prof = s => s > neck
    ? 1
    : Math.sqrt(Math.max(0, 1 - ((neck - s) / (neck - s0)) ** 2.4));
  mesh(bend(loftS(
    s0, s1,
    s => Math.max(.001, (hn(s) + .19) * prof(s)),
    s => Math.max(.001, (hz(s) + .19) * prof(s)),
    { n: 80 },
  )), M.carved, parent);
  const P = (s, a, k) => {
    const [c, q] = sq(a), f = prof(s);
    return V(
      s,
      c * ((hn(s) + .19) * f + k),
      q * ((hz(s) + .19) * f + k),
    );
  };
  const around = (s, k, r, m) => tube(
    Array.from({ length: 96 }, (_, i) => P(s, i / 96 * TAU, k)),
    r, m, parent, { n: 200, seg: 10, closed: true },
  );
  around(s1 - .06, .015, .085, M.gold);
  around(neck - .02, .01, .055, M.gold);
  around(neck + .16, .004, .026, M.silver);
  for (const f of [1, -1]) {
    // On each cheek of the pommel a serpent coils, head at the heart of the coil.
    const c = [];
    for (let i = 0; i <= 90; i++) {
      const t = i / 90;
      const a = PI * .9 + t * TAU * 1.12, r = 1.22 * (1 - .52 * t);
      const s = -25.42 + Math.cos(a) * r * .58;
      const y = Math.sin(a) * r * .98;
      const k = prof(s);
      const room = Math.pow(
        Math.max(0, 1 - Math.pow(
          Math.min(1, Math.abs(y / ((hn(s) + .19) * k + .001))), 2.3,
        )),
        1 / 2.3,
      );
      const z = f * ((hz(s) + .19) * k * room + .07);
      c.push(V(s, y, z));
    }
    mesh(bend(serpentGeo(c, t => .06 + .17 * ss(0, .75, t), { face: V(0, 0, f), flat: .7, n: 320 })), M.menuki, parent);
    const end = c[90];
    const head = carvedHead(.128, { scales: .8, crown: false });
    head.rotateX(f * PI / 2);
    head.rotateZ(-.5);
    head.translate(end.x - .1, end.y + .02, end.z + f * .1);
    mesh(bend(head), M.menuki, parent);
    for (const s of [1, -1]) {
      const e = V(
        end.x - .1 + .5 * Math.cos(-.5) - s * .2 * Math.sin(.5),
        end.y + .02 + .5 * Math.sin(-.5) + s * .2 * Math.cos(.5),
        end.z + f * .24,
      );
      mesh(bend(new THREE.SphereGeometry(.05, 16, 12).translate(e.x, e.y, e.z)), M.eyeStone, parent);
    }
  }
  // The blue stone at the very end, held by four gold fangs.
  const stone = new THREE.OctahedronGeometry(.34, 1);
  stone.scale(.55, 1, 1);
  stone.translate(s0 + .02, 0, 0);
  mesh(bend(stone), M.eyeStone, parent);
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * TAU + PI / 4;
    const c = Math.cos(a), q = Math.sin(a);
    tube(
      [V(s0 + .28, c * .66, q * .5), V(s0 - .1, c * .46, q * .38), V(s0 - .24, c * .16, q * .14)],
      t => .1 * (1 - t) + .008, M.gold, parent, { n: 20, seg: 10 },
    );
  }
}
