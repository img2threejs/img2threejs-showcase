// Bake a gold mask and a height image into colour, roughness and normal maps.
import { clamp } from './weapon-geo-math.js';
import { TILE, cv, grain, tex } from './weapon-tex-canvas.js';

// draw(G, H) paints the design: G = gold mask (white), H = height (grey 128 = surface).
// Returns map, roughnessMap, normalMap.
export function bake(W, Ht, draw, { base = [74, 78, 88], inlay = [255, 196, 92], rough = .34, inlayRough = .2, brush = .5, scratch = 1, bump = 5, grainAmp = .16, cloudAmp = .5 } = {}) {
  const T = grain(), G = cv(W, Ht, '#000'), H = cv(W, Ht, '#808080');
  G.lineCap = H.lineCap = G.lineJoin = H.lineJoin = 'round';
  draw?.(G, H);
  const g = G.getImageData(0, 0, W, Ht).data, h = H.getImageData(0, 0, W, Ht).data;
  const C = new Uint8Array(W * Ht * 4), Rg = new Uint8Array(W * Ht * 4), N = new Uint8Array(W * Ht * 4), Z = new Float32Array(W * Ht);
  // Canvas rows run top-down, raw textures bottom-up: read Ht-1-y once, here.
  for (let y = 0; y < Ht; y++) for (let x = 0; x < W; x++) {
    const s = ((Ht - 1 - y) * W + x) * 4, i = y * W + x, q = (y % TILE) * TILE + x % TILE;
    const m = g[s] / 255, hh = h[s] / 255, cl = T.cloud[q], br = T.brush[q], sc = T.scr[q] * scratch;
    const dark = clamp(1 - (0.5 - hh) * 2.1, .1, 1);
    const v = (1 - cloudAmp / 2 + cl * cloudAmp + (br - .5) * brush * .35) * dark;
    Z[i] = hh * bump + (br - .5) * grainAmp * brush * 2 + (cl - .5) * grainAmp - sc * .28;
    for (let k = 0; k < 3; k++) C[i * 4 + k] = clamp((base[k] * v + sc * 60) * (1 - m) + inlay[k] * (.8 + cl * .28) * dark * m + sc * m * 10, 0, 255);
    C[i * 4 + 3] = 255;
    const r = (rough + (cl - .5) * .42 + (br - .5) * .16 * brush + sc * .12) * (1 - m) + (inlayRough + (cl - .5) * .25) * m + (1 - dark) * .45;
    Rg[i * 4 + 1] = clamp(r, .05, 1) * 255; Rg[i * 4 + 2] = 255; Rg[i * 4 + 3] = 255;
  }
  // Normal map from the height field, with wrapped neighbours so the tile stays seamless.
  for (let y = 0; y < Ht; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const dx = Z[y * W + (x + 1) % W] - Z[y * W + (x + W - 1) % W];
    const dy = Z[((y + 1) % Ht) * W + x] - Z[((y + Ht - 1) % Ht) * W + x];
    const l = 1 / Math.hypot(dx, dy, 1);
    N[i * 4] = (-dx * l * .5 + .5) * 255; N[i * 4 + 1] = (-dy * l * .5 + .5) * 255;
    N[i * 4 + 2] = (l * .5 + .5) * 255; N[i * 4 + 3] = 255;
  }
  return { map: tex(C, W, Ht, true), roughnessMap: tex(Rg, W, Ht), normalMap: tex(N, W, Ht) };
}
