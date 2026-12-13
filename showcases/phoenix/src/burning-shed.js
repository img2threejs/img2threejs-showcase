import * as THREE from 'three';
import { createShedFeathers } from './shed-feathers.js';
import { flightTimeline, SHED_JOINTS } from './shed-rig.js';
import { COMMON_GLSL, FX_BLENDING, FX_FRAG_HEAD, FX_OUT_GLSL, FX_VERT_HEAD, NOISE_GLSL, U } from './vendor/ultra-elements/vfx/common.js';

const attachment = `
  in vec3 aRoot, aCombustion;
  vec3 emberRoot() { return (modelMatrix * vec4(aRoot, 1.0)).xyz; }
`;

// Small ellipsoidal combustion volumes, not camera-facing textures. The box's back face is
// just a ray endpoint; each sample tests the feather's turbulent tapered temperature field.
const FLAME_VERT = FX_VERT_HEAD + COMMON_GLSL + attachment + `
  out vec3 vBox;
  out float vDepth;
  flat out vec3 vRadii;
  flat out vec2 vHeat;
  void main() {
    float len = aCombustion.x, age = aCombustion.y, seed = aCombustion.z;
    float fuel = .43 + .57 * pow(seed, 1.7);
    float scale = (.66 + .34 * smoothstep(0.0, .054, age)) * (.82 + .18 * sin(age * (24.0 + seed * 25.0) + seed * 32.0));
    vRadii = vec3(.003 + len * .059, .007 + len * .155, .003 + len * .059) * scale * fuel;
    vHeat = vec2(age, seed);
    vBox = position;
    vec3 world = emberRoot() + vec3(0.0, vRadii.y * .74, 0.0) + vBox * vRadii;
    vec4 eye = viewMatrix * vec4(world, 1.0);
    vDepth = -eye.z;
    gl_Position = projectionMatrix * eye;
  }
`;

const FLAME_FRAG = FX_FRAG_HEAD + COMMON_GLSL + NOISE_GLSL + FX_OUT_GLSL + `
  in vec3 vBox;
  in float vDepth;
  flat in vec3 vRadii;
  flat in vec2 vHeat;
  void main() {
    vec3 dir = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
    vec3 ray = dir / vRadii;
    float dt = .16 / length(ray);
    float occlusion = sceneViewZ();
    vec3 light = vec3(0.0);
    float fog = 0.0;
    for (int i = 0; i < 20; i++) {
      float s = (float(i) + .5) * dt;
      vec3 q = vBox - ray * s;
      if (any(greaterThan(abs(q), vec3(1.01)))) break;
      float depth = vDepth - s, y = q.y * .5 + .5;
      if (depth > occlusion || y <= .04) continue;
      vec3 n = curl3(vec3(q.x, q.y - vHeat.x * 6.0, q.z) * .34 + vHeat.y);
      float drift = .18 + .54 * sin(vHeat.y * 41.0 + vHeat.x * 9.0);
      q.xz += y * (.66 * n.xz + vec2(.16 + drift, .32 * cos(vHeat.y * 61.0 - vHeat.x * 7.0)));
      float cone = 1.0 - smoothstep(.11, .61 * (1.0 - y) + .12, length(q.xz));
      float falloff = smoothstep(.045,.24,y) * (1.0 - smoothstep(.59,1.0,y));
      float temp = cone * falloff;
      float k = temp * temp * temp;
      light += blackbody(1040.0 + 1400.0 * temp) * vec3(1.0,.79,.32) * k * (.16 + .35 * vHeat.y);
      fog += .009 * temp;
    }
    if (dot(light, light) < 1e-5) discard;
    fxOut(vec3(.12,.038,.009), fog, light, vec2(0.0), vDepth);
  }
`;

