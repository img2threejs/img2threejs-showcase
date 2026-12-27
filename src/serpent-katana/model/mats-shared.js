// The uniforms every patched material shares, the lamp list, and the patch that injects the GLSL.
import * as THREE from 'three';
import { NOISE, SPIRIT, FLASH_GLSL, FLASH_N, SPINE_N } from './mats-glsl.js';

// View-space spine samples (xyz) with their strength (w), for the spirit light.
export const U = {
  uTime: { value: 0 },
  uSpine: {
    value: Array.from({ length: SPINE_N }, () => new THREE.Vector4()),
  },
  uSpiritCol: {
    value: new THREE.Color(.25, .62, 1),
  },
  uEngr: { value: 0 },
  uGlint: { value: 30 },
  uGlintK: { value: 1 },
  uStudio: { value: 1 },
  uSoulTex: { value: null },
  uRes: {
    value: new THREE.Vector2(1920, 1080),
  },
  uCamObj: {
    value: new THREE.Vector3(),
  },
  uEyeP: {
    value: new THREE.Vector4(7.5, .3, 0, 0),
  },
  uRake: {
    value: new THREE.Vector4(30, 0, 0, 0),
  },
  uFrost: {
    value: new THREE.Vector4(9, 0, 0, 0),
  },
};

// The moving lamps, in world space (uFlashWorld) and view space (uFlash), with their radius and colour.
export const G = {
  uFlash: {
    value: Array.from({ length: FLASH_N }, () => new THREE.Vector4(0, 0, 0, 0)),
  },
  uFlashR: { value: new Array(FLASH_N).fill(26) },
  uFlashCol: { value: new THREE.Color(.5, .78, 1.25) },
  uFlashWorld: Array.from({ length: FLASH_N }, () => new THREE.Vector4(0, 0, 0, 0)),
};

// Copy the lamps of the current instant into the uniforms. `list` is [{p, w, r}].
export function setLamps(
  list, camera,
) {
  for (let i = 0; i < FLASH_N; i++) {
    const lamp = list[i];
    const world = G.uFlashWorld[i];
    const view = G.uFlash.value[i];
    if (!lamp || !(lamp.w > .001)) {
      world.set(0, 0, 0, 0);
      view.set(0, 0, 0, 0);
      continue;
    }
    world.set(lamp.p.x, lamp.p.y, lamp.p.z, lamp.w);
    const eye = lamp.p.clone().applyMatrix4(camera.matrixWorldInverse);
    view.set(eye.x, eye.y, eye.z, lamp.w);
    G.uFlashR.value[i] = lamp.r ?? 26;
  }
}

// A physical material, ready to be patched.
export const phys = o =>
  new THREE.MeshPhysicalMaterial(o);

// The screen-space derivative bump, shared by every surface.
const BUMP = `vec3 bump(vec3 n, float h, float k) {
  vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
  vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g * k + n * 1e-12);
}`;

let patchId = 0;

// Inject the shared GLSL into a physical material.
// surface: code at the normal maps; glow: code at the emissive map; data: read the aData attribute.
export function patch(mat, {
  surface = '', glow = '', data = false, fn = '', uniforms = {}, spirit = 1, gloss = 24, decl = '',
} = {}) {
  const key = 'k' + (patchId++);
  const attr = data ? 'attribute vec4 aData; varying vec4 vData;' : '';
  const fragAttr = data ? 'varying vec4 vData;' : '';
  const declared = Object.entries(uniforms)
    .map(([k, u]) => u.value?.isTexture ? `uniform sampler2D ${k};` : `uniform float ${k};`)
    .join('');
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, U, G, uniforms);
    delete s.uniforms.uFlashWorld;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vObj;${attr}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvObj = position;${data ? 'vData = aData;' : ''}`);
    const fs = s.fragmentShader;
    s.fragmentShader = fs
      .replace('#include <common>', `#include <common>
varying vec3 vObj;${fragAttr}
uniform float uTime, uEngr, uGlint, uGlintK, uStudio;${decl}
${declared}${NOISE}${SPIRIT}${FLASH_GLSL}
${BUMP}
${fn}`)
      .replace(
        '#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${surface}`,
      )
      .replace(
        '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      vec2 sf = spiritField(-vViewPosition, normal, ${gloss.toFixed(1)});
      totalEmissiveRadiance += uSpiritCol * ${spirit.toFixed(3)} * (sf.x * (diffuseColor.rgb * 1.15 + .03)
        + sf.y * mix(vec3(.3), diffuseColor.rgb * .8 + .25, metalnessFactor) * 1.35 * (1. - roughnessFactor));
      { vec2 fl = flashAt(-vViewPosition, normal, roughnessFactor);
        totalEmissiveRadiance += uFlashCol * (fl.x * diffuseColor.rgb * mix(1., .35, metalnessFactor)
          + fl.y * mix(vec3(.05), diffuseColor.rgb, metalnessFactor) * .8); }
      ${glow}`);
  };
  mat.customProgramCacheKey = () =>
    key;
  return mat;
}
