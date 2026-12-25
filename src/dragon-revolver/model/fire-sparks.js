import * as THREE from 'three';
import { rng } from './weapon-geo.js';

// ---------------------------------------------------------------------------
// Sparks: 420 instanced ribbons. Each instance is one spark; the vertex shader
// stretches its 8-segment plane along the spark's own path.
// ---------------------------------------------------------------------------
export const SPARK_COUNT = 420;
const SPARK_SEED = 5;

export const sparkVert = /* glsl */`
// aS: four random seeds per instance (birth offset, spread, phase, speed).
// aK: three more (which emitter, life scale, swirl strength).
attribute vec4 aS;
attribute vec3 aK;
// smoothstep with a short fade-in and a long fade-out, for the spark alpha
float ss1(float x){return smoothstep(0.,.05,x)*(1.-smoothstep(.6,1.,x));}
uniform float uTime, uHeat;
uniform vec3 uMouth;
varying float vA, vT, vX;

// Position at time t: a ballistic arc with drag, a gravity drift, and a small
// sine swirl that grows with time.
vec3 P(float t) {
  float j = step(.45, aK.x);
  vec3 o, v;
  if (j > .5) {
    // 55% leave the mouth: fast along +X, spread sideways
    o = uMouth + vec3(0., (aS.y - .5) * .12, (aS.z - .5) * .12);
    v = vec3(1.5 + 2.2 * aS.w, (aS.y - .4) * 1.5, (aS.z - .5) * 1.7);
  } else {
    // 45% leave the neck top: slow back and up
    o = vec3(mix(.1, 1.5, aS.y), .55 + .2 * aS.w, (aS.z - .5) * .5);
    v = vec3(-.5 - .7 * aS.w, .9 + 1.1 * aK.y, (aS.z - .5) * .9);
  }
  float d = (1. - exp(-t * 1.5)) / 1.5;   // drag 1.5 per second
  vec3 p = o + v * d + vec3(-.10, .42, 0.) * t * t;
  float w = 2.5 + 4. * aK.z;
  p += vec3(sin(t * w + aS.x * 40.), cos(t * w * 1.2 + aS.y * 30.), sin(t * w * .9 + aS.z * 50.)) * .075 * t * (1. + aK.y);
  return p;
}

void main() {
  // Each spark lives .7..1.8 s and repeats; the on/off draw is re-randomised
  // every cycle, so the stream never looks periodic.
  float life = .7 + 1.1 * aK.y, ph = uTime / life + aS.x * 7.;
  float cyc = floor(ph), t = fract(ph) * life;
  float on = step(fract(aS.w * 13.7 + cyc * .618), .10 + .9 * uHeat);
  float u = position.x + .5;
  float len = .018 + .045 * aS.w * aS.w;      // ribbon covers this much of the path
  float tt = max(t - len * (1. - u), 0.);
  vec4 a = modelViewMatrix * vec4(P(tt), 1.), b = modelViewMatrix * vec4(P(tt + .006), 1.);
  vec2 d = b.xy - a.xy;
  d = normalize(d + 1e-5);
  float w = (.0035 + .0065 * aK.z * aK.z) * on * (1. - .6 * t / life);
  a.xy += vec2(-d.y, d.x) * position.y * 2. * w * (.25 + .75 * u);
  vA = ss1(t / life) * on;
  vT = t / life;
  vX = position.y * 2.;
  gl_Position = projectionMatrix * a;
}
`;

export const sparkFrag = /* glsl */`
varying float vA, vT, vX;
void main() {
  float e = 1. - vX * vX;   // soft edge across the ribbon
  vec3 c = mix(vec3(6., 3.4, 1.1), vec3(3.4, .55, .04), smoothstep(.0, .7, vT));
  gl_FragColor = vec4(c * e * vA, 0.);
}
`;

// Instanced plane: 8 segments along the ribbon, one across. The rng(5) call
// order fixes the per-instance attributes.
export function createSparkGeometry() {
  const R = rng(SPARK_SEED);
  const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1, 8, 1));
  g.instanceCount = SPARK_COUNT;
  g.setAttribute('aS', new THREE.InstancedBufferAttribute(new Float32Array(SPARK_COUNT * 4).map(() => R()), 4));
  g.setAttribute('aK', new THREE.InstancedBufferAttribute(new Float32Array(SPARK_COUNT * 3).map(() => R()), 3));
  return g;
}
