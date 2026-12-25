// Small shared math for the weapon builders: vectors, easing, a seeded PRNG and geometry merging.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// A point in modelling space: +X towards the muzzle, +Y up, +Z towards the viewer.
export const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

// Cubic ease between a and b (0 below a, 1 above b).
export const ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };

export const lerp = (a, b, t) => a + (b - a) * t;

// mulberry32. The returned closure owns the seed, so callers get a repeatable stream.
export function rng(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Lookup table sampled at equal steps, eased between neighbours.
export const table = stops => t => {
  const n = stops.length - 1, f = clamp(t) * n, i = Math.min(n - 1, f | 0), k = f - i;
  return lerp(stops[i], stops[i + 1], k * k * (3 - 2 * k));
};

// Merge geometries into one draw call: keep only position/normal/uv, drop groups.
export const merge = list => mergeGeometries(list.map(g => {
  const q = g.index ? g.toNonIndexed() : g;
  for (const key of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(key)) q.deleteAttribute(key);
  q.clearGroups();
  return q;
}));
