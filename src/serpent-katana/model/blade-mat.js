// The blade's material: mirror-polished steel, patched with the grain, the temper line, the crystals
// and the window into the soul.
import * as THREE from 'three';
import { patch } from './mats.js';
import { BLADE_DECL, BLADE_FN, BLADE_SURFACE } from './blade-glsl.js';
import { BLADE_GLOW } from './blade-glow.js';

export function bladeMat() {
  const steel = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: .12, envMapIntensity: 1.15 });
  return patch(steel, {
    data: true, gloss: 70,
    decl: BLADE_DECL,
    uniforms: {},
    fn: BLADE_FN,
    surface: BLADE_SURFACE,
    glow: BLADE_GLOW,
  });
}
