// Koiguchi: a carved iron mouth with gold rims, sacred marks and two fangs reaching down the
// lacquer, and the dark slot of the opening itself.
import * as THREE from 'three';
import { V, PI, TAU, bend } from './lib/math.js';
import { mesh } from './lib/geo.js';
import { glyphGeo } from './carve.js';
import { facets } from './saya-lacquer.js';
import { SAYA, ry, rz, faceZ, ring, rim } from './saya-section.js';
import { tube } from './saya-rope.js';

export function buildMouth(M, g) {
  const { s0 } = SAYA;
  const collar = facets(s0, 2.3, .16, 12);
  mesh(bend(collar), M.carved, g);
  rim(s0 + .09, .17, .13, M.gold, g);
  rim(2.3, .14, .12, M.gold, g);
  rim(s0 + .5, .18, .045, M.gold, g);
  rim(1.95, .17, .045, M.gold, g);
  // Sacred marks inlaid down the face, one under the next.
  for (let i = 0; i < 4; i++) {
    const n = .62 - i * .41;
    const gl = glyphGeo(50 + i, .62, .085);
    gl.rotateZ(PI / 2);
    gl.translate(1.22, n * ry(1.2), faceZ(n) * (rz(1.2) + .16) + .05);
    mesh(bend(gl), M.gold, g);
  }
  // Two fangs curving down the lacquer from the mouth.
  for (const f of [1, -1]) {
    const P = (s, n, k) => V(s, n * ry(s), faceZ(n) * rz(s) + k);   // a point on the face
    const fang = [P(2.3, f * .72, .14), P(3.4, f * .82, .12), P(4.6, f * .76, .07), P(5.6, f * .6, .03)];
    tube(fang, t => .34 * Math.pow(1 - t, .8) + .006, M.gold, g, { n: 40, m: 16 });
  }
  // The mouth plate: the section's outline, with a dark slot cut through it.
  const outline = ring.map(([n, z]) => new THREE.Vector2(z * (rz(0) + .16), n * (ry(0) + .16)));
  const mouth = new THREE.Shape(outline);
  mouth.holes.push(new THREE.Path(Array.from({ length: 64 }, (_, i) => {
    const a = -i / 64 * TAU;
    return new THREE.Vector2(Math.sin(a) * .66, Math.cos(a) * 1.82);
  })));
  const mg = new THREE.ShapeGeometry(mouth);
  mg.rotateY(-PI / 2);
  mg.translate(s0, 0, 0);
  const mm = mesh(bend(mg), M.horn, g);
  mm.material.side = THREE.DoubleSide;
  const dark = new THREE.CircleGeometry(1, 48);
  dark.scale(.66, 1.82, 1);
  dark.rotateY(-PI / 2);
  dark.translate(1.4, 0, 0);
  mesh(bend(dark), M.void, g);
}
