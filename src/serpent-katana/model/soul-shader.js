// The soul's shaders: the body and head seen through the steel, and the shared premultiplied blend.
import * as THREE from 'three';
import { NOISE } from './mats.js';

export const SOUL_VERT = `
attribute vec4 aData;
varying vec4 vD;
varying vec3 vN, vV, vP;
void main() {
  vD = aData;
  vec4 w = modelMatrix * vec4(position, 1.);
  vec4 m = viewMatrix * w;
  vV = -m.xyz;
  vN = normalMatrix * normal;
  vP = position;
  gl_Position = projectionMatrix * m;
}
`;

export const SOUL_FRAG = `
uniform float uTime, uPresence, uHead, uDepthZ, uGlow;
uniform vec3 uDeep, uMid, uRim, uHot;
uniform mat4 uToSword;
uniform float uEyeX, uEyeY, uEyeZ;
varying vec4 vD;
varying vec3 vN, vV, vP;
${NOISE}
float gKeel = 0.;

// One scale of the body: a keeled shield, its free edge lit, its root in shadow.
vec3 scales(vec2 q) {
  float aa = clamp(1. - max(fwidth(q.x), fwidth(q.y)) * 1.3, 0., 1.);
  float best = 1e9, rim = 0., pos = .5, rnd = .5;
  vec2 c = floor(q);
  for (int j = -1; j <= 1; j++) for (int i = -2; i <= 1; i++) {
    vec2 id = c + vec2(i, j);
    vec2 ct = id + vec2(.5 + .5 * mod(id.y, 2.), .5);
    vec2 f = (q - ct) / vec2(1.05, .74);
    float r = length(vec2(f.x, f.y * (1. + .28 * max(f.x, 0.))));
    if (r < 1. && ct.x < best) {
      best = ct.x;
      gKeel = exp(-pow(f.y / .10, 2.)) * smoothstep(-.5, .3, f.x) * smoothstep(1., .7, r) * aa;
      rim = smoothstep(.7, .97, r) * smoothstep(-.2, .5, f.x);
      pos = clamp(f.x * .5 + .5, 0., 1.);
      rnd = h31(vec3(id, 3.));
    }
  }
  return vec3(rim * aa, mix(.55, pos, aa), mix(.5, rnd, aa));
}

void main() {
  float kind = vD.z;
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 Vv = normalize(vV);
  float ndv = clamp(dot(N, Vv), 0., 1.), rim = pow(1. - ndv, 2.2);
  float key = clamp(dot(N, normalize(vec3(-.25, .85, .45))) * .62 + .36, 0., 1.);
  vec3 sw = (uToSword * vec4(vP, 1.)).xyz;   // position in the sword's space, for depth below the surface
  float depth = max(0., .3 - sw.z);
  // Light wanders through the body from within.
  float flow = smoothstep(.45, .8, fb(vec3(sw.x * 1.7 - uTime * .55, sw.y * 2.4, sw.z * 2. + uTime * .2)));
  vec3 col = uDeep * (.08 + .42 * key * key) + uMid * (.01 + flow * .2 * ndv) + uRim * pow(rim, 1.6) * .3;
  float show = 1.;
  if (kind > 19.) {
    float u = vD.x, ang = vD.y;   // u: cm from the neck
    vec3 sc = scales(vec2(u / .155, ang / 6.2832 * 22.));
    float belly = smoothstep(2.25, 2.5, abs(ang));
    col *= 1. - (1. - belly) * .6 * (1. - smoothstep(.15, .6, sc.y));
    col += (1. - belly) * (uMid * sc.y * sc.y * sc.y * .34 * (.15 + .85 * key * key) * (.6 + .8 * sc.z)
      + uRim * sc.x * (.05 + .4 * flow) * key * key
      + uHot * gKeel * key * key * .16
      + uHot * pow(sc.y, 9.) * key * key * .22 * sc.z);
    col += belly * uMid * (.14 + .08 * smoothstep(0., .5, fract(u / .34))) * key;
    col *= .3 + .7 * smoothstep(.0, .75, key);   // a round body: dark below, lit above
    float pulse = pow(max(0., .5 + .5 * sin(u * 2.1 - uTime * 2.4)), 14.);
    col += uHot * exp(-pow(ang / .09, 2.)) * (.1 + 1.0 * pulse);
    float mark = abs(fract(u / 1.35) - .5) * 2.;
    col *= 1. - .45 * (1. - smoothstep(-.05, .08, abs(ang) - (.2 + .9 * mark))) * (1. - belly);
    show = smoothstep(0., 1.6, uPresence * 17. - u);
  } else {
    if (kind < 1.5) {
      col += uMid * key * key * .07;
      col *= .55 + .45 * key;
      col += uHot * exp(-pow((abs(vD.y) - .47) / .022, 2.)) * smoothstep(3., 5., vD.x) * (.2 + .3 * key);
      // Scales down the jaw and cheek, each with a lit trailing edge.
      vec3 sc = scales(vec2(vD.x / .55, vD.w / .46));
      float on = (1. - smoothstep(7.8, 8.6, vD.x)) * smoothstep(.35, .55, abs(vD.y) + step(.5, vD.z));
      float gr = fb(vec3(vD.x * 9., vD.w * 9., 2.));
      // Overlapping keeled scales: dark at the root, a worn ridge, light only along the free edge of each.
      col *= 1. - on * .62 * (1. - smoothstep(.12, .62, sc.y));
      col += on * key * (uMid * sc.y * sc.y * .20 * (.45 + .9 * sc.z) * (.6 + .8 * gr)
        + uRim * sc.x * .13 * (.3 + .7 * flow)
        + uHot * gKeel * .075 * (.4 + gr));
    } else if (kind < 3.5) {
      col *= .7;
      col += uRim * smoothstep(.55, 1., vD.y) * .45 + uHot * smoothstep(.9, 1., vD.y) * .3;
    } else if (kind < 6.5) {
      col = uDeep * (.2 + .5 * key * key) + uMid * (.03 * key + .22 * smoothstep(.1, .9, vD.x) * ndv)
        + uRim * (rim * .36) + uHot * smoothstep(.7, 1., vD.x) * .22
        + uRim * exp(-pow((fract(vD.y * 4.) - .5) * 5., 2.)) * .12 * key * (1. - vD.x);
    } else if (kind < 7.5) {
      float e = vD.w;
      col += uMid * key * key * (.2 - .14 * e) + uRim * smoothstep(.75, 1., e) * (.08 + .35 * flow) * key * key
        + uHot * (1. - smoothstep(0., .14, e)) * key * key * .14;
    } else if (kind < 8.5) {
      col *= .6;
      col += uRim * pow(key, 5.) * .2;
    }
    float speck = h31(floor(sw * 38.));
    show = step(speck, uHead * 1.02);
    // Keep the face around the eye dark, so the eye is the brightest thing in the steel.
    col *= .3 + .7 * smoothstep(.24, .62, length(sw - vec3(uEyeX, uEyeY, uEyeZ)));
  }
  if (show < h31(floor(sw * 46.)) * .98 + .01) discard;
  // Deep steel swallows light: farther parts fade toward a clear dark blue-grey.
  float a = exp(-depth * 1.05);
  col = mix(uDeep * .22, col, a) * uGlow;
  gl_FragColor = vec4(col, 1.);
}
`;

export const PREMULT = {
  transparent: true, blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
};
