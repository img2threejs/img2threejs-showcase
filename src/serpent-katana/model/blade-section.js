// The blade's cross-section: how wide, thick and keen it is at each distance s from the guard.
// Sword space is [s, n, z]: s along the blade from the guard, n towards the spine, z towards the viewer.
import { clamp, lerp, PI } from './lib/math.js';

export const L = 70;        // blade length
export const LK = 65.4;     // the yokote: where the point begins
export const W0 = 2.83;     // width to the mune shoulders at the guard; the roof adds .17
export const W1 = 1.93;     // ... and at the yokote, so 3.0 and 2.1 overall
export const T0 = .36;      // half thickness at the ridge, at the guard
export const T1 = .26;      // ... and at the yokote
export const RIDGE = .66;   // ridge position, fraction of the width from the edge
export const GROOVE = { start: 16.2, end: 61.0, centre: .5, halfWidth: .3, depth: .21 };
export const SOUL_WINDOW = { start: 2.4, end: 17.4 };

// The section at s. The point runs from the yokote to the tip: the edge sweeps back, the ridge runs
// out into it, the metal thins to nothing and the roof over the spine dies away.
export function section(s) {
  const u = clamp((s - LK) / (L - LK));                       // 0 at the yokote, 1 at the tip
  const w = lerp(W0, W1, clamp(s / LK));                      // the width tapers gently to the yokote
  const spine = w / 2;                                        // the spine shoulder
  const edge = -w / 2 + w * (.3 * u + .7 * Math.pow(u, 2.1)); // a long, keen point
  const ridge = Math.max(edge + .001, lerp(-w / 2 + RIDGE * w, spine, u * u));
  const thick = lerp(T0, T1, clamp(s / LK)) * (1 - .97 * Math.pow(u, 2.2));
  const roof = .17 * (1 - u * u * u);
  return { u, w, nM: spine, nE: edge, nR: Math.min(ridge, spine), t: thick, tm: thick * .78, peak: roof };
}

// The groove's width and depth at s: it opens with a rounded start and closes with a longer tail.
export function grooveAt(s) {
  const a = clamp((s - GROOVE.start) / 1.2), b = clamp((GROOVE.end - s) / 2.4);
  const open = Math.sqrt(Math.max(0, 1 - (1 - a) ** 2)) * Math.sqrt(Math.max(0, 1 - (1 - b) ** 2));
  return { w: GROOVE.halfWidth * (.04 + .96 * open), d: GROOVE.depth * open };
}

// The soft shoulder of the cross-section: a blend of straight and a sine, so the ridge rounds over.
export const shoulder = (k, c) => (1 - c) * k + c * Math.sin(k * PI / 2);
