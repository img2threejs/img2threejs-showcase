// Tiling 3D noise: r is soft billows, g is finer wisps.
import * as THREE from 'three';
import { rng } from './lib/math.js';

export function noiseTexture(N = 64) {
  // One smooth lattice of n^3 random values, trilinearly interpolated and tiled.
  const lattice = (n, seed) => {
    const R = rng(seed);
    const a = new Float32Array(n * n * n).map(() => R());
    return (x, y, z) => {
      const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
      const f = t => t * t * (3 - 2 * t);
      const u = f(x - X), v = f(y - Y), w = f(z - Z);
      const at = (i, j, k) => a[
        ((X + i) % n) + n * (((Y + j) % n) + n * ((Z + k) % n))
      ];
      const m = (p, q, t) => p + (q - p) * t;
      return m(
        m(m(at(0, 0, 0), at(1, 0, 0), u), m(at(0, 1, 0), at(1, 1, 0), u), v),
        m(m(at(0, 0, 1), at(1, 0, 1), u), m(at(0, 1, 1), at(1, 1, 1), u), v),
        w,
      );
    };
  };
  // Four octaves, 4 to 32 cells across, each from its own seed.
  const L = [4, 8, 16, 32].map((n, i) => [n, lattice(n, 31 + i)]);
  const d = new Uint8Array(N * N * N * 2);
  for (let k = 0, o = 0; k < N; k++) {
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++, o += 2) {
        const s = L.map(
          ([n, f]) => f(i / N * n, j / N * n, k / N * n),
        );
        d[o] = 255 * (s[0] * .5 + s[1] * .3 + s[2] * .2);
        d[o + 1] = 255 * (s[1] * .3 + s[2] * .4 + s[3] * .3);
      }
    }
  }
  const t = new THREE.Data3DTexture(d, N, N, N);
  t.format = THREE.RGFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

// The full-screen quad and the world-space ray helper every pass shares.
export const QUAD = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0., 1.);
  }`;
export const WORLD = `
  vec3 worldAt(vec2 uv, float d) {
    vec4 p = uInv * vec4(uv * 2. - 1., d * 2. - 1., 1.);
    return p.xyz / p.w;
  }`;
