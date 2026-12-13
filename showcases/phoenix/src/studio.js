import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as THREE from 'three';

export function studioScene(subject) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x808080);
  scene.add(subject, new THREE.HemisphereLight(0xffffff, 0xa6a6a6, 2));
  for (const [x, y, z] of [[1, 1, 1], [1, 1, -1], [-1, 1, 1], [-1, 1, -1]]) {
    const light = new THREE.DirectionalLight(0xffffff, 0.55);
    light.position.set(x, y, z);
    scene.add(light);
  }
  return scene;
}
export function studioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  return tex;
}
