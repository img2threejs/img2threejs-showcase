import flight from './flight.json';
import * as THREE from 'three';
import { CLIP_SECONDS } from './motion.js';
import { createBurningShed } from './burning-shed.js';
import { Q } from './vendor/ultra-elements/engine/quality.js';
import { PostFX } from './vendor/ultra-elements/engine/PostFX.js';
import { U } from './vendor/ultra-elements/vfx/common.js';
import { FluidVolume } from './vendor/ultra-elements/vfx/FluidVolume.js';
import { MAX_SRC } from './vendor/ultra-elements/vfx/FluidVolume.glsl.js';
import { FxTarget } from './vendor/ultra-elements/vfx/FxTarget.js';
import { bakeNoise } from './vendor/ultra-elements/vfx/noise.js';

const HZ = 30;
const STEP = 1 / HZ;
const FRAMES = HZ * CLIP_SECONDS;
const WRAP = tick => THREE.MathUtils.euclideanModulo(tick, FRAMES);
const guideSpecs = [
  ...['00', '03', '06', '08'].map(index => [`Trunk_${index}`, .095, -.045, .065]),
  ['Head_00', .051, -.028, .064],
  ...['L', 'R'].flatMap(side => [
    ...['03', '05', '07', '09'].map(index => [`Wing${side}3_${index}`, .060, -.065, .015]),
    [`Wing${side}0_09`, .052, -.038, .020],
  ]),
  ...[0, 1, 2, 4, 6].map(index => [`Plume${index}_09`, .059, -.050, .018]),
];

// Project the ignition guides onto the visible feather-bearing skin once.
// Skin those vertices through the clip so the fluid cannot detach at a joint.
function sampleAnchors(mesh, root, mixer, full) {
  mixer.setTime(0);
  root.updateMatrixWorld(true);
  const p = new THREE.Vector3(), inverse = mesh.matrixWorld.clone().invert();
  const sites = guideSpecs.map(([name, radius, back, up], slot) => {
    if (full) return { name, vertex: flight.sites[slot], radius, history: new Float32Array(FRAMES * 3) };
    const bone = mesh.skeleton.getBoneByName(name);
    const goal = bone.getWorldPosition(new THREE.Vector3()).add(p.set(back,up,0)).applyMatrix4(inverse);
    const local = goal.clone().applyMatrix4(mesh.bindMatrix)
      .applyMatrix4(bone.matrixWorld.clone().invert())
      .applyMatrix4(mesh.skeleton.boneInverses[mesh.skeleton.bones.indexOf(bone)].clone().invert())
      .applyMatrix4(mesh.bindMatrixInverse);
    const { position, skinIndex } = mesh.geometry.attributes;
    const chain = name.startsWith('Plume') ? 'TailSkin' : name.slice(0,5);
    const accept = mesh.skeleton.bones.map(b => b.name.startsWith(chain));
    let vertex = -1, best = Infinity;
    for (let i = 0; i < position.count; i++) {
      if (!accept[skinIndex.getX(i)]) continue;
      const d = p.fromBufferAttribute(position,i).distanceToSquared(local);
      if (d < best) { best = d; vertex = i; }
    }
    if (vertex < 0) throw new Error(`Missing ignition surface for ${name}`);
    return { name, vertex, radius, history: new Float32Array(FRAMES * 3) };
  });
  for (let tick = 0; tick < FRAMES; tick++) {
    mixer.setTime(tick * STEP);
    root.updateMatrixWorld(true);
    for (const { vertex, history } of sites) {
      mesh.getVertexPosition(vertex,p).applyMatrix4(mesh.matrixWorld).toArray(history,tick*3);
    }
  }
  mixer.setTime(0);
  return sites;
}

const random = i => {
  const n = Math.sin(i * 78.233 + 12.9898) * 43758.5453123;
  return n - Math.floor(n);
};

