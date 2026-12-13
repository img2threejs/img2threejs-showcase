import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { fitWingVanes } from './vane-field.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

export async function unpack(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Missing exhibit asset');
  // Pages may serve a gzipped file as bytes or transparently decode it.
  const bytes = await response.blob();
  const signature = new Uint8Array(await bytes.slice(0, 2).arrayBuffer());
  if (signature[0] !== 31 || signature[1] !== 139) return bytes.arrayBuffer();
  return new Response(bytes.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

export async function loadModel(url) {
  return loader.parseAsync(await unpack(url), '');
}

export async function loadBird(full) {
  const url = full ? new URL('../assets/detail.glb.gz', import.meta.url)
    : new URL('../assets/flight.glb.gz', import.meta.url);
  const asset = await loadModel(url);
  const mesh = asset.scene.getObjectByProperty('isSkinnedMesh', true);
  const geometry = mesh.geometry;
  geometry.setAttribute('vane', geometry.attributes._vane);
  geometry.deleteAttribute('_vane');
  if (full) {
    // The tail field is baked. Reconstruct the wing field from the untouched positions.
    fitWingVanes(geometry);
    const weights = geometry.attributes.skinWeight;
    const normalized = new Float32Array(weights.array.length);
    for (let i = 0; i < normalized.length; i++) normalized[i] = weights.array[i] / 65535;
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(normalized, 4));
  }
  return { root: asset.scene, mesh, fly: THREE.AnimationClip.findByName(asset.animations, 'Fly') };
}

// Nine fitted heights and nine skin attachment indices follow each guide's frame.
export async function loadGuides() {
  const data = new Float32Array(await unpack(new URL('../assets/guides.bin.gz', import.meta.url)));
  const guides = [];
  for (let j = 0; j < data.length; j += 36) {
    const vector = offset => new THREE.Vector3().fromArray(data, j + offset);
    guides.push({
      type: data[j], length: data[j+1], width: data[j+2], bend: data[j+3], cup: data[j+4], lift: data[j+5],
      root: vector(6), normal: vector(9), direction: vector(12), across: vector(15),
      heights: data.subarray(j+18,j+27),
      strandAnchors: Array.from(data.subarray(j+27,j+36), i => i < 0 ? undefined : i),
    });
  }
  return guides;
}
