import { U, NOISE } from './weapon-mat-noise.js';

// Patch a physical material: vObj = object-space position, `surface` GLSL runs after the
// normal maps, `glow` adds emissive. `attr` declares extra per-vertex data (@ = attribute).
export function patch(mat, { attr = '', vert = '', surface = '', glow = '' }) {
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vObj;varying vec3 vObjN;${attr.replace(/@/g, 'attribute')}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvObj=position;vObjN=normal;${vert}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vObj;varying vec3 vObjN;uniform float uHeat,uTime;uniform mat3 normalMatrix;${attr.replace(/@[^;]*;/g, '')}${NOISE}${mat.userData.fn ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${surface}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${glow}`);
  };
  mat.customProgramCacheKey = () => surface + glow + attr;
  return mat;
}