function createEmbers(scene, sites) {
  const count = 400;
  const positions = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const warmth = new THREE.BufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage);
  const size = new THREE.BufferAttribute(new Float32Array(count), 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions);
  geometry.setAttribute('aWarmth', warmth);
  geometry.setAttribute('aSize', size);
  const pixels = { value: 1 };
  const material = new THREE.ShaderMaterial({
    uniforms: { uPixelsPerMetre: pixels }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aWarmth, aSize;
      uniform float uPixelsPerMetre;
      varying float vWarmth;
      void main() {
        vWarmth = aWarmth;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = max(aSize * uPixelsPerMetre, 1.4);
      }`,
    fragmentShader: `
      varying float vWarmth;
      void main() {
        vec2 v = gl_PointCoord * 2.0 - 1.0;
        float r = dot(v, v);
        float alpha = exp(-4.4 * r) * (1.0 - smoothstep(0.5, 1.0, r)) * vWarmth;
        gl_FragColor = vec4(mix(vec3(1.9, 0.15, 0.004), vec3(7.0, 2.7, 0.35), vWarmth), alpha);
      }`,
  });
  const sparks = new THREE.Points(geometry, material);
  sparks.name = 'Phoenix embers';
  sparks.frustumCulled = false;
  scene.add(sparks);
  const seeds = Array.from({ length: count }, (_, i) => {
    size.setX(i, .0010 + .0042 * random(i * 6 + 1) ** 3);
    return {
      site: sites[i % sites.length], birth: i / count * CLIP_SECONDS,
      life: .42 + 1.2 * random(i * 6 + 2), dx: -.18 - .43 * random(i * 6 + 3),
      dy: .18 + .65 * random(i * 6 + 4), dz: .61 * (random(i * 6 + 5) - .5), k: random(i * 6 + 6),
    };
  });
  return {
    sparks,
    update(seconds, height, camera) {
      pixels.value = height * .5 * camera.projectionMatrix.elements[5];
      for (let i = 0; i < count; i++) {
        const { site, birth, life, dx, dy, dz, k } = seeds[i];
        const age = THREE.MathUtils.euclideanModulo(seconds - birth, CLIP_SECONDS);
        if (age >= life) { warmth.setX(i, 0); continue; }
        const j = WRAP(Math.round(birth * HZ)) * 3;
        const trail = .034 * (Math.sin(age * (7 + 4 * k) + k * 6) - Math.sin(k * 6));
        positions.setXYZ(i, site.history[j] + dx * age + trail, site.history[j + 1] + dy * age + .10 * age ** 2,
          site.history[j + 2] + dz * age - trail);
        const envelope = Math.min(1, age * 28) * (1 - age / life) ** 1.4;
        warmth.setX(i, envelope * (.72 + .28 * Math.sin(age * (39 + 20 * k) + k * 12)));
      }
      positions.needsUpdate = warmth.needsUpdate = true;
    },
  };
}

export function createPhoenixFire(renderer, scene, camera, mesh, root, mixer, featherLayer, shedMeshes, full, mobile) {
  const sites = sampleAnchors(mesh, root, mixer, full);
  const embers = createEmbers(scene, sites);
  embers.sparks.visible = false;
  const hdr = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: Math.min(4, renderer.capabilities.maxSamples),
    depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType),
  });
  const fx = { renderer, scenes: { fx: new THREE.Scene() }, systems: [] };
  const shed = createBurningShed(fx.scenes.fx, featherLayer, shedMeshes);
  const target = new FxTarget(renderer);
  const post = new PostFX(renderer);
  Object.assign(post.params, {
    autoExposure: false, exposure: .95, bloomThreshold: .85, bloomStrength: .22,
    bloomLevels: 5, saturation: 1.18, motionBlur: 0,
  });
  Object.assign(Q, { fluidRes: mobile ? 44 : 72, fluidDomains: 1, fluidIterations: mobile ? 7 : 12 });
  U.uOrthographic.value = true;
  U.uSceneDepth.value = hdr.depthTexture;
  U.uSceneColor.value = hdr.texture;
  U.uSunDir.value.set(-.34, .85, -.43).normalize();
  U.uSunColor.value.set(.36, .49, .78);
  U.uAmbient.value.set(.22, .26, .32);
  bakeNoise(renderer, { noiseSize: mobile ? 64 : 128 });
  const fluid = FluidVolume.get(fx);
  const domain = fluid.acquire({ size: [2.36, 1.82, 1.82], position: new THREE.Vector3(-.61, .31, 0) });
  U.uFloorY.value = domain.position.y - domain.size.y; // Below the solver: no ground boundary in the sky.
  Object.assign(domain, {
    ignition: .21, burnRate: 5.3, heatPerFuel: .89, expansion: .37, sootYield: .32,
    buoyancy: 2.8, sootWeight: .12, damping: .46, vorticity: 4.8,
    cooling: 1.38, radiative: .80, sootDecay: .76, fuelDecay: 2.2,
    turbulence: 2.8, turbulenceFreq: .73, sootErode: .022, sootCool: 2.0,
    temperature: 1830, emission: 8.5, sootDensity: 5.5, flameDensity: 1.2, fireLight: .95,
    detailFreq: .52, detailErode: .042, detailHeat: .34, upres: 2.0, upresScale: 2.6,
    edgeFade: 4, sky: 1.05, sun: 1.2,
  });
  domain.tint.setRGB(1, .74, .23);
  domain.sootColor.setRGB(.37, .41, .46);

  const size = new THREE.Vector2();
  const source = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), noise: .76, noiseScale: 11, radial: .12, coupling: 18 };
  const prev = new THREE.Vector3();
  let tick = null;

  function simulate(frame) {
    const phase = WRAP(frame);
    U.uTime.value = frame * STEP;
    U.uDt.value = STEP;
    U.uFrame.value = frame;
    domain.nSrc = 0;
    if (domain.fresh) {
      fluid.clearDomain(domain);
      domain.lastOrigin.copy(domain.position).addScaledVector(domain.size, -.5);
    }
    for (const [i, { radius, history }] of sites.entries()) {
      source.pos.fromArray(history, phase * 3);
      prev.fromArray(history, WRAP(phase - 1) * 3);
      const pulse = .78 + .22 * Math.sin(frame * .43 + i * 4.17);
      source.radius = radius * (.85 + .29 * pulse);
      source.seed = i * .143;
      const load = i < 4 ? .72 : 1.18;
      source.fuel = 10.8 * pulse * load;
      source.temp = 10.0 * pulse * load;
      source.soot = .19;
      source.vel.subVectors(source.pos, prev).multiplyScalar(8).clampLength(0, .85);
      source.vel.x = Math.min(source.vel.x, .25) - .72;
      source.vel.y += .24;
      source.vel.z += .07 * Math.sin(frame * .18 + i);
      domain.emit(source);
    }
    fluid.step(domain, STEP);
  }

  return {
    emitterCount: sites.length, sites,
    maxSources: MAX_SRC,
    grid: domain.dim,
    shed,
    composite: target.comp,
    resize() {
      renderer.getDrawingBufferSize(size);
      if (size.x === 0 || size.y === 0) return;
      hdr.setSize(size.x, size.y);
      U.uResolution.value.copy(size);
      target.setSize(size.x, size.y, mobile ? .4 : .5);
      post.setSize(size.x, size.y);
    },
    draw(seconds) {
      const next = Math.floor(seconds * HZ + 1e-5);
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      camera.updateMatrixWorld();
      U.uNearFar.value.set(camera.near, camera.far);
      // Scrubbing reconstructs the near wake; normal playback keeps the persistent smoke field.
      if (tick === null || next < tick || next - tick > 8) {
        domain.clear();
        tick = next - 23;
      }
      while (tick < next) simulate(++tick);
      for (const system of fx.systems) system.update(0, camera);
      embers.update(seconds, size.y, camera);
      embers.sparks.visible = true;
      renderer.setRenderTarget(hdr);
      renderer.clear();
      renderer.render(scene, camera);
      embers.sparks.visible = false;
      const composite = target.render(fx.scenes.fx, camera, hdr.texture);
      post.render(composite, STEP, hdr.texture);
      renderer.setRenderTarget(null);
      renderer.autoClear = autoClear;
    },
  };
}
