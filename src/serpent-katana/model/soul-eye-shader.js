// The soul's eye shaders: the ball with its iris and wet cornea, the two lids, and the halo.
import { NOISE } from './mats.js';

export const EYE_VERT = `
uniform vec3 uCamL;
varying vec3 vL, vNl, vVl, vNv, vVv;
void main() {
  vL = position;
  vNl = normal;
  vVl = uCamL - position;
  vec4 m = modelViewMatrix * vec4(position, 1.);
  vNv = normalMatrix * normal;
  vVv = -m.xyz;
  gl_Position = projectionMatrix * m;
}
`;

export const EYE_FRAG = `
uniform float uTime, uPupil, uStr, uGlow;
uniform vec3 uDeep, uMid, uRim, uHot;
varying vec3 vL, vNl, vVl, vNv, vVv;
${NOISE}
// The iris: radial fibres with a wandering seam, seen at two frequencies.
float iris(vec2 q, float seed, float f) {
  float r = length(q), an = atan(q.y, q.x);
  float w = fb(vec3(r * 5., an * 3., seed)) * .55;
  float a = vn(vec3((an + w * .35) * f, r * 3.5, seed));
  float b = vn(vec3((an - w * .2) * f * 2.6, r * 11., seed + 3.));
  return pow(a, 2.) * 1.3 + b * .5;
}
void main() {
  vec3 n = normalize(vNl), v = normalize(vVl);
  vec3 rd = refract(-v, n, .76);
  float R = .2320;
  vec2 q = (vL + rd * max(0., (vL.z - R * .6) / max(-rd.z, .25))).xy / R;
  vec2 q2 = (vL + rd * max(0., (vL.z - R * .3) / max(-rd.z, .25))).xy / R;
  vec2 q3 = (vL + rd * max(0., (vL.z - R * .8) / max(-rd.z, .25))).xy / R;
  float r = length(q);
  // Deep layer: the light burning behind the iris.
  float r2 = length(q2);
  vec3 col = mix(uRim * .9, uDeep * 1.2, smoothstep(.08, .6, r2)) * (.15 + 1.1 * iris(q2, 5., 7.)) * .5;
  // Middle layer: long fibres, a ragged collarette and dark crypts between.
  float fib = iris(q, 1., 11.), crypt = smoothstep(.56, .75, fb(vec3(q * 9., 2.)));
  float coll = exp(-pow((r - .37 - .05 * sin(atan(q.y, q.x) * 13.)
    - .05 * (vn(vec3(atan(q.y, q.x) * 7., 1., 1.)) - .5)) / .055, 2.));
  vec3 ir = mix(uRim * .66, uMid * .42, smoothstep(.18, .64, r)) * pow(fib, 1.5)
    * (1. - .88 * crypt * smoothstep(.3, .5, r));
  ir += mix(uRim, uHot, .45) * coll * (.25 + .75 * fib) * .75
    + uHot * pow(max(0., iris(q, 9., 23.) - .8), 2.) * smoothstep(.7, .3, r) * 1.5;
  col = col * .6 + ir;
  // Front layer: a few bright threads standing above the rest, moving against it as the view moves.
  col += mix(uRim, uHot, .5) * pow(max(0., iris(q3, 13., 17.) - .85), 2.)
    * smoothstep(.78, .5, length(q3)) * smoothstep(.2, .34, length(q3)) * 2.4;
  // The limbal ring and the dark around the iris.
  float limb = smoothstep(.62, .78, r);
  col *= 1. - limb * .94;
  col += uDeep * limb * .25 + uRim * exp(-pow((r - .6) / .03, 2.)) * .25;
  // The slit pupil: wide at first, then drawn out to a blade.
  float slitHalf = mix(.27, .052, uPupil) * pow(max(0., 1. - pow(abs(q.y) / .63, 2.)), .72);
  float aa = fwidth(q.x) + .006;
  float slit = (1. - smoothstep(slitHalf - aa, slitHalf + aa, abs(q.x))) * step(abs(q.y), .63);
  float edge = exp(-pow((abs(q.x) - slitHalf - .025) / .028, 2.)) * smoothstep(.64, .5, abs(q.y));
  col = mix(col, uDeep * .035, slit);
  col += mix(uRim, uHot, .7) * edge * 1.15;
  // A dark upper half under the lid and brow gives the eye its weight in light.
  col *= uStr * (.46 + .18 * smoothstep(-.7, .45, -q.y));
  col *= 1. - .9 * slit * (1. - edge);
  // Wet cornea: a soft window and a sharp point of light, fixed to the studio, not to the eye.
  vec3 nv = normalize(vNv), vv = normalize(vVv), rf = reflect(-vv, nv);
  float spark = pow(max(dot(rf, normalize(vec3(-.42, .52, .74))), 0.), 700.) * 5.
    + pow(max(dot(rf, normalize(vec3(.5, -.18, .84))), 0.), 1500.) * 2.2;
  vec2 w = (rf.xy / max(rf.z, .2) - vec2(-.34, .44)) / vec2(.3, .075);
  float win = (1. - smoothstep(.55, 1., max(abs(w.x), abs(w.y)))) * .55;
  float fres = pow(1. - max(dot(nv, vv), 0.), 3.);
  col += vec3(.82, .9, 1.) * (spark + win * .6) * (.35 + .65 * uStr) + uRim * fres * .1 * uStr;
  gl_FragColor = vec4(col * uGlow, 1.);
}
`;

