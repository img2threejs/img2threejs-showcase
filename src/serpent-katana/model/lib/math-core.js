// Small maths shared by every module: vectors, easing, seeded random and the two curve helpers.
import * as THREE from 'three';

// A vector, for the many places that build one on the fly.
export const V = (x = 0, y = 0, z = 0) =>
  new THREE.Vector3(x, y, z);

// Clamp to [a, b], defaulting to the unit interval.
export const clamp = (x, a = 0, b = 1) =>
  Math.min(b, Math.max(a, x));

// Smoothstep: 0 below a, 1 above b, with a cubic ease between.
export const ss = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// Straight interpolation.
export const lerp = (a, b, t) =>
  a + (b - a) * t;

export const PI = Math.PI;
export const TAU = Math.PI * 2;

// Mulberry32: a small, fast seeded generator. The same seed always gives the same stream.
export function rng(seed) {
  return () => {
    const next = seed + 0x6D2B79F5;
    seed = next | 0;
    let h = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    h = (h + Math.imul(h ^ (h >>> 7), 61 | h)) ^ h;
    return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
  };
}

// Piecewise cubic Hermite through [x, y] stops, with the tangents of the neighbouring stops.
export const curve = stops => x => {
  const count = stops.length;
  if (x <= stops[0][0]) {
    return stops[0][1];
  }
  if (x >= stops[count - 1][0]) return stops[count - 1][1];
  let k = 1;
  while (x > stops[k][0]) k++;
  const a = stops[Math.max(0, k - 2)];
  const b = stops[k - 1];
  const c = stops[k];
  const d = stops[Math.min(count - 1, k + 1)];
  const span = c[0] - b[0];
  const u = (x - b[0]) / span;
  const s0 = (c[1] - a[1]) / (c[0] - a[0]) * span;
  const s1 = (d[1] - b[1]) / (d[0] - b[0]) * span;
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * b[1] + (u3 - 2 * u2 + u) * s0
    + (-2 * u3 + 3 * u2) * c[1] + (u3 - u2) * s1;
};

// Monotone cubic (Fritsch-Carlson): smooth, never overshoots, and flat where two stops are equal.
export function mono(stops) {
  const count = stops.length;
  const slope = [], tangent = [];
  for (let k = 0; k < count - 1; k++) {
    slope.push((stops[k + 1][1] - stops[k][1]) / (stops[k + 1][0] - stops[k][0]));
  }
  for (let k = 0; k < count; k++) {
    tangent.push(k === 0 ? slope[0] : k === count - 1 ? slope[count - 2]
      : slope[k - 1] * slope[k] <= 0 ? 0 : (slope[k - 1] + slope[k]) / 2);
  }
  for (let k = 0; k < count - 1; k++) {
    if (!slope[k]) { tangent[k] = tangent[k + 1] = 0; continue; }
    const p = tangent[k] / slope[k];
    const q = tangent[k + 1] / slope[k];
    const len = Math.hypot(p, q);
    if (len > 3) {
      tangent[k] = 3 * p / len * slope[k];
      tangent[k + 1] = 3 * q / len * slope[k];
    }
  }
  return x => {
    if (x <= stops[0][0]) {
      return stops[0][1];
    }
    if (x >= stops[count - 1][0]) return stops[count - 1][1];
    let k = 0;
    while (x > stops[k + 1][0]) k++;
    const span = stops[k + 1][0] - stops[k][0];
    const u = (x - stops[k][0]) / span;
    const u2 = u * u;
    const u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * stops[k][1] + (u3 - 2 * u2 + u) * span * tangent[k]
      + (-2 * u3 + 3 * u2) * stops[k + 1][1] + (u3 - u2) * span * tangent[k + 1];
  };
}
