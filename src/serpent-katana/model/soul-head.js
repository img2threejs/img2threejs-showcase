// The soul's head: the same carving as the spirit's, small, lying under the surface and facing
// along the blade.
import * as THREE from 'three';
import { bendP, theta } from './lib/math.js';
import { sculptGeo } from './spirit/head.js';

export const HEAD = { s: 7.9, n: -.13, z: -.34, scale: .222, yaw: -.36, pitch: .045 };

export function placeHead(soulMat) {
  const group = new THREE.Group();
  const toSword = new THREE.Matrix4();
  const carving = sculptGeo({ scales: 1, crown: true, lips: false });
  const headMesh = new THREE.Mesh(carving, soulMat(toSword));
  headMesh.frustumCulled = false;
  group.add(headMesh);
  bendP(HEAD.s, HEAD.n, HEAD.z, group.position);
  group.rotation.set(0, HEAD.yaw, HEAD.pitch + theta(HEAD.s), 'ZYX');
  group.scale.setScalar(HEAD.scale);
  group.updateMatrix();
  toSword.copy(group.matrix);
  return { group, toSword };
}
