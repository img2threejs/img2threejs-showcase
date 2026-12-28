// The serpent menuki under the wrap, carved scale by scale.
import * as THREE from 'three';
import { V, PI, bend, curve, ss } from './lib/math.js';
import { mesh } from './lib/geo.js';
import { serpentGeo, carvedHead } from './carve.js';
import { hz } from './fittings-shape.js';
import { tube } from './fittings-tube.js';

export function buildMenuki(parent, M, at) {
  for (const [sc, face] of at) {
    // The body: a short serpent lying on the face, head towards the guard.
    const pts = [];
    for (let i = 0; i <= 60; i++) {
      const t = i / 60;
      const s = sc + 1.9 - t * 4.6;
      const y = .7 * Math.sin(t * PI * 2.7 + .2) * ss(0, .2, t);
      const z = face * (hz(s) + .11);
      pts.push(V(s, y, z));
    }
    const rad = curve([
      [0, .24], [.12, .2], [.35, .3], [.7, .19], [1, .022],
    ]);
    mesh(bend(serpentGeo(pts, rad, { face: V(0, 0, face), flat: .55, n: 300 })), M.menuki, parent);
    const head = carvedHead(.14, { scales: 1, crown: false });
    head.rotateX(face * PI / 2 * .55);
    head.translate(pts[0].x - .06, pts[0].y, pts[0].z + face * .12);
    mesh(bend(head), M.menuki, parent);
    for (const f of [-1, 1]) {
      const e = V(
        pts[0].x + .66, pts[0].y + f * .2, pts[0].z + face * .24,
      );
      mesh(bend(new THREE.SphereGeometry(.055, 16, 12).translate(e.x, e.y, e.z)), M.eyeStone, parent);
    }
    // Forked tongue.
    const e = V(
      pts[0].x + 1.1, pts[0].y - .02, pts[0].z + face * .08,
    );
    for (const f of [-1, 1]) {
      tube(
        [e.clone(), e.clone().add(V(.28, f * .04, 0)), e.clone().add(V(.5, f * .2, -face * .02))],
        t => .034 * (1 - .6 * t), M.gold, parent, { n: 20, seg: 8 },
      );
    }
  }
}
