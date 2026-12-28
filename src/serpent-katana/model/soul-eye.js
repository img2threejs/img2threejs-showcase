// The soul's eye: a ball with an iris, a slit pupil, a wet cornea, two lids and a halo, in centimetres.
import * as THREE from 'three';
import { V, PI, TAU } from './lib/math.js';
import { withData, eyeCentre } from './spirit/head.js';
import { SOUL_VERT, PREMULT } from './soul-shader.js';
import { EYE_VERT, EYE_FRAG, LID_FRAG, HALO_FRAG } from './soul-eye-shader.js';

export const EYE_R = .232;

// The lid: a hemisphere of the eye's own sphere, its aData.x running from the edge (0) to the root (1).
function lidGeo(top) {
  const dome = new THREE.SphereGeometry(EYE_R * 1.085, 72, 24, 0, TAU, top ? 0 : PI / 2, PI / 2);
  return withData(dome, (u, v) => [1 - (top ? 1 - v : v), u, 0, 0]);   // uv.y is 1 at thetaStart
}

// An orthonormal frame with z along the given direction and y as near the given up as possible.
export function basis(z, upv, out) {
  const y = upv.clone().addScaledVector(z, -upv.dot(z)).normalize(), x = V().crossVectors(y, z);
  return out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

export function makeEye(head, shared, u) {
  const { p: ep, n: en } = eyeCentre();
  const globe = ep.clone().addScaledVector(en, .42).applyMatrix4(head.matrix);
  const outDir = en.clone().applyQuaternion(head.quaternion).normalize();
  const ahead = V(1, 0, 0).applyQuaternion(head.quaternion);
  const restDir = outDir.clone().multiplyScalar(.75).addScaledVector(ahead, .55).add(V(0, 0, .35)).normalize();
  const headUp = V(0, 1, 0).applyQuaternion(head.quaternion);
  // The eye's own holder in sword space, so its size is in centimetres.
  const socket = new THREE.Group();
  socket.position.copy(globe);
  basis(restDir, headUp, socket.quaternion);
  const eyeMat = new THREE.ShaderMaterial({
    vertexShader: EYE_VERT, fragmentShader: EYE_FRAG,
    uniforms: { ...shared, ...u, uCamL: { value: V() } },
  });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(EYE_R, 96, 64), eyeMat);
  ball.position.copy(globe);
  ball.frustumCulled = false;
  const lidMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, vertexShader: SOUL_VERT, fragmentShader: LID_FRAG, uniforms: { ...shared, ...u },
  });
  const lids = [lidGeo(true), lidGeo(false)].map(g => {
    const m = new THREE.Mesh(g, lidMat);
    m.frustumCulled = false;
    socket.add(m);
    return m;
  });
  // Heavy scaled rims round the socket, above and below it.
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), new THREE.ShaderMaterial({
    ...PREMULT, depthWrite: false, depthTest: false,
    uniforms: {
      ...shared, ...u, uNear: { value: 0 },
    },
    vertexShader: `varying vec2 vQ;
void main() {
  vQ = position.xy / 1.2;
  vec4 m = modelViewMatrix * vec4(0., 0., 0., 1.);
  m.xy += position.xy;
  gl_Position = projectionMatrix * m;
}`,
    fragmentShader: HALO_FRAG,
  }));
  ring.position.copy(globe).addScaledVector(restDir, EYE_R * 1.2);
  ring.renderOrder = 9;
  ring.frustumCulled = false;
  return {
    socket, ball, lids, halo: ring, eyeMat, lidMat, rest: restDir, upHead: headUp, eyePos: globe,
    qr: new THREE.Quaternion(), qc: new THREE.Quaternion(),
    inv: new THREE.Matrix4(), camL: V(),
  };
}

export function updateEye(eye, gaze, lid, camera, swordMatrix) {
  // The eye turns to the viewer.
  const { inv, camL, qr, qc } = eye;
  inv.copy(swordMatrix).invert();
  camL.copy(camera.position);
  camL.applyMatrix4(inv);
  basis(eye.rest, eye.upHead, qr);
  basis(camL.clone().sub(eye.eyePos).normalize(), eye.upHead, qc);
  eye.ball.quaternion.copy(qr).slerp(qc, gaze);
  eye.ball.updateMatrix();
  eye.eyeMat.uniforms.uCamL.value.copy(camL).applyMatrix4(eye.ball.matrix.clone().invert());
  const spread = lid * lid * (3 - 2 * lid);
  eye.lids[0].rotation.x = -(.025 + .84 * spread);
  eye.lids[1].rotation.x = .02 + .66 * spread;
  eye.lidMat.uniforms.uOpen.value = spread;
  eye.halo.material.uniforms.uOpen.value = spread;
}
