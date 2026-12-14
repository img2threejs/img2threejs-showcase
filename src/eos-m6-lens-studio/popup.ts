import * as T from 'three';
import type { Workshop } from './archive';
import type { Ink } from './ink';
import type { Joint } from './parts';
import { Station, shell, stock } from './fabrication';
import { rim } from './turning';
import { flashContour, flashPivot, lowerLink, upperLink, pocket, flashZ } from './flash-profile';

const quarter = Math.PI / 2;
const head = 'Flash housing',
  frame = 'Flash well',
  arm = 'Flash yoke';

// Extrude in the original (X, Z) projection. Profile radii are specified at
// the outside of the bevel, not at the tessellator's smaller shoulder.
function casting(inset: number, top: number, depth: number, bevel: number, hollow?: number) {
  const shape = new T.Shape(flashContour(-inset - bevel));
  if (hollow !== undefined) shape.holes.push(new T.Path(flashContour(-hollow + bevel).reverse()));
  return shell(shape, depth - 2 * bevel, bevel)
    .rotateX(quarter)
    .translate(0, top - bevel, 0);
}

export function popUpFlash(shop: Workshop, ink: Ink) {
  const station = (joint: Joint) => new Station(shop, ink, 'camera', joint);
  const well = station('flashBase'),
    lamp = station('flashHead');
  const leg = station('flashLeg'),
    yoke = station('flashArm');
  const [x, y, z] = flashPivot;
  const hinge = z + lowerLink,
    wrist = hinge - upperLink;
  const axle = (inner: number, outer: number, xc: number, zc: number, len: number) =>
    rim(inner, outer, -len / 2, len / 2, 0.042, 36)
      .rotateY(quarter)
      .translate(xc, y, zc);

  // Countersunk well and a continuous, fine reveal around the closed cap.
  well.add(frame, 1, casting(-0.018, 26.995, 0.39, 0.049));
  well.add(frame, 11, casting(-0.014, 34.46, 7.53, 0.038, 0.283));
  well.add(frame, 7, casting(-0.01, 34.69, 0.242, 0.027, 0.398));
  well.add(frame, 1, casting(-0.014, pocket.top - 0.022, 0.733, 0.017, 0.071));
  for (const sign of [-1, 1]) {
    const dx = x + sign * 5.88;
    const bar = 'Flash link ' + (sign === 1 ? 'R' : 'L');
    const foot = x + sign * 8.06;
    well.box(frame, 1, foot, 27.43, z, 1.57, 1.19, 2.68, 0.28);
    well.add(frame, 11, axle(0.47, 1.14, foot, z, 1.56));
    leg.box(bar, 11, dx, y, z + lowerLink / 2, 2.39, 1.55, lowerLink, 0.295);
    leg.box(bar, 7, dx, y + 0.81, z + lowerLink / 2, 1.76, 0.14, lowerLink - 2.31, 0.06);
    for (const [k, pos] of [z, hinge].entries()) {
      leg.add(bar, 11, axle(0.446, 1.159, dx, pos, 2.47));
      const pin = bar + ' pin ' + (k + 1);
      const end = k ? dx + sign * 1.39 : foot + sign * 0.83;
      leg.add(pin, 13, axle(0, 0.436, k ? dx - sign * 0.64 : dx + sign * 0.93, pos, k ? 4.12 : 4.14));
      leg.add(pin, 15, axle(0.169, 0.576, end, pos, 0.125));
    }
    // The last journal belongs to the head. The rotating yoke carries
    // the mating pin, so the silver top stays parallel to the body.
    const tab = x + sign * 5.59;
    lamp.box(head, 11, tab, 29.11, wrist, 1.96, 1.76, 2.42, 0.26);
    lamp.add(head, 11, axle(0.49, 1.03, tab, wrist, 1.96));
  }
  yoke.box(arm, 1, x, y, hinge - upperLink / 2, 8.82, 1.64, upperLink, 0.36);
  yoke.add(arm, 7, axle(0.46, 1.08, x, hinge, 8.84));
  yoke.add(arm, 7, axle(0.46, 1.04, x, wrist, 8.84));
  yoke.add(arm, 13, axle(0, 0.443, x, wrist, 13.41));
  for (const sign of [-1, 1])
    yoke.box(arm, 7, x + sign * 3.65, y - 0.793, hinge - upperLink / 2, 1.05, 0.35, upperLink - 1.6, 0.12);
  yoke.box(arm, 11, x, y - 0.82, hinge - upperLink / 2, 4.98, 0.18, upperLink - 2.04, 0.073);

  // The lamp case travels inside the liner until it clears the deck.
  lamp.add(head, 4, casting(0.81, 34.51, 5.16, 0.17));
  lamp.add(head, 1, casting(0.72, 34.65, 0.16, 0.037));
  lamp.add(head, 4, casting(0.552, 34.846, 0.205, 0.058));
  lamp.add('Flash cap', 4, casting(0.182, pocket.top + 0.014, 0.575, 0.076));

  // Fresnel face. The front outer radius shortens the straight section.
  const center = (pocket.left + 2.34 + pocket.right - 5.72) / 2,
    cy = 32.02;
  const face = pocket.front - 0.81;
  lamp.box('Reflector', 1, center, cy, face + 0.031, 18.91, 4.97, 0.21, 0.1);
  lamp.box('Reflector', 15, center, cy, face + 0.139, 18.52, 4.63, 0.145, 0.067);
  lamp.box('Xenon tube', stock.porcelain, center, cy, face + 0.228, 17.96, 4.29, 0.151, 0.066);
  for (let i = 0; i < 50; i++)
    lamp.box(
      'Fresnel lens',
      Math.abs(i - 24.5) < 9 ? stock.silk : stock.steelInk,
      center + (i - 24.5) * 0.351,
      cy,
      face + 0.324,
      i % 4 === 0 ? 0.288 : 0.326,
      4.14,
      0.122,
      0.058,
    );
  for (let i = -3; i <= 3; i++)
    lamp.box('Fresnel lens', stock.silk, center, cy + i * 0.5, face + 0.391, 17.58, 0.057, 0.046, 0.021);
  // Two shallow side rebates separate the housing mouldings.
  for (const sign of [-1, 1]) {
    const side = sign > 0 ? pocket.right - 0.811 : pocket.left + 0.811;
    lamp.box(head, 13, side, 31.85, flashZ + 1.49, 0.034, 3.73, 0.085, 0.015);
    lamp.box(head, 13, side, 33.71, flashZ + 3.007, 0.034, 0.078, 3.04, 0.015);
  }
}
