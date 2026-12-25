// The butt: a steel cap closing the grip, two gold rings, an ember stone and
// five horn claws that hold it.
import * as THREE from 'three';
import { V, sweep, table } from './weapon-geo.js';
import { hornGeo } from './weapon-head.js';
import { PI, mesh } from './weapon-body-cylinder-helpers.js';

// The last point of the grip centre line, and the direction the butt points.
const END = V(-1.84, -1.18);
const DIR = V(-.78, -.62).normalize();

// Six stations from the end of the leather to the tip of the cap.
const CAP_DEPTH = table([.245, .272, .262, .235, .14, .02]);
const CAP_WIDTH = table([.2, .225, .215, .19, .12, .02]);

export function buildButt(g, M) {
  // Steel cap around the end of the centre line, closing over 0.13 beyond it.
  const cap = [END.clone().addScaledVector(DIR, -.07), END.clone().addScaledVector(DIR, .0), END.clone().addScaledVector(DIR, .07), END.clone().addScaledVector(DIR, .13)];
  g.add(mesh(sweep(cap, { n: 60, m: 80, a: t => t < .02 ? .1 : CAP_DEPTH(t), b: t => t < .02 ? .08 : CAP_WIDTH(t), exp: 2.3 }), M.steel));
  // Two gold rings around the cap.
  for (const [o, k] of [[-.055, 1.02], [.02, 1.045]]) {
    const c = END.clone().addScaledVector(DIR, o);
    g.add(mesh(sweep([c.clone().addScaledVector(DIR, -.012), c, c.clone().addScaledVector(DIR, .012)], {
      n: 14, m: 80,
      a: t => (.262 * k) - .014 * Math.abs(t * 2 - 1) ** 3,
      b: t => (.216 * k) - .014 * Math.abs(t * 2 - 1) ** 3,
      exp: 2.3,
    }), M.gold));
  }
  // Ember stone, held by five horn claws that start on a 0.13 circle and close to 0.05.
  const gem = mesh(new THREE.IcosahedronGeometry(.10, 2), M.ember);
  gem.position.copy(END).addScaledVector(DIR, .19); g.add(gem);
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * PI * 2 + .3, N = V(DIR.y, -DIR.x), o = (r, h) => END.clone().addScaledVector(DIR, h).addScaledVector(N, Math.cos(a) * r).add(V(0, 0, Math.sin(a) * r)).toArray();
    g.add(mesh(hornGeo([o(.13, .08), o(.145, .15), o(.115, .235), o(.05, .285)], .034, { rings: 4, n: 50 }), M.horn));
  }
}
