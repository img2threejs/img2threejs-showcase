// Slotted screws: both sides of the frame, alternating bright steel and gold,
// each slot turned to a different angle.
import * as THREE from 'three';
import { screwGeo } from './weapon-geo.js';

const mesh = (g, m) => new THREE.Mesh(g, m);
const PI = Math.PI;
const SCREW = { radius: .034, height: .02 };
// (x, y, |z|) of each screw; both faces get one.
const SCREW_POSITIONS = [
  [-1.04, -.12, .215], [-.86, .24, .215], [-.50, -.385, .18], [-.50, .67, .18],
  [.30, .08, .18], [.30, .50, .18], [-.68, -.385, .18],
];
const SCREW_TURN = i => i * 1.3 + .4;

export function addScrews(g, M) {
  const geo = screwGeo(SCREW.radius, SCREW.height);
  SCREW_POSITIONS.forEach(([x, y, z], i) => {
    for (const k of [1, -1]) {
      const q = mesh(geo, i % 2 ? M.gold : M.bright);
      q.position.set(x, y, z * k);
      q.rotation.set(0, k < 0 ? PI : 0, SCREW_TURN(i));
      g.add(q);
    }
  });
}
