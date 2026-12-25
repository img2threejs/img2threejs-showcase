// Neck: the barrel shroud between the frame and the dragon head.
// Cross-section, molten core, scale armour, belly bands, collar rings, back spines.
import * as THREE from 'three';
import { V, surf, ss, lerp, rng, clamp } from './weapon-geo.js';
import { hornGeo } from './weapon-head.js';

const PI = Math.PI;

// --- Cross-section (spec table 0.4) --------------------------------------
// Ellipse at x: centre height cy, half height ry, half width rz.
const NECK_X0 = .4, NECK_RUN = 1.0;
const CY_BASE = .29, CY_TIP = .37;
const RY_BASE = .415, RY_MID_DROP = .1, RY_TIP_RISE = .03;
const RZ_BASE = .30, RZ_DIP = .035;

export const neck = x => {
  const t = (x - NECK_X0) / NECK_RUN;
  return {
    cy: lerp(CY_BASE, CY_TIP, ss(0, 1, t)),
    ry: RY_BASE - RY_MID_DROP * ss(0, .75, t) + RY_TIP_RISE * ss(.75, 1.1, t),
    rz: RZ_BASE - RZ_DIP * Math.sin(clamp(t) * PI),
  };
};

// --- Scale plate ---------------------------------------------------------
// One teardrop plate in its own space: tip towards +X, outer face towards +Y.
// Concentric rings: low dome, sharp centre keel, raised rim, rounded edge, skirt.
const SCALE_PROFILE = [
  [0, 0], [.2, 0], [.4, 0], [.6, 0], [.74, 0], [.80, .006],
  [.86, .016], [.93, .017], [.97, .012], [1, 0], [1.0, -.02], [.97, -.05],
];
const SCALE_SEGMENTS = 56;
const SCALE_TINT = [.75, .75, .7, .62, .5, .35, 1.4, 2.6, 2.6, 1.6, .3, .1];
const SCALE_RIM_ROW = 8, SCALE_RIM_EDGE = 1.3, SCALE_RIM_STEP = .2;
const SCALE_DOME = .10, SCALE_KEEL = .035, SCALE_KEEL_WIDTH = .05, SCALE_KEEL_FALL = .02;
const SCALE_TIP_PULL = -.08;

