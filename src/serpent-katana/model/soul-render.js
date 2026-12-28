// The soul is rendered on its own into a texture the blade shows through its window.
import * as THREE from 'three';
import { U } from './mats.js';

export function makeTarget() {
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true });
  U.uSoulTex.value = target.texture;
  return target;
}

export function renderSoul(renderer, camera, scene, target, shown, point) {
  const w = renderer.domElement.width;
  const px = renderer.domElement.height;
  if (target.width !== w || target.height !== px) target.setSize(w, px);
  U.uRes.value.set(w, px);
  point.material.uniforms.uPx.value = px;
  const prev = renderer.getRenderTarget();
  const alpha = renderer.getClearAlpha();
  const colour = renderer.getClearColor(new THREE.Color());
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  if (shown) renderer.render(scene, camera);
  renderer.setRenderTarget(prev);
  renderer.setClearColor(colour, alpha);
}
