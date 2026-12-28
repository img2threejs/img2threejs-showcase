// The sculpted head, baked at build time so the page opens at once.
import * as THREE from 'three';
import { restoreBytes } from '../../head-filter.js';

// How many numbers each array holds: seven arrays for the skull, then seven for the jaw.
export const SIZES = [
  272382, 272382, 363176, 363176, 544884, 5872, 1468,
  189192, 189192, 252256, 252256, 378384, 3392, 848,
];

export let CLAY = null;

// The binary is filtered and gzip'd (see head-filter.js). Each array starts on a 4-byte boundary.
export async function loadClay(packed) {
if (CLAY) return;
const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
const buf = restoreBytes(await new Response(stream).arrayBuffer(), SIZES);
let o = 0;
const next = (T, n) => { o = Math.ceil(o / 4) * 4; const a = new T(buf, o, n); o += a.byteLength; return a; };

const piece = L => {
  const pos = Float32Array.from(next(Int16Array, L[0]), v => v / 2700);
  const nor = next(Int16Array, L[1]), dat = next(Uint8Array, L[2]), more = next(Uint8Array, L[3]), idx = next(Uint32Array, L[4]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3, true));
  g.setAttribute('aData', new THREE.BufferAttribute(dat, 4, true));
  g.setAttribute('aMore', new THREE.BufferAttribute(more, 4, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  const M = next(Float32Array, L[5]), A = next(Float32Array, L[6]);
  return [g, { M, A }];
};
const [up, upScales] = piece(SIZES.slice(0, 7));
const [low, lowScales] = piece(SIZES.slice(7));
CLAY = {
  up, low, upScales, lowScales,
};
}
