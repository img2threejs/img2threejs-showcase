// Recoil shield: the steel cone the hammer strikes, sitting on the cylinder
// axis, with a gold ring and a ring of gold beads around its rim.
import * as THREE from 'three';
import { AX } from './weapon-body.js';
import { latheX } from './weapon-geo.js';

const mesh = (g, m) => new THREE.Mesh(g, m);
const PI = Math.PI;

// Lathe profile (x, radius) from the front face back to the cylinder.
const SHIELD_PROFILE = [
  [-.93, .001], [-.93, .19], [-.915, .27], [-.88, .35], [-.83, .405], [-.80, .43],
  [-.775, .435], [-.757, .43], [-.75, .415], [-.75, .001],
];
const SHIELD_SEGMENTS = 128, SHIELD_Z_SCALE = .94; // the shield is squashed in z
const SHIELD_RING = { x: -.79, radius: .434, tube: .010, radialSegments: 12, tubularSegments: 128 };
const SHIELD_BEADS = { count: 72, radius: .0125, circleRadius: .383, x: -.858, widthSegments: 14, heightSegments: 10 };

export function addRecoilShield(g, M) {
  const shield = mesh(latheX(SHIELD_PROFILE, SHIELD_SEGMENTS), M.steel);
  shield.position.y = AX; shield.scale.z = SHIELD_Z_SCALE; g.add(shield);
  // gold bead ring around the rim
  const ring = mesh(new THREE.TorusGeometry(SHIELD_RING.radius, SHIELD_RING.tube, SHIELD_RING.radialSegments, SHIELD_RING.tubularSegments), M.gold);
  ring.rotation.y = PI / 2; ring.position.set(SHIELD_RING.x, AX, 0); ring.scale.x = SHIELD_Z_SCALE; g.add(ring);
  const beads = new THREE.InstancedMesh(new THREE.SphereGeometry(SHIELD_BEADS.radius, SHIELD_BEADS.widthSegments, SHIELD_BEADS.heightSegments), M.gold, SHIELD_BEADS.count);
  for (let i = 0; i < SHIELD_BEADS.count; i++) {
    const a = i / SHIELD_BEADS.count * PI * 2;
    beads.setMatrixAt(i, new THREE.Matrix4().setPosition(SHIELD_BEADS.x, AX + Math.cos(a) * SHIELD_BEADS.circleRadius, Math.sin(a) * SHIELD_BEADS.circleRadius * SHIELD_Z_SCALE));
  }
  g.add(beads);
}
