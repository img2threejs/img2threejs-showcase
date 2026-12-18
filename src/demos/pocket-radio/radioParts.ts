// SPDX-License-Identifier: Apache-2.0
// Adapted from the core Seaward study and detail_shapes.py; see LICENSE.txt.

export type Point = [number, number];
export interface Profile { points: Point[]; depth: number; holes: Point[][] }
export interface Sleeve { points: Point[]; segments: number }
export interface Flutes {
  id: string;
  parent: string;
  count: number;
  instanceScale: [number, number, number];
  placement: { radius: number; startAngleDeg: number };
}

const TAU = 2 * Math.PI;
const rectangle = (l: number, b: number, r: number, t: number): Point[] => [[l, b], [l, t], [r, t], [r, b]];

// The recipes below supply clockwise convex corners. Fillet by the actual angle between edges;
// the nearly straight crown stations use much larger radii than the cabinet shoulders.
function shoulder(corners: Point[], radii: number[], depth: number, steps = 6, holes: Point[][] = []): Profile {
  const points: Point[] = [];
  for (let i = 0; i < corners.length; i++) {
    const [x, y] = corners[i];
    const [px, py] = corners[(i + corners.length - 1) % corners.length];
    const [qx, qy] = corners[(i + 1) % corners.length];
    const a = Math.hypot(px - x, py - y), b = Math.hypot(qx - x, qy - y);
    const ux = (px - x) / a, uy = (py - y) / a;
    const vx = (qx - x) / b, vy = (qy - y) / b;
    const cross = Math.abs((x - px) * (qy - py) - (y - py) * (qx - px));
    const dot = (px - x) * (qx - x) + (py - y) * (qy - y);
    const radius = radii[i];
    const trim = radius * (dot >= 0 ? (a * b + dot) / cross : cross / (a * b - dot));
    const ex = x + ux * trim, ey = y + uy * trim;
    const sweep = -Math.atan2(cross, -dot);
    points.push([ex, ey]);
    for (let j = 1; j < steps; j++) {
      const angle = sweep * j / steps;
      const c = -2 * Math.sin(angle / 2) ** 2, s = Math.sin(angle);
      points.push([ex + radius * (uy * c + ux * s), ey + radius * (-ux * c + uy * s)]);
    }
    points.push([x + vx * trim, y + vy * trim]);
  }
  return { points, depth, holes };
}

function sleeve(y0: number, bands: Point[], bore: number, chamfer: number, segments: number): Sleeve {
  const corners: Point[] = [];
  let y = y0;
  for (const [length, radius] of bands) {
    corners.push([radius, y], [radius, y += length]);
  }
  corners.push([bore, y], [bore, y0]);
  const trim = ([r, h]: Point, [s, k]: Point): Point => r === s
    ? [r, h + Math.sign(k - h) * chamfer]
    : [r + Math.sign(s - r) * chamfer, h];
  const seam: Point = [bands[0][1], y0 + bands[0][0] / 2];
  const points = [seam];
  for (let j = 1; j <= corners.length; j++) {
    const i = j % corners.length, p = corners[i];
    points.push(trim(p, corners[j - 1]), trim(p, corners[(i + 1) % corners.length]));
  }
  points.push(seam);
  return { points, segments };
}

const ventSlots = [-27, 27].flatMap(x => [9.35, 14.45, 19.55, 24.65, 29.75].map(y =>
  Array.from({ length: 32 }, (_, j): Point => {
    const a = j * TAU / 32;
    return [x + 19.1 * Math.cos(a), y + 0.92 * Math.sin(a)];
  })));

export const scaleReference = { name: 'unflared upper cabinet mold datum (X -70..70)', units: 140, MM_PER_UNIT: null };

const cabinet = {
  shell: shoulder([[-71.6, -48.1], [-70, 44.85], [-35, 46.03], [12, 46.39],
    [49, 45.68], [70, 44.65], [71.55, -48.1]], [6.1, 7.1, 90, 90, 90, 6.5, 5.4], 36.8, 10),
  returns: { lateral: [3.8, 2.8], aft: 3.4, crown: 0.58 },
  liner: shoulder([[-68.6, -44.2], [-68.7, 35.7], [68.7, 35.45], [68.35, -44.05]], [4.5, 4.8, 4.4, 4.5], 1.8, 8),
  brow: shoulder([[-66.8, 35.05], [-66.1, 42.65], [66.6, 42.35], [67, 34.95]], [2.15, 2.6, 2.35, 2.15], 1.1, 7),
  backDoor: shoulder([[-51.8, -37.2], [-53, -4.2], [52.2, -4.4], [52.2, -37.2]], [4.1, 3.3, 3.7, 4.1], 1.1, 8),
  vents: shoulder(rectangle(-57.7, 4.7, 57.7, 35.1), [4, 4, 4, 4], 1, 8, ventSlots),
  foot: shoulder(rectangle(-9.5, -7.9, 9.5, 7.9), [2.5, 2.5, 2.5, 2.5], 1.55),
  socket: sleeve(0, [[0.64, 3.5], [0.52, 3.98]], 1.8, 0.14, 48),
};

const grille = {
  edge: shoulder(rectangle(-67, -43, 67, 34.65), [2.7, 3, 3.2, 2.8], 0.43, 8),
  counts: [64, 43], pitch: [2.055, 1.74], bottom: -41.6, faceZ: 19.4, backingZ: 17.38,
  axleOpening: 3.2, boreRadii: [0.568, 0.445], punchBevel: 0.14,
};

const dial = {
  center: [45.1, 16.45] as Point,
  bezel: shoulder([[-19.2, -14.45], [-19.8, 14.75], [19.95, 14.45], [19.95, -14.38]], [3.1, 3.6, 3.4, 3.05], 1.78, 9),
  opening: shoulder([[-16.7, -11.94], [-17.1, 12.26], [17.46, 12.05], [17.46, -11.93]], [2, 2.35, 2.2, 2], 0.46, 9),
  printZ: 19.4, glassZ: 20.19, cutawayClearance: 0.1,
};

const tuner = {
  center: [43, -13.7] as Point,
  collarZ: 19.4,
  collar: sleeve(-0.9, [[0.9, 11.75], [0.59, 15.13], [0.41, 14.74]], 10.74, 0.12, 128),
  cutawayRadius: 12, openingRadius: 13.2, turnZ: 20.58, crownDepth: 4.82,
  faceRoll: [[12.22, 0.20], [11.67, 0.62], [10.63, 0.85], [8.75, 0.73], [5.6, 0.58], [1.75, 0.50]],
  axleRadius: 3, stem: sleeve(-1.445, [[2.15, 10.35]], 3.16, 0.15, 96), travel: [-51, 53],
};

export const parts = { cabinet, grille, dial, tuner };

export function tunerFlutes(count = 40): Flutes {
  if (!Number.isInteger(count) || count < 20 || count > 56) throw new RangeError('Flutes must be an integer in 20..56');
  return {
    id: 'Tuner-flutes', parent: 'Tuning-knob-pivot', count, instanceScale: [0.44, 2.2, 0.43],
    placement: { radius: 2 * 14.38, startAngleDeg: 90 },
  };
}
