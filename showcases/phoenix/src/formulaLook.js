// "Formula look": the kernel evaluated per point on the GPU, white points blended additively on black,
// the post's aesthetic in 3D. Same terms as kernel.point3 (GLSL port).
import * as THREE from 'three';

const VERT = /* glsl */ `
uniform float uT;
uniform float uSize;
uniform vec4 uEnv;     // envBase, envAmp, envFreq, envPhase (unused here: k comes precomputed)
uniform vec3 uE;       // eScale, eOffset, dOffset
uniform vec3 uFrill;   // frillAmp, frillFreq, limbGain
uniform vec4 uWave;    // waveBase, waveAmp, waveE, waveD
uniform vec4 uC;       // waveT, phaseT, phase, swayAmp
uniform vec4 uOut;     // tiltAmp, dScale, center, metersPerPx
uniform float uSwayZ;
uniform vec3 uFlap;    // phaseD, flapAmp, flapPhase (1, 0, 0 in the sketch)
uniform mat3 uFrame;   // root transform of the kernel frame (identity in the sketch)
uniform vec3 uFrameT;
attribute float aY;
attribute float aK;
attribute float aPhi;
attribute float aFrill;
attribute float aHeat;
varying float vFade;
varying float vHeat;
void main() {
  #ifdef FORMULA_OVERLAY
    // Stratify the dense simulation samples so its dots don't turn into a filled mask.
    if ((uint(gl_VertexID) * 2654435761u >> 29) != 0u) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 1.0;
      return;
    }
  #endif
  float y = aY;
  float k = aK;
  float e = y * uE.x + uE.y;
  float d = length(vec2(k, e)) - uE.z;
  float c = uFlap.x * d - uC.y * uT + uC.z;
  float wave = uWave.x + uWave.y * sin(uWave.z * e + uWave.w * d + uC.x * uT);
  float q = uFrill.x * sin(k * uFrill.y) + k * y * uFrill.z * wave;
  float cp = cos(aPhi);
  float sp = sin(aPhi);
  float lat = q * cp;
  float sc = sin(c);
  vec3 p = vec3(uC.w * cos(c) + lat, uOut.z - (uOut.y * d + uOut.x * lat * sc), q * sp);
  float f = aFrill * sin(uFrill.y * k);
  p.x += -sp * f;
  p.z += cp * f + uSwayZ * sc;
  p.x += uFlap.y * q * abs(sp) * sin(c + uFlap.z);
  p = uFrame * (p * uOut.w) + uFrameT;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize;
  vFade = 1.0;
  vHeat = aHeat;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
uniform float uFire;   // 1: colour from the heat gradient (ember -> crimson -> orange -> gold -> pale), 0: uColor
varying float vFade;
varying float vHeat;
vec3 fire(float h) {
  vec3 c = mix(vec3(0.55, 0.03, 0.02), vec3(0.85, 0.1, 0.04), smoothstep(0.0, 0.35, h));
  c = mix(c, vec3(1.0, 0.42, 0.07), smoothstep(0.35, 0.65, h));
  c = mix(c, vec3(1.0, 0.76, 0.2), smoothstep(0.65, 0.88, h));
  return mix(c, vec3(1.0, 0.95, 0.7), smoothstep(0.88, 1.0, h));
}
void main() {
  vec3 col = mix(uColor, fire(vHeat), uFire);
  #ifdef FORMULA_OVERLAY
    float dotMask = 1.0 - smoothstep(.26, .50, length(gl_PointCoord - .5));
    gl_FragColor = vec4(col, dotMask * uAlpha * vFade);
    #include <colorspace_fragment>
  #else
    gl_FragColor = vec4(col * uAlpha * vFade, 1.0);
  #endif
}
`;

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

export function makeFormulaMaterial(cfg, { color = 0xffffff, alpha = 96 / 255, size = 1.5, fire = false, overlay = false } = {}) {
  const f = cfg.frame || IDENTITY;
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    defines: overlay ? { FORMULA_OVERLAY: 1 } : {},
    blending: overlay ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: {
      uT: { value: 0 },
      uSize: { value: size },
      uEnv: { value: new THREE.Vector4(cfg.envBase, cfg.envAmp, cfg.envFreq, cfg.envPhase) },
      uE: { value: new THREE.Vector3(cfg.eScale, cfg.eOffset, cfg.dOffset) },
      uFrill: { value: new THREE.Vector3(cfg.frillAmp, cfg.frillFreq, cfg.limbGain) },
      uWave: { value: new THREE.Vector4(cfg.waveBase, cfg.waveAmp, cfg.waveE, cfg.waveD) },
      uC: { value: new THREE.Vector4(cfg.waveT, cfg.phaseT, cfg.phase, cfg.swayAmp) },
      uOut: { value: new THREE.Vector4(cfg.tiltAmp, cfg.dScale, cfg.center, cfg.metersPerPx) },
      uSwayZ: { value: cfg.swayZ },
      uFlap: { value: new THREE.Vector3(cfg.phaseD, cfg.flapAmp, cfg.flapPhase) },
      uFrame: { value: new THREE.Matrix3().set(f[0], f[1], f[2], f[3], f[4], f[5], f[6], f[7], f[8]) },
      uFrameT: { value: new THREE.Vector3(f[9], f[10], f[11]) },
      uFire: { value: fire ? 1 : 0 },
      uColor: { value: new THREE.Color(color) },
      uAlpha: { value: alpha },
    },
  });
}

/** Points object for parameter samples {y, k, phi, frill}. */
export function makeFormulaPoints(samples, cfg, opts) {
  const g = new THREE.BufferGeometry();
  const n = samples.y.length;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('aY', new THREE.BufferAttribute(samples.y, 1));
  g.setAttribute('aK', new THREE.BufferAttribute(samples.k, 1));
  g.setAttribute('aPhi', new THREE.BufferAttribute(samples.phi, 1));
  g.setAttribute('aFrill', new THREE.BufferAttribute(samples.frill, 1));
  g.setAttribute('aHeat', new THREE.BufferAttribute(samples.heat || new Float32Array(n), 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);
  const pts = new THREE.Points(g, makeFormulaMaterial(cfg, opts));
  pts.frustumCulled = false;
  return pts;
}
