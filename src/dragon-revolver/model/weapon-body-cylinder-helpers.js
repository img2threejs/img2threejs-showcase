// Small shared helpers for the cylinder and grip builders.
import * as THREE from 'three';

export const PI = Math.PI;

// The builders are full of tiny geometry + material pairs.
export const mesh = (geometry, material) => new THREE.Mesh(geometry, material);

// A YZ outline is extruded along +Z and then turned to face along X. Mirroring it
// back flips the winding, so swap the first two vertices of every triangle for
// every attribute (position, normal and uv) to restore the front face.
export function flipWinding(geometry) {
  const attributes = geometry.attributes;
  for (const name of Object.keys(attributes)) {
    const a = attributes[name], size = a.itemSize;
    for (let i = 0; i < a.count; i += 3) for (let q = 0; q < size; q++) {
      const t = a.array[i * size + q];
      a.array[i * size + q] = a.array[(i + 1) * size + q];
      a.array[(i + 1) * size + q] = t;
    }
  }
}
