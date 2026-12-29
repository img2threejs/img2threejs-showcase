// Dark inspection studio: strip softboxes for long reflections, one shadow key, a single-sample composer.
import * as THREE from 'three';
import '../../lighting-r169.js';

// The softboxes of the environment map: a wide top light, a thin line along the mirror flats,
// a floor bounce, two side strips and a few small cards. [w, h, x, y, z, colour, intensity].
const SOFTBOXES = [
  [18, 2.6, 0, 8, 4, 0xfff2e2, 4.6],        // top softbox
  [18, .55, 0, 1.75, 10, 0xf4f8ff, 3.4],    // thin line that lies along the mirror flats
  [18, 3.2, 0, -3.6, 10, 0x9aa6c4, .85],    // soft floor bounce for the tempered side
  [1.3, 10, -9, 1.5, 5, 0xbcd2ff, 4.6],
  [1.5, 9, 9, 2, 4, 0xffd4a6, 4],
  [16, .8, 0, 4.6, 8.5, 0xffffff, 2.2],
  [12, 1.6, 0, 2.5, -10, 0xa9bdff, 3.2],
  [14, 2.2, 0, -8, 5, 0xb08a70, 1.1],
  [4, 4, -7, 6, 6, 0xdfe8ff, 1.4],
  [20, 9, 0, -.5, 13, 0x66728c, .34],
  [3, 3, 6, -1, 9, 0xe8eeff, .7],
  [2, 5, -4, -1, 10, 0xe8eeff, .5],
];

// The wall behind: a dark blue-grey that falls off from just above centre, with a warm smudge low right.
const BACKDROP_VERT = `varying vec4 c;
void main() {
  c = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  gl_Position = c;
}`;
const BACKDROP_FRAG = `
uniform vec3 uG;
uniform float uL;
varying vec4 c;
void main() {
  vec2 p = c.xy / c.w;
  float d = length((p - vec2(.03, .02)) * vec2(.7, 1.05));
  vec3 k = mix(vec3(.0019, .0022, .0031), uG, exp(-d * d * 1.9));
  k += vec3(.009, .004, .0015) * exp(-dot(p - vec2(.5, -.3), p - vec2(.5, -.3)) * 3.5);
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5);
  gl_FragColor = vec4(max(vec3(0.), k * (.06 + .94 * uL) + (n - .5) * .0012 * (.3 + .7 * uL)), 1.);
}`;

export function createStudio(
  stage, { pixelRatio },
) {
  const gl = new THREE.WebGLRenderer({
    antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true,
  });
  gl.setPixelRatio(pixelRatio);
  gl.toneMapping = THREE.NoToneMapping;   // post.js grades the finished picture
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = THREE.PCFShadowMap;
  gl.shadowMap.autoUpdate = false;
  stage.append(gl.domElement);
  const world = new THREE.Scene();
  world.background = new THREE.Color(0x050506);
  const lens = new THREE.PerspectiveCamera(22, 16 / 9, .5, 3000);

  const wall = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uG: { value: new THREE.Vector3(.0215, .025, .034) },
      uL: { value: 1 },
    },
    vertexShader: BACKDROP_VERT, fragmentShader: BACKDROP_FRAG,
  }));
  wall.renderOrder = -10;
  wall.frustumCulled = false;
  world.add(wall);

  // The environment map: a black room with the softboxes as bright cards.
  {
    const room = new THREE.Scene();
    room.add(new THREE.Mesh(
      new THREE.SphereGeometry(20),
      new THREE.MeshBasicMaterial({ color: 0x090a0e, side: THREE.BackSide }),
    ));
    const card = (bw, bh, bx, by, bz, col, inten) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), new THREE.MeshBasicMaterial({
        color: new THREE.Color(col).multiplyScalar(inten), side: THREE.DoubleSide,
      }));
      mesh.position.set(bx, by, bz);
      mesh.lookAt(0, 0, 0);
      room.add(mesh);
    };
    for (const b of SOFTBOXES) card(...b);
    const pmrem = new THREE.PMREMGenerator(gl);
    world.environment = pmrem.fromScene(room, .006).texture;
    world.environmentIntensity = 1;
  }

  // One shadow key from high right, a cold rim from behind left, a warm bounce from below.
  const keyLight = new THREE.DirectionalLight(0xfff0dd, 1.7);
  keyLight.position.set(40, 90, 90);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(4096, 2048);
  keyLight.shadow.bias = -.0003;
  keyLight.shadow.normalBias = .12;
  keyLight.shadow.radius = 3;
  Object.assign(keyLight.shadow.camera, {
    left: -75, right: 75, top: 40, bottom: -40, near: 20, far: 300,
  });
  world.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0xaec8ff, 2.6);
  rimLight.position.set(-50, 40, -80);
  world.add(rimLight);
  const underLight = new THREE.DirectionalLight(0xf0d4c0, .35);
  underLight.position.set(20, -60, 50);
  world.add(underLight);

  const levels = {
    key: keyLight.intensity, rim: rimLight.intensity, under: underLight.intensity,
    g: wall.material.uniforms.uG,
  };

  // Studio light level: 0 is darkness, 1 is the full inspection light.
  const setLight = (level, mood = 1) => {
    keyLight.intensity = levels.key * level;
    rimLight.intensity = levels.rim * level;
    underLight.intensity = levels.under * level;
    world.environmentIntensity = .015 + .985 * level;
    // The wall behind never falls to pure black with the lamps: the quiet beats keep a floor of air
    // between the sword and the dark.
    wall.material.uniforms.uL.value = Math.max(level, Math.min(.6, level * 10)) * mood;
  };

  // Lamp positions for a shot: given in the lens's own axes (right, up, towards the lens), or left
  // as the studio has them.
  const rest = {
    key: keyLight.position.clone().normalize(),
    rim: rimLight.position.clone().normalize(),
  };
  const dir = new THREE.Vector3();
  const aimLights = (light, target, half) => {
    for (const [obj, name] of [[keyLight, 'key'], [rimLight, 'rim']]) {
      if (light?.[name]) dir.set(...light[name]).normalize().transformDirection(lens.matrixWorld);
      else dir.copy(rest[name]);
      obj.position.copy(target).addScaledVector(dir, 170);
      obj.target.position.copy(target);
      obj.target.updateMatrixWorld();
      obj.updateMatrixWorld();
    }
    keyLight.intensity *= light?.keyI ?? 1;
    rimLight.intensity *= light?.rimI ?? 1;
    world.environmentIntensity *= light?.envI ?? 1;
    // The shadow map closes in on what the lens sees, so close shots get crisp contact
    // shadows.
    const shadowCam = keyLight.shadow.camera;
    Object.assign(shadowCam, {
      left: -half * 1.25, right: half * 1.25, top: half * .75, bottom: -half * .75, near: 20, far: 360,
    });
    shadowCam.updateProjectionMatrix();
    keyLight.shadow.normalBias = .02 + half * .0013;
    keyLight.shadow.bias = -.0002 - half * .000002;
  };

  const resize = (w, h) => {
    gl.setSize(w, h);
    lens.aspect = w / h;
    lens.updateProjectionMatrix();
  };

  return {
    renderer: gl, scene: world, camera: lens, resize,
    setLevel: setLight, aim: aimLights, key: keyLight, rim: rimLight,
  };
}
