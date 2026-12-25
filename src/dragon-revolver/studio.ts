import * as THREE from 'three';

/** Soft slate glow behind the prop, so dark metal keeps a readable outline. */
function backdrop(): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(30, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec4 c;
        void main() { c = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = c; }
      `,
      fragmentShader: /* glsl */ `
        varying vec4 c;
        void main() {
          vec2 p = c.xy / c.w;
          float d = length((p - vec2(.05, .08)) * vec2(.85, 1.));
          vec3 k = mix(vec3(.0035, .0038, .005), vec3(.040, .046, .060), exp(-d * d * 2.));
          k += vec3(.02, .008, .003) * exp(-dot(p - vec2(.5, -.1), p - vec2(.5, -.1)) * 3.);
          float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5);
          gl_FragColor = vec4(k + (n - .5) * .0016, 1.);
        }
      `,
    }),
  );
  // The fire's depth pass skips anything marked noDepth.
  mesh.userData.noDepth = true;
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return mesh;
}

type Softbox = [w: number, h: number, x: number, y: number, z: number, colour: number, gain: number];
const SOFTBOXES: Softbox[] = [
  [14, 2.6, 0, 8, 4, 0xfff4e6, 5.5],
  [14, 0.5, 0, 4.2, 9.5, 0xffffff, 5],
  [1.4, 9, -9, 2, 5, 0xbfd4ff, 5],
  [1.6, 8, 9, 2, 4, 0xffd2a0, 5],
  [16, 4, 0, -1.5, 11, 0x8d98b0, 0.55],
  [10, 1.4, 0, 3, -10, 0xa8bcff, 3.4],
  [14, 2.4, 0, -7, 6, 0xb08a70, 1.3],
  [5, 5, -7, 6, 6, 0xdfe8ff, 1.4],
];

/** Strip softboxes in a dark room, so metal edges read crisply. */
function reflections(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(
    new THREE.SphereGeometry(20),
    new THREE.MeshBasicMaterial({ color: 0x0a0b0e, side: THREE.BackSide }),
  ));
  for (const [w, h, x, y, z, colour, gain] of SOFTBOXES) {
    const box = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(gain), side: THREE.DoubleSide }),
    );
    box.position.set(x, y, z);
    box.lookAt(0, 0, 0);
    room.add(box);
  }
  const generator = new THREE.PMREMGenerator(renderer);
  const target = generator.fromScene(room, 0.01);
  generator.dispose();
  disposeTree(room);
  return target;
}

function light(colour: number, intensity: number, x: number, y: number, z: number): THREE.DirectionalLight {
  const lamp = new THREE.DirectionalLight(colour, intensity);
  lamp.position.set(x, y, z);
  return lamp;
}

/** Background, reflections and lights. Returns what the scene graph alone cannot dispose. */
export function buildStudio(renderer: THREE.WebGLRenderer, scene: THREE.Scene, shadowSize: number): () => void {
  scene.background = new THREE.Color(0x060607);
  const environment = reflections(renderer);
  scene.environment = environment.texture;
  scene.environmentIntensity = 1.05;

  const key = light(0xfff1e0, 2, 3, 6, 5);
  key.castShadow = true;
  key.shadow.mapSize.set(shadowSize, shadowSize);
  key.shadow.bias = -0.0002;
  key.shadow.normalBias = 0.01;
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 16 });
  scene.add(backdrop(), key, light(0xb4c6ff, 0.75, -4, 3, -6), light(0xffc9a0, 0.7, 1.5, -5, 4));

  return () => {
    key.dispose();
    environment.dispose();
  };
}

/** Free every geometry, material and texture below `root` once. */
export function disposeTree(root: THREE.Object3D): void {
  const used = new Set<{ dispose(): void }>();
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    used.add(mesh.geometry);
    if ((mesh as THREE.InstancedMesh).isInstancedMesh) used.add(mesh as THREE.InstancedMesh);
    for (const material of [mesh.material].flat()) {
      used.add(material);
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) used.add(value);
    }
  });
  for (const resource of used) resource.dispose();
}
