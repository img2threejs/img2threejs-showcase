// One state, one picture: applies the state to the scene, places the camera, and draws through post.
import * as THREE from 'three';
import { U } from './mats.js';
import { S as SP } from './spirit/shader.js';
import { V, PI } from './lib/math.js';

export function makeRender(ctx) {
  const {
    renderer, scene, camera, studio, post,
    sword, spirit, soul, coil, fx, setCamera,
  } = ctx;
  let shadowKey = '';
  return function render(state, opt = {}) {
    U.uTime.value = state.time;
    U.uGlint.value = state.glint;
    const level = state.studio ?? 1;
    U.uStudio.value = level;
    studio.setLevel(level);
    const s = state.saya;
    sword.saya.visible = !!s;
    if (s) sword.setSaya(...s);
    const sp = state.spirit;
    const k = JSON.stringify([s, state.swordX ?? 0, !!sp]);
    if (state.coil || coil.active) shadowKey = '';
    coil.update(state.coil);
    if (sp || k !== shadowKey) {
      shadowKey = k;
      renderer.shadowMap.needsUpdate = true;
    }
    sword.sword.position.x =
      state.swordX ?? 0;
    U.uRake.value.set(
      ...(state.rake ?? [30, 0]), 0, 0,
    );
    U.uFrost.value.set(
      ...(state.frost ?? [9, 0, 0]), 0,
    );
    spirit.group.visible = !!sp;
    U.uEngr.value =
      sp?.engr ?? state.engr ?? 0;
    if (sp) {
      SP.uI.value = sp.intensity ?? 1;
      SP.uA.value = sp.alpha ?? 1;
      spirit.update(sp);
    }

    scene.updateMatrixWorld(true);
    {
      const c = state.camera;
      const t = setCamera(c);
      studio.aim(
        state.light, t,
        Math.min(80, Math.max(11, c.dist * Math.tan(c.fov * PI / 360) * 2.6)),
      );
    }
    if (opt.lens
      && state.camera.aperture) {
      // Slide over the open lens while staying aimed at the plane in focus: true depth of field.
      const m = camera.matrixWorld.elements;
      const d = typeof state.camera.focus === 'number'
        ? state.camera.focus : state.camera.dist;
      const p = camera.position.clone()
        .add(V(-m[8], -m[9], -m[10]).multiplyScalar(d));
      const r = state.camera.roll;
      camera.position
        .addScaledVector(V(m[0], m[1], m[2]), opt.lens[0] * state.camera.aperture)
        .addScaledVector(V(m[4], m[5], m[6]), opt.lens[1] * state.camera.aperture);
      camera.lookAt(p);
      if (r) camera.rotateZ(r * PI / 180);
    }
    if (opt.jitter) {
      const w = innerWidth * renderer.getPixelRatio();
      const h = innerHeight * renderer.getPixelRatio();
      camera.setViewOffset(w, h, opt.jitter[0], opt.jitter[1], w, h);
    } else if (camera.view) {
      camera.clearViewOffset();
    }
    camera.updateMatrixWorld();
    U.uCamObj.value.copy(camera.position)
      .applyMatrix4(new THREE.Matrix4().copy(sword.sword.matrixWorld).invert());
    coil.camera(U.uCamObj.value);
    soul.update(
      state.soul ?? { time: state.time },
      camera, sword.sword.matrixWorld,
    );
    if (sp) {
      spirit.light(
        sword.rig.matrixWorld, camera.matrixWorldInverse,
        .3 * (sp.intensity ?? 1) * (sp.cast ?? 1),
      );
    } else {
      U.uSpine.value.forEach(v => v.set(0, 0, 0, 0));
    }
    soul.render(renderer, camera);
    const air = fx.update(
      state.fx, camera, sp,
    );
    post.compose({
      ...air,
      dist: camera.position.length(),
      air: state.fx?.air ?? .00016 * (.25 + .75 * level),
    }, opt.sample ?? 0);
    if (!opt.raw) {
      post.finish(false, state.exposure ?? 1, state.time);
    }
  };
}

// Halton sequence, for the jitter and the lens samples.
const HALTON = (i, b) => {
  let f = 1, r = 0;
  for (i++; i > 0; i = Math.floor(i / b)) {
    f /= b;
    r += f * (i % b);
  }
  return r;
};

// Gather n instants across the shutter into one picture; at(k) gives the state k frames away.
export function makeGathered(ctx) {
  const { post, render } = ctx;
  return function gathered(at, n) {
    const shutter = at(0).shutter ?? .5;
    post.clearSum();
    // A discharge is much shorter than the shutter: only the instants near its middle see the lightning.
    const when = i => ((HALTON(i, 7) + .5 / n) % 1 - .5) * shutter;
    const lit = i => Math.abs(when(i)) < Math.max(.03, .6 * shutter / n);
    let hits = 0;
    for (let i = 0; i < n; i++) hits += lit(i);
    for (let i = 0; i < n; i++) {
      const a = HALTON(i, 5) * 2 * PI;
      const r = Math.sqrt((i + .5) / n);
      const s = at(when(i));
      if (s.fx) {
        s.fx.snap = !hits ? 1 : lit(i) ? n / hits : 0;
        if (n > 11) s.fx.slice = 5 * shutter / 30 / n;
      }
      render(s, {
        raw: true, sample: i,
        jitter: [HALTON(i, 2) - .5, HALTON(i, 3) - .5],
        lens: [Math.cos(a) * r, Math.sin(a) * r],
      });
      post.gather(1 / n);
    }
    const s = at(0);
    post.finish(true, s.exposure ?? 1, s.time);
  };
}
