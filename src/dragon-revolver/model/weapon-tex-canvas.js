// Canvas helpers and the one seamless steel tile every metal shares.
import * as THREE from 'three';
import { rng } from './weapon-geo-math.js';

// A 2D context filled with one solid colour; willReadFrequently keeps getImageData quick.
const cv = (w, h, fill) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = fill;
  x.fillRect(0, 0, w, h);
  return x;
};

// The steel tile is 1024 px square and built once, then shared by every metal.
const TILE = 1024, SCRATCHES = 420;
let tile = null;

// Tileable value-noise layers: soft cloud, brushed streaks, and thin scratches.
function grain() {
  if (tile) return tile;
  const R = rng(7);
  // One octave: a px x py lattice of random values, bilinear with smoothstep, wrapped.
  const layer = (px, py) => {
    const A = new Float32Array(px * py).map(() => R());
    const o = new Float32Array(TILE * TILE), sm = t => t * t * (3 - 2 * t);
    for (let y = 0; y < TILE; y++) {
      const fy = y * py / TILE, j = fy | 0, ty = sm(fy - j);
      for (let x = 0; x < TILE; x++) {
        const fx = x * px / TILE, i = fx | 0, tx = sm(fx - i);
        const a = A[j * px + i], b = A[j * px + (i + 1) % px];
        const c = A[((j + 1) % py) * px + i], d = A[((j + 1) % py) * px + (i + 1) % px];
        o[y * TILE + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
      }
    }
    return o;
  };
  const a = layer(6, 6), b = layer(17, 17), c = layer(53, 53), d = layer(180, 180), e = layer(24, 1024), f = layer(90, 512);
  const cloud = new Float32Array(TILE * TILE), brush = new Float32Array(TILE * TILE);
  for (let i = 0; i < TILE * TILE; i++) {
    cloud[i] = a[i] * .4 + b[i] * .28 + c[i] * .2 + d[i] * .12;
    brush[i] = e[i] * .6 + f[i] * .4;
  }
  // Thin curved scratches, drawn wrapped across all nine tiles so the result stays seamless.
  const x = cv(TILE, TILE, '#000');
  for (let i = 0; i < SCRATCHES; i++) {
    const px = R() * TILE, py = R() * TILE, an = (R() - .5) * (R() < .7 ? .7 : 6), l = 15 + R() * R() * 260;
    x.strokeStyle = `rgba(255,255,255,${.12 + R() * R() * .8})`;
    x.lineWidth = .5 + R() * 1.0;
    for (const ox of [-TILE, 0, TILE]) for (const oy of [-TILE, 0, TILE]) {
      x.beginPath();
      x.moveTo(px + ox, py + oy);
      x.quadraticCurveTo(px + ox + Math.cos(an) * l * .5 + R() * 4, py + oy + Math.sin(an) * l * .5, px + ox + Math.cos(an) * l, py + oy + Math.sin(an) * l);
      x.stroke();
    }
  }
  const sd = x.getImageData(0, 0, TILE, TILE).data, scr = new Float32Array(TILE * TILE);
  for (let i = 0; i < TILE * TILE; i++) scr[i] = sd[i * 4] / 255;
  return tile = { cloud, brush, scr };
}

// Raw pixel texture: repeat wrapping, trilinear mipmaps, anisotropic filtering.
const tex = (d, w, h, srgb) => {
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 16;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
};

export { cv, tex, TILE, grain };
