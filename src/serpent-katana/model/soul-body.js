// The soul's body: a loose coil and then a long wake, rebuilt every frame so it can drift and breathe.
import * as THREE from 'three';
import { V, PI, TAU, bendP, curve } from './lib/math.js';

// Body from the neck back to the tail, straight space [s, n, z].
export const SPINE = [
  [8.3, -.12, -.36], [7.2, -.02, -.62], [6.0, .72, -.6], [4.6, .62, -.55], [4.15, -.05, -.72],
  [5.2, -.55, -.9], [6.9, -.42, -1.12], [8.7, -.56, -.86], [10.4, -.52, -.72], [11.9, -.1, -.95],
  [12.9, .62, -.82], [14.3, .72, -.62], [15.4, .15, -.66], [16.6, -.12, -.72],
];
// The body's radius along its length: thick at the neck, tapering to a needle at the tail.
export const RADIUS = curve([[0, .17], [.08, .2], [.25, .3], [.45, .27], [.7, .15], [1, .012]]);
export const BODY_NU = 300, BODY_NM = 24;

// The body is a tube of BODY_NU x BODY_NM vertices, rebuilt in place every frame.
export function makeBody(material) {
  const count = (BODY_NU + 1) * (BODY_NM + 1);
  const geometry = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['aData', 4]]) {
    geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage));
  }
  const idx = [];
  for (let j = 0; j < BODY_NU; j++) for (let i = 0; i < BODY_NM; i++) {
    const a = j * (BODY_NM + 1) + i, b = a + 1, c = a + BODY_NM + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  geometry.setIndex(idx);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return { mesh, geometry };
}

const UP = V(0, 1, 0);
const P = V(), T = V(), B = V(), N = V();

export function updateBody(body, time) {
  // Drift and breathing: each control point sways on its own clock.
  const pts = SPINE.map((c, i) => bendP(
    c[0] + (i > 1 ? .14 * Math.sin(time * .5 + i * 1.7) : 0),
    c[1] + (i > 0 ? .075 * Math.sin(time * .83 + i * .9) * Math.min(1, i / 2) : 0),
    c[2] + (i > 0 ? .07 * Math.sin(time * .61 + i * 1.3) : 0),
  ));
  const spine = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), len = spine.getLength();
  const pos = body.geometry.attributes.position.array;
  const nor = body.geometry.attributes.normal.array;
  const dat = body.geometry.attributes.aData.array;
  for (let j = 0, k = 0; j <= BODY_NU; j++) {
    const t = j / BODY_NU;
    spine.getPointAt(t, P); spine.getTangentAt(t, T);
    B.copy(UP).addScaledVector(T, -T.dot(UP)).normalize();
    N.crossVectors(T, B);
    const rad = RADIUS(t) * (1 + .055 * Math.sin(time * 1.7 - t * 6));
    for (let i = 0; i <= BODY_NM; i++, k++) {
      const a = i / BODY_NM * TAU - PI, ca = Math.cos(a), sa = Math.sin(a);
      pos[k * 3] = P.x + (B.x * ca + N.x * sa) * rad;
      pos[k * 3 + 1] = P.y + (B.y * ca + N.y * sa) * rad;
      pos[k * 3 + 2] = P.z + (B.z * ca + N.z * sa) * rad;
      nor[k * 3] = B.x * ca + N.x * sa;
      nor[k * 3 + 1] = B.y * ca + N.y * sa;
      nor[k * 3 + 2] = B.z * ca + N.z * sa;
      dat[k * 4] = t * len; dat[k * 4 + 1] = a; dat[k * 4 + 2] = 20; dat[k * 4 + 3] = rad;
    }
  }
  for (const a of Object.values(body.geometry.attributes)) a.needsUpdate = true;
}