const SPARK_VERT = FX_VERT_HEAD + COMMON_GLSL + attachment + `
  uniform float uShedPixelScale;
  out float vFlicker, vDepth;
  void main() {
    float age = aCombustion.y, seed = aCombustion.z;
    float index = position.x;
    float period = .13 + seed * .11;
    float drift = mod(age + period * index * .49, period);
    float launch = age - drift;
    if (launch <= 0.0) { gl_Position=vec4(2.,2.,2.,1.); return; }
    vec3 world = emberRoot() + drift * vec3(-.18 + .12 * sin(seed * 43.0 + index), .25 + seed * .19,
                    .14 * cos(seed * 83.0 + index * 4.0));
    vec4 eye = viewMatrix * vec4(world, 1.0);
    vDepth = -eye.z;
    vFlicker = (1.0 - drift / period) * smoothstep(0.0,.021,launch) * (.55 + .45 * sin(seed * 71.0 + age * 19.0));
    gl_PointSize = max(1.15, uShedPixelScale * (.0019 + .0017 * seed));
    gl_Position = projectionMatrix * eye;
  }
`;
const SPARK_FRAG = FX_FRAG_HEAD + COMMON_GLSL + FX_OUT_GLSL + `
  in float vFlicker, vDepth;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float k = exp(-4.7 * dot(p,p)) * vFlicker * softFade(vDepth, .025);
    fxOut(vec3(0.0), 0.0, vec3(3.1,.95,.10) * k, vec2(0.0), vDepth);
  }
`;

export function createBurningShed(fxScene, { group, events }, models) {
  const enabled = { value: false }, uShedPixelScale = { value: 1 };
  const timeline = flightTimeline(events);
  const meshes = createShedFeathers(group, models, events, timeline, enabled);
  const capacity = events.length * timeline.generations;
  const roots = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const combustion = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
  function geometry(base) {
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('aRoot', roots);
    g.setAttribute('aCombustion', combustion);
    return g;
  }
  const material = (vertexShader, fragmentShader, options) => new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader, fragmentShader,
    uniforms: { ...U, uShedPixelScale }, ...FX_BLENDING, ...options,
  });
  const flame = new THREE.Mesh(geometry(new THREE.BoxGeometry(2, 2, 2)), material(FLAME_VERT, FLAME_FRAG, { side: THREE.BackSide, depthTest: false }));
  const dots = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3));
  const sparks = new THREE.Points(geometry(dots), material(SPARK_VERT, SPARK_FRAG));
  const trails = new THREE.Group();
  trails.name = 'Shed feather flames and sparks';
  flame.frustumCulled = sparks.frustumCulled = false;
  trails.matrixAutoUpdate = false;
  trails.add(flame, sparks);
  fxScene.add(trails);

  const a = new THREE.Vector3(), b = new THREE.Vector3();
  let active = 0;
  function attachFlame({ joints, matrix, scale, event }, age) {
    const char = THREE.MathUtils.smoothstep(age, .05, 1.45);
    const front = Math.min(SHED_JOINTS - 1, (1.02 - .46 * char) * (SHED_JOINTS - 1));
    const j = Math.min(SHED_JOINTS - 2, Math.floor(front));
    a.setFromMatrixPosition(joints[j].matrixWorld);
    b.setFromMatrixPosition(joints[j + 1].matrixWorld);
    a.lerp(b, front - j).applyMatrix4(matrix);
    roots.setXYZ(active, a.x, a.y, a.z);
    combustion.setXYZ(active++, scale.x, age, event.seed);
  }

  return {
    ...timeline, ...meshes, trails,
    update(show, burning, seconds, camera, showGuide = false) {
      enabled.value = trails.visible = show && burning;
      active = 0;
      meshes.update(show, seconds, showGuide, trails.visible ? attachFlame : null);
      if (!trails.visible) return;
      roots.needsUpdate = combustion.needsUpdate = true;
      flame.geometry.instanceCount = sparks.geometry.instanceCount = active;
      uShedPixelScale.value = .5 * U.uFxResolution.value.y * camera.projectionMatrix.elements[5];
      meshes.gear.updateWorldMatrix(true, false);
      trails.matrix.copy(meshes.gear.matrixWorld);
      trails.matrixWorldNeedsUpdate = true;
    },
  };
}
