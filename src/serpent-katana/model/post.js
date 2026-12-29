// The camera's side of the picture: the volumetric mist, the wave that bends
// light, a frame gathered from many instants, bloom and grading.
// Everything is a pure function of its inputs.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { TexturePass } from 'three/examples/jsm/postprocessing/TexturePass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { G } from './god/mats.js';
import { createMistMaterial } from './post-mist.js';
import { createCompMaterial } from './post-comp.js';
import { createAddMaterial, createGradePass } from './post-grade.js';

// How many pressure waves the mist and the lens can see at once.
export const WAVES = 2;

export function createPost(
  studio,
) {
  const {
    renderer, scene, camera, key, rim,
  } = studio;
  // Half-float targets, linear filtered, without a depth buffer unless asked.
  const rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(
    w, h,
    {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      ...o,
    },
  );
  const sceneRT = rt(4, 4, { depthBuffer: true });
  sceneRT.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
  const mistRT = rt(4, 4);
  const compRT = rt(4, 4);
  const sumRT = rt(4, 4, { type: THREE.FloatType });
  const V4 = n => Array.from(
    { length: n }, () => new THREE.Vector4(),
  );
  // The uniforms every pass shares: the camera, the depth, and the waves.
  const shared = {
    uInv: { value: new THREE.Matrix4() },
    uCam: { value: new THREE.Vector3() },
    tDepth: { value: sceneRT.depthTexture },
    uWave: { value: V4(WAVES) },
    uWaveK: { value: V4(WAVES) },
  };
  const mistM = createMistMaterial(shared, WAVES);
  const compM = createCompMaterial(
    shared, WAVES, mistM.uniforms.tN, sceneRT.texture, mistRT.texture,
  );
  const addM = createAddMaterial(compRT.texture);
  const quad = new FullScreenQuad();
  const draw = (m, target) => {
    quad.material = m;
    renderer.setRenderTarget(target);
    quad.render(renderer);
  };

  // The picture: the composed scene, bloom, then the film response.
  const out = new EffectComposer(renderer, rt(4, 4));
  const src = new TexturePass(compRT.texture);
  out.addPass(src);
  // Squared: the pass used to apply its strength a second time when blending.
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), .30 ** 2, .55, 1.0);
  out.addPass(bloom);
  const grade = createGradePass();
  out.addPass(grade);

  const resize = (w, h) => {
    const p = renderer.getPixelRatio();
    const W = Math.round(w * p), H = Math.round(h * p);
    for (const t of [sceneRT, compRT, sumRT]) t.setSize(W, H);
    mistRT.setSize(Math.ceil(W / 2), Math.ceil(H / 2));
    out.setPixelRatio(p);
    out.setSize(w, h);
    compM.uniforms.uPx.value.set(2 / W, 2 / H);
    compM.uniforms.uAsp.value = w / h;
  };
  // fog: {low, air, god: [x,y,z,k], godR, face: [x,y,z,r]},
  // waves: [{at, r, bend, dust, thick}], world space.
  const compose = (air, sample = 0) => {
    const u = mistM.uniforms;
    camera.updateMatrixWorld();
    shared.uInv.value.multiplyMatrices(
      camera.matrixWorld, camera.projectionMatrixInverse,
    );
    shared.uCam.value.copy(camera.position);
    compM.uniforms.uVP.value.multiplyMatrices(
      camera.projectionMatrix, camera.matrixWorldInverse,
    );
    u.uT.value = air.time;
    u.uJit.value = sample;
    u.uSun.value.copy(key.position).sub(key.target.position).normalize();
    u.uSunCol.value.copy(key.color).multiplyScalar(key.intensity);
    u.uRim.value.copy(rim.position).sub(rim.target.position).normalize();
    u.uRimCol.value.copy(rim.color).multiplyScalar(rim.intensity);
    u.tSh.value = key.shadow.map?.depthTexture ?? null;
    u.uHasSh.value = key.shadow.map ? 1 : 0;
    u.uSh.value.copy(key.shadow.matrix);
    u.uLow.value = air.low ?? 0;
    u.uAir.value = air.air ?? 0;
    u.uGod.value.set(...(air.god ?? [0, 0, 0, 0]));
    u.uGodR.value = air.godR ?? 50;
    u.uFace.value.set(...(air.face ?? [0, 0, 0, 1]));
    u.uAmb.value = air.amb ?? 1;
    const D = air.dist ?? 150;
    u.uSpan.value.set(Math.max(3, D - 105), D + 125);
    for (let i = 0; i < WAVES; i++) {
      const w = air.waves?.[i];
      if (w) {
        shared.uWave.value[i].set(w.at.x, w.at.y, w.at.z, w.r);
        shared.uWaveK.value[i].set(w.bend, w.dust, w.thick, 0);
      } else shared.uWaveK.value[i].set(0, 0, 1, 0);
    }
    G.uFlashWorld.forEach(
      (p, i) => u.uLamp.value[i].copy(p),
    );
    renderer.setRenderTarget(sceneRT);
    renderer.clear();
    renderer.render(scene, camera);
    draw(mistM, mistRT);
    draw(compM, compRT);
  };
  const clearSum = () => {
    renderer.setRenderTarget(sumRT);
    renderer.setClearColor(0, 0);
    renderer.clear();
  };
  const gather = k => {
    addM.uniforms.k.value = k;
    const a = renderer.autoClear;
    renderer.autoClear = false;
    draw(addM, sumRT);
    renderer.autoClear = a;
  };
  const finish = (gathered, exposure = 1, seed = 0) => {
    src.map = gathered ? sumRT.texture : compRT.texture;
    grade.uniforms.uExp.value = exposure;
    grade.uniforms.uSeed.value = seed;
    renderer.setRenderTarget(null);
    out.render();
  };
  return {
    resize, compose, clearSum, gather, finish, bloom,
  };
}
