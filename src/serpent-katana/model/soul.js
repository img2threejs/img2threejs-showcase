// The serpent soul inside the steel: a small one-eyed serpent, real 3D geometry lying below the
// blade's surface, rendered on its own into a texture the blade shows through a window under its
// polish, ridge and temper line. So it has true parallax and depth, and it is clearly inside the metal.
import * as THREE from 'three';
import { bendP, unbend } from './lib/math.js';
import { U } from './mats.js';
import { S } from './spirit/shader.js';
import { SOUL_VERT, SOUL_FRAG } from './soul-shader.js';
import { makeBody, updateBody } from './soul-body.js';
import { placeHead } from './soul-head.js';
import { makeEye, updateEye } from './soul-eye.js';
import { makeTarget, renderSoul } from './soul-render.js';

export function createSoul() {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  root.matrixAutoUpdate = false;
  scene.add(root);

  // The ice palette and the clock are shared with the rest of the sword.
  const palette = { uTime: U.uTime, uDeep: S.uDeep, uMid: S.uMid, uRim: S.uRim, uHot: S.uHot };
  const u = {
    uPresence: { value: 1 }, uHead: { value: 1 }, uGlow: { value: 1 },
    uStr: { value: 1 }, uOpen: { value: 0 }, uPupil: { value: 0 },
  };
  const eyeAt = {
    x: { value: 0 }, y: { value: 0 }, z: { value: 0 },
  };
  const soulMaterial = toSword => new THREE.ShaderMaterial({
    side: THREE.DoubleSide, vertexShader: SOUL_VERT, fragmentShader: SOUL_FRAG,
    uniforms: {
      ...palette, ...u, uDepthZ: { value: 0 }, uToSword: { value: toSword },
      uEyeX: eyeAt.x, uEyeY: eyeAt.y, uEyeZ: eyeAt.z,
    },
  });

  // Body, head, eye, lids and halo, in the order the scene is traversed.
  const body = makeBody(soulMaterial(new THREE.Matrix4()));
  root.add(body.mesh);
  const head = placeHead(soulMaterial);
  root.add(head.group);
  const eye = makeEye(head.group, palette, u);
  root.add(eye.socket, eye.ball, eye.halo);
  eyeAt.x.value = eye.eyePos.x; eyeAt.y.value = eye.eyePos.y; eyeAt.z.value = eye.eyePos.z;

  // A steady point of light, seen from far off. It lives in the main scene, on the surface above the eye.
  const flat = unbend(eye.eyePos);
  const point = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(bendP(flat.x, flat.y, .42).toArray(), 3)),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPx: { value: 1000 }, uK: { value: 0 }, uBig: { value: 1 }, uRim: S.uRim, uHot: S.uHot,
      },
      vertexShader: `uniform float uPx, uBig;
varying float vFar;
void main() {
  vec4 m = modelViewMatrix * vec4(position, 1.);
  gl_Position = projectionMatrix * m;
  float s = 1.5 * uPx / -m.z;
  gl_PointSize = clamp(s, uPx * .011, uPx * .06) * uBig;
  vFar = smoothstep(7., 42., -m.z);
}`,
      fragmentShader: `uniform vec3 uRim, uHot;
uniform float uK;
varying float vFar;
void main() {
  vec2 p = gl_PointCoord * 2. - 1.;
  float r = dot(p, p);
  float k = (exp(-r * 38.) * 2.4 + exp(-r * 5.) * .22
    + exp(-abs(p.y) * 22.) * exp(-abs(p.x) * 3.) * .3) * (1. - smoothstep(.6, 1., r));
  gl_FragColor = vec4(mix(uRim, uHot, exp(-r * 20.)) * k * uK * vFar, 1.);
}`,
    }),
  );
  point.frustumCulled = false;
  point.renderOrder = 8;

  const rt = makeTarget();
  let visible = false;

  return {
    point, eyePos: eye.eyePos, flat, texture: rt.texture,
    // state: time, presence 0..1 (body), head 0..1, eye 0..1.5 (light), lid 0..1 (open), pupil 0..1 (narrow), gaze 0..1
    update(state, camera, swordMatrix) {
      const { time = 0, presence = 1, head: hd = 1, eye: lit = 1, lid = 0, pupil = 0, gaze = 0 } =
        state ?? { presence: 0, head: 0, eye: 0 };
      u.uPresence.value = presence; u.uHead.value = hd; u.uStr.value = lit;
      u.uOpen.value = lid; u.uPupil.value = pupil;
      u.uGlow.value = 1;
      visible = presence > .001 || hd > .001 || lit > .001;
      root.matrix.copy(swordMatrix);
      root.matrixWorldNeedsUpdate = true;
      const beacon = state?.beacon ?? 1;
      point.material.uniforms.uK.value = lit * (1 - .35 * lid) * beacon;
      point.material.uniforms.uBig.value = Math.sqrt(beacon);
      U.uEyeP.value.set(flat.x, flat.y, lit * (.45 + .55 * lid), presence);
      if (!visible) return;
      updateBody(body, time);
      updateEye(eye, gaze, lid, camera, swordMatrix);
    },
    render(renderer, camera) {
      renderSoul(renderer, camera, scene, rt, visible, point);
    },
  };
}
