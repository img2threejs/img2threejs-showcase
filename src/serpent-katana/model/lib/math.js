// The shared maths kit: everything here is pure, and every module builds on it.
// `math-core.js` holds the vectors, easing, seeded random and curves;
// `math-bend.js` holds the arc that bends the sword.
export { V, clamp, ss, lerp, PI, TAU, rng, curve, mono } from './math-core.js';
export { R, S0, theta, bendP, bendD, unbend, bend } from './math-bend.js';
