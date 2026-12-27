// The ice palette of the spirit light: shared by the soul in the steel and by the lamps.
import * as THREE from 'three';
import { U } from '../mats.js';

// Each palette is five RGB triples: the deep water, the mid glow, the rim, the hot core and the
// colour the spirit light adds to every material.
export const PALETTES = {
  ice: {
    deep: [.008, .05, .17],
    mid: [.05, .30, .78],
    rim: [.38, .82, 1.45],
    hot: [.9, 1.2, 1.5],
    light: [.22, .58, 1],
  },
};

// The four colours of the spirit and the two overall levels: intensity and alpha.
export const S = {
  uDeep: { value: new THREE.Color() },
  uMid: { value: new THREE.Color() },
  uRim: { value: new THREE.Color() },
  uHot: { value: new THREE.Color() },
  uI: { value: 1 },
  uA: { value: 1 },
};

// Load a palette into the shared uniforms, so every shader that uses them changes together.
export function setPalette(name) {
  const p = PALETTES[name];
  S.uDeep.value.setRGB(...p.deep);
  S.uMid.value.setRGB(...p.mid);
  S.uRim.value.setRGB(...p.rim);
  S.uHot.value.setRGB(...p.hot);
  U.uSpiritCol.value.setRGB(
    ...p.light,
  );
}

setPalette('ice');
