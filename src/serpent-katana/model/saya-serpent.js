// The gilded serpent wound along the scabbard, its head seen from above by the mouth, and the
// gilt brow, jaw, eye and tongue lines that make the head read against the black lacquer.
import * as THREE from 'three';
import { V, lerp, ss, PI, TAU, bend, curve } from './lib/math.js';
import { mesh } from './lib/geo.js';
import { serpentGeo, carvedHead } from './carve.js';
import { tube } from './saya-rope.js';
import { ry, rz, faceZ } from './saya-section.js';

export function buildSayaSerpent(M, g) {
  // The body: a gentle S down the front face, from just past the head to a tail near the end.
  const pts = [];
  for (let i = 0; i <= 150; i++) {
    const t = i / 150;
    const s = lerp(8.3, 68.5, t);
    const amp = .5 * ss(0, .07, t) * (1 - .35 * t);   // the S fades in, then settles
    const sec = amp * Math.sin((s - 8.3) / 10.4 * TAU + .0) + .02;
    const y = sec * ry(s);
    const z = faceZ(sec) * rz(s) + .05;
    pts.push(V(s, y, z));
  }
  const body = curve([
    [0, .72], [.06, .7], [.2, .86], [.5, .72], [.8, .4], [1, .03],
  ]);
  const serpent = serpentGeo(pts, body, { face: V(0, 0, 1), flat: .42, n: 900, size: .92 });
  mesh(bend(serpent), M.sayaSerpent, g);

  // The head, seen from above with its snout at the mouth of the scabbard. Large and high enough
  // to be read as a head at once: broad jaw, brow ridges, eyes, tongue.
  const HK = 1.36;
  const head = carvedHead(.42 * HK, { scales: 1 });
  head.rotateX(PI / 2);
  head.rotateZ(PI);
  head.scale(1, .86, .60);
  head.translate(10.9, .02 * ry(8), faceZ(0) * rz(8) + .30);
  mesh(bend(head), M.sayaSerpent, g);

  // H: a point drawn for the old small head, carried over to the new one.
  const H = (s, n, k) => {
    const x = 10.9 - (9.2 - s) * HK;
    return V(x, n * HK * 1.04 + .04, rz(x) + k * HK * 1.09);
  };
  for (const f of [1, -1]) {
    const e = H(6.6, f * .6, .76);
    // Gilt brow and jaw lines, so the head reads against the lacquer.
    const brow = [H(5.4, f * .24, .8), H(6.4, f * .7, .86), H(7.5, f * .88, .74), H(8.6, f * .6, .56)];   // brow line
    tube(brow, t => .105 * Math.sin(PI * (.08 + .84 * t)) + .006, M.gold, g, { n: 40, m: 10 });
    const jaw = [H(4.8, f * .2, .42), H(6.4, f * .98, .38), H(8.2, f * 1.08, .34), H(9.4, f * .62, .34)];
    tube(jaw, t => .08 * Math.sin(PI * (.08 + .84 * t)) + .006, M.gold, g, { n: 40, m: 10 });
    const eye = new THREE.SphereGeometry(.19, 28, 20).scale(1.5, .9, .8).translate(e.x, e.y, e.z);
    mesh(bend(eye), M.eyeStone, g);
    const slit = new THREE.SphereGeometry(.16, 16, 12).scale(1.2, .08, .4).translate(e.x, e.y, e.z + .125);
    mesh(bend(slit), M.void, g);
    // A forked tongue reaching toward the mouth.
    const tongue = [   // two tines
      V(5.4, .04, rz(5.3) + .4), V(4.7, .04, rz(4.6) + .22),
      V(3.9, .04 + f * .2, rz(3.9) + .14), V(3.1, .04 + f * .55, rz(3.3) + .08),
    ];
    tube(tongue, t => .1 * (1 - .7 * t), M.gold, g, { n: 32, m: 8 });
  }
}
