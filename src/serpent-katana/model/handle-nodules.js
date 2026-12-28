// Ray skin: nodules of many sizes, thrown onto the handle at random until they fit.
import * as THREE from 'three';
import { V, lerp, ss, PI, TAU, rng, bendP, bendD } from './lib/math.js';
import { onHandle } from './fittings.js';
import { WRAP, PITCH, crossingS } from './handle-plan.js';

// How far a point of the skin is from the nearest ribbon: the contact shadow's depth.
export function ribbonGap(s, a) {
  const face = a < PI ? PI / 2 : PI * 1.5;
  const u = (a - face) / (PI / 2);
  let gap = 9;
  for (const d of [1, -1]) {
    const shifted = s - d * u * PITCH / 2 - crossingS(0);
    const x = shifted / PITCH;
    const dNear = Math.abs(x - Math.round(x)) * PITCH;
    gap = Math.min(gap, dNear);
  }
  return gap;
}

// Dart throwing over the skin, big grains first, so the sizes vary without a grid showing.
export function nodules(mats, parent) {
  const rand = rng(4), list = [];
  const cell = new Map(), C = .36;
  const key = (x, y, z) => `${x},${y},${z}`;
  const free = (p, r) => {
    const i = Math.floor(p.x / C);
    const j = Math.floor(p.y / C);
    const k = Math.floor(p.z / C);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const near = cell.get(key(i + a, j + b, k + c)) ?? [];
      for (const q of near) {
        if (q.p.distanceTo(p) < (q.r + r) * .84) return false;
      }
    }
    return true;
  };
  const sizes = [
    [.125, .15, 200],
    [.085, .11, 6000],
    [.064, .085, 20000],
    [.042, .064, 36000],
  ];
  for (const [r0, r1, tries] of sizes) {
    for (let t = 0; t < tries; t++) {
      const s = lerp(WRAP.s0 + .08, WRAP.s1 - .05, rand());
      const a = rand() * TAU;
      const r = lerp(r0, r1, rand());
      const p = onHandle(s, a);
      if (!free(p, r)) continue;
      const k = key(
        Math.floor(p.x / C), Math.floor(p.y / C), Math.floor(p.z / C),
      );
      if (!cell.has(k)) cell.set(k, []);
      cell.get(k).push({ p, r });
      list.push([s, a, r]);
    }
  }
  // A shallow dome for each nodule, standing on the skin.
  const g = new THREE.SphereGeometry(1, 14, 7, 0, TAU, 0, PI / 2);
  g.rotateX(PI / 2);
  const m = new THREE.InstancedMesh(g, mats.nodule, list.length);
  const T = new THREE.Matrix4(), q = new THREE.Quaternion();
  const p = V(), sc = V(), up = V(0, 0, 1), c = new THREE.Color();
  list.forEach(([s, a, r], i) => {
    const o = onHandle(s, a);
    const n = onHandle(s, a, .1).sub(o).normalize();
    bendP(s, o.y, o.z, p);
    bendD(s, n);
    q.setFromUnitVectors(up, n);
    T.compose(p, q, sc.set(r * 1.1, r * 1.1, r * .6));
    m.setMatrixAt(i, T);
    const gapShade = ribbonGap(s, a);
    const shade = lerp(.24, 1, ss(.48, .82, gapShade));
    const tone = shade * (.8 + .34 * rand());
    const g2 = tone * (.985 - .03 * rand());
    const b2 = tone * (.95 - .08 * rand());
    m.setColorAt(i, c.setRGB(tone, g2, b2));
  });
  m.computeBoundingSphere();
  parent.add(m);
}
