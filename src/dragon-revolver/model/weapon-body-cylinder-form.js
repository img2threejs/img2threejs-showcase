// The drum's silhouette: a round barrel with six flutes, six square notches and
// rounded rims. Everything is a function of the angle around the axis and the
// distance from the rear face.
import { CR, X0, X1 } from './weapon-body.js';
import { ss } from './weapon-geo.js';
import { PI } from './weapon-body-cylinder-helpers.js';

// Flutes sit exactly between the chambers: six 60 degree wedges. Each groove is a
// circular section of radius FLUTE_WIDTH, open at the front and closing in a round
// end FLUTE_END back from the front.
export const FLUTE_END = .30;
export const FLUTE_WIDTH = .085;
export const FLUTE_DEPTH = .085;
export const NOTCH_DEPTH = .018;
export const END_ROUND = .018;
export const CHAMBER_RADIUS = .088;
export const CHAMBER_RING = .25;

// How far the surface is pushed in by the flute at (theta, x).
export function fluteDepth(theta, x) {
  const wedge = PI / 3;
  let a = theta / wedge;
  a = (a - Math.floor(a) - .5) * wedge;   // -wedge/2 .. wedge/2, centred between chambers
  const y = a * CR;                        // arc length across the groove
  const d = Math.hypot(y, Math.min(0, x - FLUTE_END)); // behind the end it is a round cap
  return d < FLUTE_WIDTH ? FLUTE_DEPTH * Math.sqrt(1 - (d / FLUTE_WIDTH) ** 2) : 0;
}

// The square notches that line up with the chambers, 0.12 back from the front.
export function notchDepth(theta, x) {
  const wedge = PI / 3;
  let a = theta / wedge + .5;              // chambers sit at the wedge centres
  a = (a - Math.floor(a) - .5) * wedge * CR;
  return NOTCH_DEPTH * ss(.034, .028, Math.abs(a)) * ss(.03, .024, Math.abs(x - .12));
}

// The drum's outer radius. The last term rounds both rims off over 0.02.
export function drumRadius(theta, x) {
  const L = X1 - X0;
  return CR - fluteDepth(theta, x) - notchDepth(theta, x)
    - END_ROUND * (1 - Math.sqrt(1 - ss(.02, 0, Math.min(x, L - x)) ** 2 * .98));
}
