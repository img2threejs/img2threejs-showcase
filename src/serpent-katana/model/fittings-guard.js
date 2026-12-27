// The guard (tsuba): hammered iron, four lobes, cloud openings, a serpent in high relief and sacred marks.
import * as THREE from 'three';
import { V, PI, TAU, ss, bend, curve } from './lib/math.js';
import { extrude, mesh } from './lib/geo.js';
import { serpentGeo, glyphGeo, carvedHead } from './carve.js';
import { TSUBA } from './fittings-shape.js';
import { tube } from './fittings-tube.js';

// The rim: four lobes, each drawn out to a blunt fang point.
const mokko = a =>
  1 - .05 * Math.cos(4 * a) + .05 * Math.pow(Math.abs(Math.cos(2 * a)), 24);

export function buildTsuba(parent, M) {
  const S = TSUBA.s;
  // A point of the guard: r is the fraction of the rim, a the angle, x the offset along the blade.
  const P = (r, a, x = 0) => V(
    S + x,
    Math.cos(a) * TSUBA.rn * r * mokko(a),
    Math.sin(a) * TSUBA.rz * r * mokko(a),
  );
  const ring = (k, x = 0, steps = 128) =>
    Array.from({ length: steps }, (_, i) => P(k, i / steps * TAU, x));

  // The hammered iron plate, with the tang slot and the pierced cloud openings.
  const shape = new THREE.Shape(Array.from({ length: 240 }, (_, i) => {
    const a = i / 240 * TAU, k = mokko(a);
    return new THREE.Vector2(
      Math.sin(a) * TSUBA.rz * k,
      Math.cos(a) * TSUBA.rn * k,
    );
  }));
  const slot = new THREE.Path();
  slot.absellipse(0, 0, .42, 1.5, 0, TAU, true);
  shape.holes.push(slot);
  for (let i = 0; i < 4; i++) {
    const a = PI / 4 + i * PI / 2;
    const hole = new THREE.Path(), pts = [];
    for (let j = 0; j < 40; j++) {
      const t = j / 40 * TAU;
      const r = .5 * (1 + .34 * Math.cos(3 * t));
      // Along and across the rim.
      const u = Math.cos(t) * r * 1.25, v = Math.sin(t) * r * .62;
      const cx = Math.sin(a) * TSUBA.rz * .66;
      const cy = Math.cos(a) * TSUBA.rn * .66;
      pts.push(new THREE.Vector2(
        cx + Math.cos(a) * u + Math.sin(a) * v,
        cy - Math.sin(a) * u + Math.cos(a) * v,
      ));
    }
    hole.setFromPoints(pts.reverse());
    shape.holes.push(hole);
    // The gold lip of each opening, on both faces of the plate.
    for (const x of [-.21, .21]) {
      const lip = pts.map(p => V(S + x, p.y, p.x));
      tube(lip, .045, M.gold, parent, { n: 110, seg: 8, closed: true, side: V(1, 0, 0) });
    }
  }
  const plate = extrude(shape, .46, .07, 3, 96);
  plate.rotateY(PI / 2);
  plate.translate(S, 0, 0);
  // The turn mapped shape x to -z; the outline is symmetric, so only the openings mirror.
  mesh(bend(plate), M.iron, parent);

  // The raised rim, with two gold inlay edges.
  tube(ring(1), .31, M.iron, parent, { n: 320, seg: 22, b: .36, closed: true, side: V(1, 0, 0) });
  for (const x of [-.33, .33]) {
    tube(ring(1.022, x), .05, M.gold, parent, { n: 320, seg: 8, closed: true });
    tube(ring(.93, x * .8), .036, M.gold, parent, { n: 320, seg: 8, closed: true });
    tube(ring(.755, x * .76), .03, M.gold, parent, { n: 320, seg: 8, closed: true });
  }

  for (const f of [1, -1]) {
    // Sacred marks inlaid round the plate.
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * TAU + PI / 16;
      const g = glyphGeo(i + (f > 0 ? 1 : 30), .66, .1);
      g.rotateY(f * PI / 2);
      g.rotateX(a);
      const p = P(.845, a, f * .245);
      g.translate(p.x, p.y, p.z);
      mesh(bend(g), M.gold, parent);
    }

    // A serpent in high relief, coiled round the seat of the blade.
    const pts = [];
    for (let i = 0; i <= 80; i++) {
      const t = i / 80;
      const a = -.35 + t * TAU * .93 * f + (f < 0 ? .7 : 0);
      const k = .56
        + .075 * Math.sin(t * PI * 7) * (1 - ss(.0, .2, .2 - t))
        - .02 * t;
      pts.push(V(
        S + f * (.34 + .07 * Math.sin(t * PI * 11)),
        Math.cos(a) * TSUBA.rn * k,
        Math.sin(a) * TSUBA.rz * k,
      ));
    }
    const rad = curve([
      [0, .27], [.2, .36], [.55, .31], [.85, .17], [1, .025],
    ]);
    mesh(bend(serpentGeo(pts, rad, { face: V(f, 0, 0), flat: .75, n: 500 })), M.tsubaSerpent, parent);

    // Its head, turned inward to watch the blade.
    const h = pts[0], next = pts[4];
    const fwd = h.clone().sub(next).normalize();
    const up = V(f, 0, 0);
    const side = V().crossVectors(fwd, up).normalize();
    const headGeo = carvedHead(.17, { scales: 1 });
    const m4 = new THREE.Matrix4().makeBasis(
      fwd, V().crossVectors(side, fwd).normalize(), side,
    );
    headGeo.applyMatrix4(m4);
    headGeo.translate(h.x + f * .08, h.y, h.z);
    mesh(bend(headGeo), M.tsubaSerpent, parent);
    for (const s of [1, -1]) {
      const e = h.clone()
        .addScaledVector(fwd, .8)
        .addScaledVector(side, s * .25)
        .add(V(f * .14, 0, 0));
      mesh(bend(new THREE.SphereGeometry(.075, 20, 14).translate(e.x, e.y, e.z)), M.eyeStone, parent);
    }
  }
}
