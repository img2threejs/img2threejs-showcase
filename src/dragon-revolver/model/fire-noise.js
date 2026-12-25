import * as THREE from 'three';
import { rng } from './weapon-geo.js';

// ---------------------------------------------------------------------------
// Tileable gradient noise, baked once into a 3D texture.
// Two independent channels, 8 gradient cells per tile. The flame shader samples
// it with repeat wrapping, so every tongue of fire is seamless.
// ---------------------------------------------------------------------------
export const NOISE_SIZE = 80;   // texels per side
export const NOISE_CELLS = 8;   // gradient cells per tile
const CHANNELS = 2;

// One random unit vector per cell, rejection-sampled into a shell of the unit ball.
function gradientField(random) {
  return Array.from({ length: NOISE_CELLS ** 3 }, () => {
    let x, y, z, l;
    do { x = random() * 2 - 1; y = random() * 2 - 1; z = random() * 2 - 1; l = Math.hypot(x, y, z); }
    while (l > 1 || l < .1);
    return [x / l, y / l, z / l];
  });
}

const quintic = t => t * t * t * (t * (t * 6 - 15) + 10);
const wrap = v => ((v % NOISE_CELLS) + NOISE_CELLS) % NOISE_CELLS;

// The half-float RG volume. The loop order and the rng(99) call order are part
// of the look: they fix the exact noise bytes.
export function noiseVolume() {
  const R = rng(99), fields = [0, 1].map(() => gradientField(R));
  const D = new Uint16Array(NOISE_SIZE ** 3 * CHANNELS), H = THREE.DataUtils.toHalfFloat;
  for (let c = 0; c < CHANNELS; c++) for (let z = 0; z < NOISE_SIZE; z++) for (let y = 0; y < NOISE_SIZE; y++) for (let x = 0; x < NOISE_SIZE; x++) {
    const p = [x, y, z].map(v => v * NOISE_CELLS / NOISE_SIZE), i = p.map(Math.floor), f = p.map((v, k) => v - i[k]), w = f.map(quintic);
    let s = 0;
    for (let q = 0; q < 8; q++) {
      const o = [q & 1, (q >> 1) & 1, q >> 2], g = fields[c][wrap(i[0] + o[0]) + NOISE_CELLS * (wrap(i[1] + o[1]) + NOISE_CELLS * wrap(i[2] + o[2]))];
      s += (g[0] * (f[0] - o[0]) + g[1] * (f[1] - o[1]) + g[2] * (f[2] - o[2])) * (o[0] ? w[0] : 1 - w[0]) * (o[1] ? w[1] : 1 - w[1]) * (o[2] ? w[2] : 1 - w[2]);
    }
    D[(x + NOISE_SIZE * (y + NOISE_SIZE * z)) * CHANNELS + c] = H(s * 1.5);
  }
  const t = new THREE.Data3DTexture(D, NOISE_SIZE, NOISE_SIZE, NOISE_SIZE);
  t.format = THREE.RGFormat; t.type = THREE.HalfFloatType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

// GLSL: the noise lookup (p is in cells, so the texture repeats every 8 cells)
// and the smoothstep shorthand the flame field uses everywhere.
export const NOISE_GLSL = /* glsl */`
vec2 N(vec3 p){return texture(uN,p*.125).rg;}
float ss(float a,float b,float x){return smoothstep(a,b,x);}
`;