function scaleGeometry() {
  const rows = SCALE_PROFILE.length - 1, colors = [], edges = [];
  const geo = surf(SCALE_SEGMENTS, rows, (u, v) => {
    const [r, h] = SCALE_PROFILE[Math.round(v * rows)], ang = u * PI * 2;
    const x = Math.cos(ang) * .5, z = Math.sin(ang) * Math.pow(Math.abs(Math.sin(ang / 2)), .55) * .5;
    const X = x * r + (1 - r) * SCALE_TIP_PULL, Z = z * r;
    const dome = SCALE_DOME * (1 - r * r);
    const keel = SCALE_KEEL * Math.exp(-((Z / SCALE_KEEL_WIDTH) ** 2)) * (1 - r ** 4);
    return [X, h + dome + keel - SCALE_KEEL_FALL, Z];
  }, { closed: true });
  for (let j = 0; j < SCALE_PROFILE.length; j++) for (let i = 0; i <= SCALE_SEGMENTS; i++) {
    const w = SCALE_TINT[j];
    colors.push(w, w, w * 1.03);
    edges.push(j >= SCALE_RIM_ROW ? SCALE_RIM_EDGE + (j - SCALE_RIM_ROW) * SCALE_RIM_STEP : 0);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aEdge', new THREE.Float32BufferAttribute(edges, 1));
  return geo;
}

// --- Scale layout --------------------------------------------------------
const SCALE_ROWS = 11, SCALE_PER_ROW = 20;
const SCALE_FIRST_X = .59, SCALE_ROW_DX = .078;
const SCALE_SEED = 21;
const SCALE_BELLY_GAP = .62, SCALE_GOLD_FROM = .95; // radians away from straight down
const SCALE_SIZE_JITTER = .08;

function scaleList() {
  const random = rng(SCALE_SEED), list = [];
  for (let row = 0; row < SCALE_ROWS; row++) for (let slot = 0; slot < SCALE_PER_ROW; slot++) {
    const ang = (slot + (row % 2) * .5) / SCALE_PER_ROW * PI * 2;
    const fromBelly = Math.abs(ang - PI);
    if (fromBelly < SCALE_BELLY_GAP) continue; // leave the belly bare
    list.push({ x: SCALE_FIRST_X + row * SCALE_ROW_DX, ang, size: 1 + (random() - .5) * SCALE_SIZE_JITTER, lift: random(), gold: fromBelly < SCALE_GOLD_FROM });
  }
  return list;
}

const SCALE_BRIGHT_BASE = .8, SCALE_BRIGHT_SPAN = .5, SCALE_COOL = 1.05;
const GOLD_SCALE_RGB = [3.4, 1.9, .62];

function paintScales(mesh, list) {
  const col = new THREE.Color();
  list.forEach((s, i) => {
    const k = SCALE_BRIGHT_BASE + s.lift * SCALE_BRIGHT_SPAN;
    if (s.gold) col.setRGB(GOLD_SCALE_RGB[0] * k, GOLD_SCALE_RGB[1] * k, GOLD_SCALE_RGB[2] * k);
    else col.setRGB(k, k, k * SCALE_COOL);
    mesh.setColorAt(i, col);
  });
}

// --- Scale pose ----------------------------------------------------------
// Each scale sits on the ellipse, pointing back along -X and lifted off the
// surface. Heat bristles them further. Matrices are rebuilt only when heat moves.
const SCALE_LENGTH = .175, SCALE_THICKNESS = .19, SCALE_WIDTH = .118, SCALE_WIDTH_REF = .36;
const SCALE_LIFT_BASE = .17, SCALE_LIFT_JITTER = .02, SCALE_LIFT_HEAT = .17, SCALE_LIFT_HEAT_JITTER = .10;
const SCALE_SETBACK = .3, SCALE_SINK = .012, SCALE_TIP_LOOKBACK = .05;

function scalePose(list, mesh) {
  const m4 = new THREE.Matrix4();
  const tangent = V(0, 0), normal = V(0, 0), binormal = V(0, 0);
  const tip = V(0, 0), face = V(0, 0), bx = V(0, 0), by = V(0, 0), bz = V(0, 0);
  return heat => list.forEach((s, i) => {
    const k = neck(s.x), k2 = neck(s.x - SCALE_TIP_LOOKBACK);
    const c = Math.cos(s.ang), q = Math.sin(s.ang);
    // Tangent along the surface (towards -X), then the outward normal.
    tangent.set(-SCALE_TIP_LOOKBACK, (k2.cy - k.cy) + c * (k2.ry - k.ry), q * (k2.rz - k.rz)).normalize();
    normal.set(0, c / k.ry, q / k.rz).normalize();
    normal.addScaledVector(tangent, -normal.dot(tangent)).normalize();
    binormal.crossVectors(tangent, normal);
    const lift = SCALE_LIFT_BASE + SCALE_LIFT_JITTER * s.lift + heat * (SCALE_LIFT_HEAT + SCALE_LIFT_HEAT_JITTER * s.lift);
    tip.copy(tangent).multiplyScalar(Math.cos(lift)).addScaledVector(normal, Math.sin(lift));
    face.copy(normal).multiplyScalar(Math.cos(lift)).addScaledVector(tangent, -Math.sin(lift));
    const L = SCALE_LENGTH * s.size, W = SCALE_WIDTH * s.size * (k.ry / SCALE_WIDTH_REF);
    m4.makeBasis(bx.copy(tip).multiplyScalar(L), by.copy(face).multiplyScalar(SCALE_THICKNESS), bz.copy(binormal).multiplyScalar(W));
    m4.setPosition(s.x + tip.x * L * SCALE_SETBACK, k.cy + c * k.ry + tip.y * L * SCALE_SETBACK - normal.y * SCALE_SINK, q * k.rz + tip.z * L * SCALE_SETBACK - normal.z * SCALE_SINK);
    mesh.setMatrixAt(i, m4);
    mesh.instanceMatrix.needsUpdate = true;
  });
}

// --- Core, belly, collar, spines -----------------------------------------
const CORE_X0 = .38, CORE_X1 = 1.5, CORE_INSET = .045, CORE_SEG_U = 80, CORE_SEG_V = 40;

function coreGeometry() {
  return surf(CORE_SEG_U, CORE_SEG_V, (u, v) => {
    const x = lerp(CORE_X0, CORE_X1, v), k = neck(x), ang = u * PI * 2;
    return [x, k.cy + Math.cos(ang) * (k.ry - CORE_INSET), Math.sin(ang) * (k.rz - CORE_INSET)];
  }, { closed: true });
}

const BELLY_COUNT = 9, BELLY_FIRST_X = .60, BELLY_DX = .096;
const BELLY_ANGLE = 1.5, BELLY_LENGTH = .15, BELLY_LEAD = .085;
const BELLY_EDGE_FALL = .7, BELLY_EDGE_POWER = 8;
const BELLY_PROUD = .012, BELLY_SWELL = .030, BELLY_FRONT_TUCK = .05, BELLY_BACK_TUCK = .02;
const BELLY_KEEL = .010, BELLY_KEEL_WIDTH = 14;

function bellyGeometry(x) {
  return surf(60, 24, (u, v) => {
    const ang = PI + (u - .5) * BELLY_ANGLE, X = x + BELLY_LEAD - v * BELLY_LENGTH, k = neck(X);
    const edge = 1 - Math.pow(Math.abs(u - .5) * 2, BELLY_EDGE_POWER) * BELLY_EDGE_FALL;
    const bulge = (BELLY_PROUD + BELLY_SWELL * v - BELLY_FRONT_TUCK * ss(.92, 1, v) - BELLY_BACK_TUCK * ss(.06, 0, v)) * edge
      + BELLY_KEEL * Math.exp(-(((u - .5) * BELLY_KEEL_WIDTH) ** 2)) - BELLY_PROUD * (1 - edge);
    return [X, k.cy + Math.cos(ang) * (k.ry + bulge), Math.sin(ang) * (k.rz + bulge)];
  }, { flip: true, uv: (u, v) => [u, v * .2] });
}

const COLLAR_X = .42;
const COLLAR_RINGS = [
  [.405, .012, .030, 'steel'], [.442, .030, .022, 'gold'],
  [.476, .016, .016, 'steel'], [.500, .008, .008, 'gold'],
];
const COLLAR_TUBE = 3, COLLAR_TUBE_SEG = 20, COLLAR_RING_SEG = 140, COLLAR_X_SQUASH = .33;

function addCollar(group, M) {
  const k = neck(COLLAR_X);
  for (const [x, r, w, key] of COLLAR_RINGS) {
    const geo = new THREE.TorusGeometry(1, w * COLLAR_TUBE, COLLAR_TUBE_SEG, COLLAR_RING_SEG);
    geo.rotateY(PI / 2);
    geo.scale(COLLAR_X_SQUASH, k.ry + r, k.rz + r);
    const ring = new THREE.Mesh(geo, M[key]);
    ring.position.set(x, k.cy, 0);
    group.add(ring);
  }
}

const SPINE_COUNT = 7, SPINE_FIRST_X = .60, SPINE_DX = .125;
const SPINE_BASE_H = .15, SPINE_H_AMP = .075, SPINE_R0 = .062;

function addSpines(group, M) {
  for (let i = 0; i < SPINE_COUNT; i++) {
    const x = SPINE_FIRST_X + i * SPINE_DX, k = neck(x), y = k.cy + k.ry;
    const h = SPINE_BASE_H + SPINE_H_AMP * Math.sin((i + 1) / 8 * PI);
    const pts = [[x + .03, y - .03, 0], [x, y + h * .5, 0], [x - .07, y + h * .9, 0], [x - .16, y + h * 1.15, 0]];
    group.add(new THREE.Mesh(hornGeo(pts, SPINE_R0, { rings: 5, flat: .42, n: 70, pw: .75 }), M.horn));
  }
}

// --- Assembly ------------------------------------------------------------
export function buildNeck(M) {
  const group = new THREE.Group();
  group.add(new THREE.Mesh(coreGeometry(), M.core));
  const list = scaleList();
  const scales = new THREE.InstancedMesh(scaleGeometry(), M.scale, list.length);
  paintScales(scales, list);
  scales.frustumCulled = false;
  group.add(scales);
  for (let i = 0; i < BELLY_COUNT; i++) {
    const x = BELLY_FIRST_X + i * BELLY_DX;
    group.add(new THREE.Mesh(bellyGeometry(x), i % 2 ? M.steel : M.gold));
  }
  addCollar(group, M);
  addSpines(group, M);
  return { group, pose: scalePose(list, scales) };
}
