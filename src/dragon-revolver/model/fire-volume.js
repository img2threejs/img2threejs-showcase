import * as THREE from 'three';
import { NOISE_GLSL } from './fire-noise.js';

// ---------------------------------------------------------------------------
// The raymarched volume: its bounds, the vertex shader, and the flame field.
// ---------------------------------------------------------------------------

// The volume box in weapon space: it must contain the mouth jet and the body flames.
export const BOX = {
  min: new THREE.Vector3(-1.5, -.75, -.95),
  max: new THREE.Vector3(3.95, 1.95, .95),
};

export const fireVert = /* glsl */`
varying vec3 vP;
void main() {
  vP = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}
`;

export const fireFrag = /* glsl */`
precision highp float;
precision highp sampler3D;
uniform sampler3D uN;
uniform sampler2D uD;
uniform vec2 uRes;
uniform vec3 uCam, uFwd, uLo, uHi, uMouth;
uniform float uTime, uHeat, uOpen, uNear, uFar;
varying vec3 vP;
${NOISE_GLSL}
// Density and temperature of the two emitters at p.
// w0/w1: two warp lookups that bend the position before the octaves.
// n/n2/n3: three octaves of the flame field; rg is the ridge that cuts sheets.
vec2 flames(vec3 p) {
  // Breath from the mouth: J is the jet cone, B the slab above the body.
  float jr = length(p.yz - uMouth.yz - vec2(.12 * max(p.x - uMouth.x, 0.), 0.));
  bool J = p.x > uMouth.x - .12 && p.x < uMouth.x + .4 + 2.1 * uHeat && jr < .35 + .45 * max(p.x - uMouth.x, 0.);
  bool B = p.x < 2. && p.y < .5 + 1.5 * uHeat + .2 && abs(p.z) < .62 && p.y > -.45;
  if (!J && !B) return vec2(0.);
  float t = uTime, H = uHeat;
  vec2 res = vec2(0.);
  vec2 w0 = N(p * 1.7 + vec3(t * .6, -t * 1.3, 3.));
  vec2 w1 = N(p * 4.1 + vec3(t * 1.2, -t * 2.3, 9.));
  // breath: jet along +X that slows down and curls up
  if (J) {
    vec3 q = p - uMouth;
    float s = q.x, L = mix(.32, 1.95, H), u = s / L;
    if (s > -.12 && u < 1.25) {
      float su = max(s, 0.);
      q.y -= (.10 * su * su + .05 * su) * (1.4 - .35 * H);
      q.yz += (w0 * .16 + w1 * .055) * ss(0., .7, su) * (1. + su * .7);
      float R = mix(.075, .34 * mix(.45, 1., H), ss(-.02, .85, su)) * (1. - .55 * ss(.55, 1.15, u));
      float r = length(q.yz);
      vec3 c = vec3(su * 1.5 - t * 5., q.y * 4.6, q.z * 4.6);
      c.yz += w0 * .9;
      vec2 n = N(c);
      vec2 n2 = N(c * vec3(2.1, 2.3, 2.3) + vec3(-t * 2.5, 4., 1.));
      vec2 n3 = N(c * vec3(4.2, 5.2, 5.2) + vec3(-t * 4., 0., 7.));
      float f = n.x * .62 + n2.x * .33 + n3.x * .17;
      float rg = 1. - abs(n.y * .9 + n2.y * .55 + n3.y * .2) * 2.3;
      float e = 1. - r / R;
      float v = e * 1.15 + f * (.55 + 1.25 * ss(.0, .8, u)) - .95 * ss(.35, 1.2, u);
      float d = ss(.0, .42, v) * mix(1., ss(-.35, .95, rg), .55 + .4 * ss(.0, .3, u));
      d *= ss(-.12, .0, s);
      float T = v * .50 + .20 * (1. - u) + rg * .24 - .04;
      res = vec2(d * 1.9, T);
    }
  }
  // Flames that lick up and back from the neck, the head and the cylinder gaps.
  if (B) {
    float h = p.y - .36;
    vec3 q = p;
    float up = max(h, 0.);
    q.x += up * .75 + up * up * .25;
    q.xz += (w0 * .13 + w1 * .05) * ss(-.1, .5, h) * (1. + up);
    float nk = ss(.36, .56, q.x) * ss(1.95, 1.35, q.x);
    float gp = exp(-pow((q.x - .15) / .09, 2.)) + .75 * exp(-pow((q.x + .735) / .06, 2.)) * ss(.1, .5, H);
    gp *= 1. - .9 * uOpen;
    float src = max(nk * .8, gp * 1.05);
    if (src > .02 && h > -.75) {
      float ht = N(vec3(q.x * 2.6, t * .9, q.z * 1.6 + 5.)).x * .5 + .5;
      float Hh = mix(.10, 1.35, pow(H, 1.1)) * (.35 + 1.1 * ht) * src + .02;
      float base = mix(.36, .42, gp);
      float zr = length(vec2(q.z, min(h, 0.) * .85));
      float lat = ss(base + .10, base - .06, zr * (1. + up * .9));
      float shell = ss(.2, .36, length(vec2(p.z * 1.12, (p.y - .31) * .86)));
      vec3 c = vec3(q.x * 4.6, p.y * 1.75 - t * 2.7, q.z * 4.6);
      c.xz += w0 * .8;
      vec2 n = N(c);
      vec2 n2 = N(c * vec3(2.2, 2., 2.2) + vec3(3., -t * 1.6, 0.));
      vec2 n3 = N(c * vec3(4.7, 4., 4.7) + vec3(1., -t * 3., 5.));
      float f = n.x * .6 + n2.x * .34 + n3.x * .17;
      float rg = 1. - abs(n.y * .9 + n2.y * .5 + n3.y * .22) * 2.5;
      float u = up / Hh;
      float v = .50 - u * .62 + f * 1.25 - (1. - lat) * 1.1 - (1. - src) * .5;
      float d = ss(.0, .34, v) * ss(-.45, .75, rg) * shell * lat;
      d *= mix(.8 * gp * ss(.3, .9, H), 1., ss(mix(.0, -.08, H), mix(.24, .16, H), h)) * ss(.03, .3, src) * ss(-.40, -.12, h);
      float T = v * .85 + .22 * (1. - u) + rg * .14;
      d *= ss(.02, .25, H) * 1.5;
      if (d > 0.) { float s = res.x + d; res = vec2(s, (res.x * res.y + d * T) / max(s, 1e-4)); }
    }
  }
  return res;
}

// Colour ramp (linear HDR) by temperature.
vec3 ramp(float T) {
  vec3 c = mix(vec3(.30, .012, .001), vec3(1.25, .14, .008), ss(.05, .34, T));
  c = mix(c, vec3(2.2, .62, .045), ss(.3, .62, T));
  c = mix(c, vec3(3., 1.55, .28), ss(.6, .92, T));
  return mix(c, vec3(3.6, 2.7, 1.25), ss(.95, 1.3, T));
}

void main() {
  // Ray/box intersection, then clip against the weapon's depth.
  vec3 rd = normalize(vP - uCam), iv = 1. / rd;
  vec3 a = (uLo - uCam) * iv, b = (uHi - uCam) * iv;
  vec3 mn = min(a, b), mx = max(a, b);
  float t0 = max(max(mn.x, mn.y), max(mn.z, 0.));
  float t1 = min(mx.x, min(mx.y, mx.z));
  float z = texture(uD, gl_FragCoord.xy / uRes).r;
  float vz = uNear * uFar / (uFar - z * (uFar - uNear));
  float ts = vz / dot(rd, uFwd);
  t1 = min(t1, ts);
  if (t1 <= t0) discard;
  // 84 fixed steps with a per-pixel start offset; stop when clear or opaque.
  float ig = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  const int NS = 84;
  float dt = max((t1 - t0) / float(NS), .012);
  float t = t0 + dt * ig;
  vec3 col = vec3(0.);
  float tr = 1.;
  for (int i = 0; i < NS; i++) {
    if (t > t1 || tr < .03) break;
    vec3 p = uCam + rd * t;
    vec2 f = flames(p);
    float fade = ss(0., .07, ts - t);
    if (f.x > .002) {
      float d = f.x * fade * dt;
      col += tr * ramp(f.y) * d * 8.;
      tr *= exp(-d * 2.6);
    }
    // Thin smoke above and behind.
    float h = p.y - .75;
    if (h > -.1) {
      vec3 q = p;
      q.x += h * .6;
      float m = N(q * vec3(1.6, 1.1, 1.6) - vec3(0., uTime * .55, 0.)).x + .5 * N(q * 3.7 - vec3(0., uTime * .9, 2.)).y;
      float k = ss(.02, .6, m) * ss(-.1, .4, h) * ss(1.2, .5, h) * ss(-1.4, -.5, p.x) * ss(3.2, 1.8, p.x) * ss(.6, .2, abs(p.z)) * (.15 + uHeat) * fade * dt;
      col += tr * k * vec3(.085, .06, .05);
      tr *= exp(-k * .5);
    }
    t += dt;
  }
  float m = max(col.r, max(col.g, col.b));
  col *= 1. / (1. + m * .16);
  gl_FragColor = vec4(col, 1. - tr);
}
`;
