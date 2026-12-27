// Assembles the sculpted head: skull, jaw, scales, horns, eyes, fangs, tongue and the stretched
// cheek skin. Everything that is the same for the serpent and for the giant is built once.
import * as THREE from 'three';
import { V, lerp } from '../lib/math.js';
import { HINGE } from './sculpt-profile.js';
import { scaleGeo, hornGeo, joinGeo } from './parts.js';
import { CLAY } from './clay-data.js';
import { addMesh } from './head-geo.js';
import { makeEyes, makeGullet, makeFangs, makeWeb, makeTongue } from './head-face.js';

let cache = null;

// The five pairs of ringed bone horns, mirrored across z = 0.
export function headParts() {
  if (cache) return cache;
  const horns = [];
  for (const s of [1, -1]) {
    const mirror = (x, y, z) => V(x, y, z * s), k = s > 0 ? 0 : 40;
    horns.push(hornGeo(
      [mirror(4.2, 1.35, 1.5), mirror(3.3, 2.15, 1.78), mirror(1.7, 2.95, 2.2), mirror(-.6, 3.45, 2.6), mirror(-3.2, 3.75, 2.75)],
      .62, { n: 190, m: 40, rings: 34, seed: 2 + k, side: V(0, 0, s) },
    ));
    horns.push(hornGeo(
      [mirror(2.55, 1.05, 2.2), mirror(1.3, 1.62, 2.95), mirror(-.5, 1.95, 3.55), mirror(-2.5, 2.25, 3.75)],
      .46, { n: 130, m: 32, rings: 22, seed: 5 + k, side: V(0, 0, s) },
    ));
    horns.push(hornGeo(
      [mirror(1.1, .45, 2.5), mirror(.2, .55, 3.15), mirror(-.9, .5, 3.55), mirror(-1.85, .62, 3.65)],
      .32, { n: 90, m: 26, rings: 13, seed: 7 + k, side: V(0, 0, s) },
    ));
    horns.push(hornGeo(
      [mirror(.15, -.1, 2.05), mirror(-.5, -.2, 2.7), mirror(-1.35, -.3, 2.95)],
      .18, { n: 60, m: 22, rings: 8, seed: 9 + k, side: V(0, 0, s) },
    ));
    horns.push(hornGeo(
      [mirror(2.4, 1.6, .58), mirror(1.6, 2.15, .8), mirror(.3, 2.6, 1.05), mirror(-1.0, 3.05, 1.1)],
      .25, { n: 90, m: 26, rings: 14, seed: 11 + k, side: V(0, 0, s) },
    ));
  }
  const built = { ...CLAY, horns: joinGeo(horns), scale: scaleGeo(true) };
  return cache = built;
}

export function buildHead(M) {
  const K = headParts();
  const group = new THREE.Group(), up = new THREE.Group(), jaw = new THREE.Group(), jawIn = new THREE.Group();
  jaw.position.copy(HINGE);
  jawIn.position.copy(HINGE).negate();
  jaw.add(jawIn); group.add(up, jaw);
  addMesh(up, K.up, M.skin); addMesh(jawIn, K.low, M.skin); addMesh(up, K.horns, M.horn);
  // The small keeled scales, instanced from the baked seats.
  const field = (parent, { M: ms, A }) => {
    const g = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'aS']) g.setAttribute(k, K.scale.attributes[k]);
    g.setIndex(K.scale.index);
    const inst = new THREE.InstancedBufferAttribute(A, 4);
    g.setAttribute('aI', inst);
    const o = new THREE.InstancedMesh(g, M.headScale, ms.length / 16);
    o.instanceMatrix.array.set(ms); o.frustumCulled = false; o.receiveShadow = true; parent.add(o); return o;
  };
  field(up, K.upScales);
  field(jawIn, K.lowScales);
  const eyes = makeEyes(up, M);
  const gullet = makeGullet(group, M);
  const fangs = makeFangs(up, M);
  const web = makeWeb(group, M, gullet);
  const tongue = makeTongue(jawIn, M);
  return {
    group, up, jaw, eyes, fangs, K,
    pose({
      gape = 0, fang = 0, tongueOut = 0, time = 0,
    }) {
      jaw.rotation.z = -gape * .62;
      jaw.scale.x = 1 - .17 * Math.min(1, gape / .5);
      up.position.copy(HINGE).sub(HINGE.clone().applyAxisAngle(V(0, 0, 1), gape * .38));
      up.rotation.z = gape * .38;
      for (const f of fangs) {
        f.visible = gape > .05;
        f.rotation.z = lerp(-1.45, .16, fang);
        f.scale.setScalar(.72 + .28 * fang);
      }
      tongue.setTongue(tongueOut, time, gape); web.setWeb(gape);
    },
  };
}
