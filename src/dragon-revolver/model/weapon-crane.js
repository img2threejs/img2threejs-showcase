// Crane: the pivoting arm that carries the cylinder out of the frame.
// Pivot axle low in the frame, front plate, curved cradle and three knuckles.
import * as THREE from 'three';
import { V, surf, sweep, extrude, latheX, smoothShape as roundedOutline, lerp } from './weapon-geo.js';

const PI = Math.PI;
const PIVOT_Y = -.37, PIVOT_Z = .14; // crane pivot in weapon space
const PLATE_DEPTH = .05, PLATE_BEVEL = .012;
const PLATE_OUTLINE = [
  [-.06, -.06], [-.07, .04], [-.03, .2], [.03, .38], [.04, .52], [.08, .60],
  [.14, .62], [.20, .60], [.24, .52], [.2, .40], [.12, .2], [.06, .02], [.04, -.06],
];
const AXLE_PROFILE = [[-.3, .001], [-.3, .035], [-.28, .045], [.25, .045], [.27, .035], [.27, .001]];

// Cradle: a thin curved arm hugging the cylinder from below and carrying it out.
const CRADLE_SEG_U = 70, CRADLE_SEG_V = 24;
const CRADLE_ANGLE_FROM = -.35, CRADLE_ANGLE_TO = 1.25; // radians from straight down
const CRADLE_RADIUS = .443, CRADLE_RADIUS_WAVE = .012;
const CRADLE_X = -.13, CRADLE_HALF_X = .27, CRADLE_TAPER = .07;
const CRADLE_EDGE_RADIUS = .009, CRADLE_EDGE_R = .457;
const CRADLE_EDGE_FROM = -.33, CRADLE_EDGE_TO = 1.22, CRADLE_EDGE_HALF_X = .25;

function cradlePoint(u, v, axisY, axisZ) {
  const th = PI + lerp(CRADLE_ANGLE_FROM, CRADLE_ANGLE_TO, u), q = v * 2 * PI;
  const x = CRADLE_X + (CRADLE_HALF_X - CRADLE_TAPER * u) * Math.sign(Math.cos(q)) * Math.abs(Math.cos(q)) ** .35 * Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(u * 2 - 1), 6)));
  const r = CRADLE_RADIUS + CRADLE_RADIUS_WAVE * Math.sign(Math.sin(q)) * Math.abs(Math.sin(q)) ** .5;
  return [x, axisY + Math.cos(th) * r, axisZ + Math.sin(th) * r];
}

function cradleEdge(axisY, axisZ, e) {
  const pts = Array.from({ length: 14 }, (_, i) => {
    const u = i / 13, th = PI + lerp(CRADLE_EDGE_FROM, CRADLE_EDGE_TO, u);
    return V(CRADLE_X + e * (CRADLE_EDGE_HALF_X - CRADLE_TAPER * u), axisY + Math.cos(th) * CRADLE_EDGE_R, axisZ + Math.sin(th) * CRADLE_EDGE_R);
  });
  return sweep(pts, { n: 60, m: 12, a: () => CRADLE_EDGE_RADIUS, side: V(1, 0, 0) });
}

// Three steel knuckles joining axle and cradle.
const KNUCKLE_X = [-.33, -.13, .07];
const KNUCKLE_OUTLINE = [[-.05, -.03], [.05, -.03], [.045, .05], [.10, .13], [-.12, .10], [-.06, .04]];

function knuckle(x) {
  const geo = extrude(roundedOutline(KNUCKLE_OUTLINE, 6), .07, .012, 3);
  geo.rotateY(PI / 2);
  geo.translate(x, 0, 0);
  return geo;
}

export function buildCrane(M, cylinderParts, AX) {
  const crane = new THREE.Group();
  crane.position.set(0, PIVOT_Y, PIVOT_Z);
  // The cylinder rides on the crane: its axis is at y 0.52 and 0.14 towards -Z.
  const axisY = AX - PIVOT_Y, axisZ = -PIVOT_Z;
  cylinderParts.g.position.set(0, axisY, axisZ);
  const cradleMat = M.steel.clone();
  cradleMat.side = THREE.DoubleSide;
  crane.add(new THREE.Mesh(surf(CRADLE_SEG_U, CRADLE_SEG_V, (u, v) => cradlePoint(u, v, axisY, axisZ)), cradleMat));
  for (const e of [1, -1]) crane.add(new THREE.Mesh(cradleEdge(axisY, axisZ, e), M.gold));
  for (const x of KNUCKLE_X) crane.add(new THREE.Mesh(knuckle(x), M.steel));
  // Front plate: a teardrop arm from the pivot up to the cylinder axis.
  const plate = extrude(roundedOutline(PLATE_OUTLINE), PLATE_DEPTH, PLATE_BEVEL, 3);
  plate.rotateY(PI / 2);
  plate.translate(.152, 0, 0);
  crane.add(cylinderParts.g, new THREE.Mesh(plate, M.steel));
  crane.add(new THREE.Mesh(latheX(AXLE_PROFILE, 40), M.bright));
  return crane;
}