export const LID_FRAG = `
uniform float uTime, uStr, uOpen, uHead, uGlow;
uniform vec3 uDeep, uMid, uRim, uHot;
varying vec4 vD;
varying vec3 vN, vV, vP;
${NOISE}
void main() {
  if (h31(floor(vP * 180.)) > uHead * 1.02) discard;
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 v = normalize(vV);
  float key = clamp(dot(N, normalize(vec3(-.25, .85, .45))) * .62 + .36, 0., 1.);
  float e = vD.x, az = vD.y;   // e: 0 at the lid's edge .. 1 at its root
  // Two staggered rows of small shields, the nearer row lying over the farther.
  vec2 q = vec2(az * 46. + e * 2.5, e * 11. + .3 * vn(vec3(az * 30., e * 4., 1.)));
  float row = floor(q.y);
  q.x += mod(row, 2.) * .5 + h31(vec3(row, 1., 1.)) * .3;
  vec2 f = vec2(fract(q.x) - .5, fract(q.y));
  float aa = clamp(1. - max(fwidth(q.x), fwidth(q.y)) * 1.4, 0., 1.);
  float d = length(vec2(f.x * 1.6, f.y - .2));
  float sc = smoothstep(.55, .8, d) * aa, dome = (1. - smoothstep(0., .75, d)) * aa;
  vec3 col = uDeep * (.08 + .3 * key * key) * (.7 + .5 * h31(floor(vec3(q, 1.))))
    + uMid * .05 * dome * key + uRim * sc * .06 * key;
  col *= 1. - .45 * smoothstep(.55, 1., e);   // the root sinks into shadow under the brow
  col += uRim * exp(-pow((e - .17) / .022, 2.)) * .1 * key;
  // The lid's wet edge catches the light of the eye; nearly closed, that line is all that is left.
  float line = exp(-pow(e / .022, 2.));
  col += mix(uHot, uRim, .45) * line * uStr * (1.6 - 1.3 * uOpen)
    + uMid * exp(-pow(e / .11, 2.)) * uStr * .22 * (1. - uOpen * .6);
  gl_FragColor = vec4(col * uGlow, 1.);
}
`;

export const HALO_FRAG = `
uniform float uStr, uTime, uNear, uOpen;
uniform vec3 uRim, uHot;
varying vec2 vQ;
void main() {
  float r = length(vQ);
  // A faint ring of light outside the lids, two thin rays, nothing over the iris itself at all.
  float ring = smoothstep(.16, .34, r);
  float k = (exp(-r * r * 16.) * .22 * ring + exp(-r * 4.6) * .05 * ring);
  float ray = exp(-abs(vQ.y) * 95.) * exp(-abs(vQ.x) * 3.6) * .2 * smoothstep(.2, .45, abs(vQ.x));
  k = (k + ray) * uStr * (1. - smoothstep(.8, 1., r)) * (.55 + .45 * uOpen);
  gl_FragColor = vec4(mix(uRim, uHot, exp(-r * 5.)) * k, 0.);
}
`;
