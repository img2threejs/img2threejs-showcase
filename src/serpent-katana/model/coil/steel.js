// What the small serpent does to the steel under it: contact shadow, its mirror image in the polish, the cold
// light from between its scales, and a thin trail of frost that melts behind it. One transparent skin over the
// blade; the blade itself is not touched, and with the serpent away this skin is not drawn at all.
import * as THREE from 'three';
import { V } from '../lib/math.js';
import { bladeGeo } from '../blade.js';
import { BODY_SAMPLES, FROST_SAMPLES, VERTEX, FRAGMENT } from './steel-shader.js';
import { TRAIL, sampleBody, sampleFrost } from './steel-sample.js';

export function createSteel(parent) {
  const vec = n =>
    Array.from({ length: n }, () => new THREE.Vector4());
  const uni = {
    uB: { value: vec(BODY_SAMPLES) },
    uG: { value: new Float32Array(BODY_SAMPLES) },
    uF: { value: vec(FROST_SAMPLES) },
    uCam: { value: V() },
    uK: { value: new THREE.Vector4(1, .9, .8, 1) },
  };
  const m = new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: VERTEX, fragmentShader: FRAGMENT,
  });
  const o = new THREE.Mesh(bladeGeo(), m);
  o.frustumCulled = false;
  o.castShadow = o.receiveShadow = false;
  o.renderOrder = 2;
  o.visible = false;
  parent.add(o);
  const p = V();
  return {
    mesh: o, uni, TRAIL,
    // snake: from snake.js, st: what its update returned; cam: the camera in sword space.
    update(snake, st) {
      sampleBody(snake, st, uni);
      sampleFrost(snake, st, uni, p);
      o.visible = true;
    },
    camera(v) {
      uni.uCam.value.copy(v);
    },
    hide() { o.visible = false; },
  };
}
