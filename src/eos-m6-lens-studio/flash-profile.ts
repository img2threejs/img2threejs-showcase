import { Vector2 } from 'three';
import { between, ease, type Point } from './parts';

// Millimetres in the body coordinate frame. The silver M6 has a nearly
// straight rear shoulder under the flash. Front radii differ on the side
// next to the accessory shoe and on the side nearest the strap lug.
export const pocket = {
  left: 15.1,
  right: 43.28,
  back: -26.58,
  front: -7.55,
  top: 35.38,
  bottom: 26.85,
};
export const flashX = (pocket.left + pocket.right) * 0.5;
export const flashZ = (pocket.back + pocket.front) * 0.5;
export const flashPivot: Point = [flashX, 28.28, -23.79];
export const lowerLink = 13.55;
export const upperLink = 10.47;

// The moving shell has to clear the front lip before it can swing
// forward. The two links start folded over one another. Each joint
// revolves about the shaft on the preceding link, including on reversal.
export function unfoldFlash(value: number) {
  const t = ease(between(value, 0.19, 1));
  const lower = 1.01 * t;
  const upper =
    Math.acos(1 - (lowerLink / upperLink) * (1 - Math.cos(lower))) + 1.27 * ease(between(t, 0.31, 1));
  const elbowY = lowerLink * Math.sin(lower);
  const elbowZ = lowerLink * (Math.cos(lower) - 1);
  return {
    lower,
    upper,
    elbowY,
    elbowZ,
    rise: elbowY + upperLink * Math.sin(upper),
    reach: elbowZ + upperLink * (1 - Math.cos(upper)),
  };
}

/** One convex XZ contour drives the cutter, well, cap and gasket.
 * The offset is measured perpendicular to the edge, including corners. */
export function flashContour(offset = 0) {
  const { left: l, right: r, back: b, front: f } = pocket;
  const path: Vector2[] = [];
  const arc = (x: number, z: number, radius: number, start: number, steps: number) => {
    for (let i = 0; i <= steps; i++) {
      const a = (Math.PI / 2) * (start + i / steps);
      path.push(new Vector2(x + (radius + offset) * Math.cos(a), z + (radius + offset) * Math.sin(a)));
    }
  };
  arc(l + 1.18, b + 1.18, 1.18, 2, 5);
  arc(r - 1.18, b + 1.18, 1.18, 3, 5);
  arc(r - 5.72, f - 5.72, 5.72, 0, 14);
  arc(l + 2.34, f - 2.34, 2.34, 1, 9);
  return path;
}

// Cross sections through the original shoulder. Each row records the
// start of the corner in XZ, its run and the corresponding M6 roll.
// These knots follow the imported bevel rings, including the two
// co-height vertices at the start of the roll.
const shoulder = [
  // height, x, -z, run, rear extent, vertical normal
  [27.163, 45.6, 24.9, 2.29, 27.16, -0.97],
  [27.184, 45.6, 25.0, 2.33, 27.39, -0.27],
  [27.26, 45.6, 25.04, 2.37, 27.45, -0.12],
  [28.05, 45.58, 24.99, 2.35, 27.49, 0],
  [31.21, 45.32, 24.33, 1.99, 27.49, 0],
  [34.48, 44.97, 23.38, 1.52, 27.48, 0.025],
  [35.04, 44.88, 23.14, 1.39, 27.45, 0.15],
  [35.256, 44.82, 22.96, 1.29, 27.38, 0.58],
  [35.349, 44.75, 22.77, 1.22, 27.27, 0.9],
  [35.376, 44.58, 22.3, 0.96, 26.99, 1],
];
function section(y: number, ny: number) {
  if (y > 35.37 && ny < 0.9998) return [y, 44.68, 22.57, 1.11, 27.145, 0.9946];
  let i = 1;
  while (i < shoulder.length - 1 && y > shoulder[i][0]) i++;
  const a = shoulder[i - 1],
    b = shoulder[i],
    u = between(y, a[0], b[0]);
  return a.map((p, j) => p + (b[j] - p) * u);
}

// Sweep the old rolled lip onto a straight back. Preserve the smooth
// tangency of the top and the vertical wall instead of stretching a
// flat triangle diagonally between them.
export function registerShoulder(positions: Float32Array, normals: Float32Array, light?: Uint8Array) {
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i],
      y = positions[i + 1],
      z = positions[i + 2];
    if (x < 4 || z > -5.4 || y < 27.15) continue;
    if (light && x > 13.5 && y > 28) light[i / 3] = 255;
    if (z > -15) continue;
    // Beneath the shoe the same bevel rings follow a lower shelf.
    // Measure their height from that local surface, not the flash rim.
    const slope = between(x, 10.08, 13.17);
    const lift =
      (x < 13.17 ? 0.286 - (0.286 - 0.016) * slope : 0.016 * (1 - between(x, 13.17, 15.68))) *
      between(y, 27.4, 34.4);
    const top = normals[i + 1] > 0.96 && Math.abs(normals[i + 2]) < 0.015;
    const [, start, depth, run, rear, ny] = section(top ? 35.376 : y + lift, top ? 1 : normals[i + 1]);
    const edge = 43.72;
    const radius = start + run - edge;
    const corner = between(x - start + (z + depth), 0, run * 2);
    const turn = (corner * Math.PI) / 2;
    const blend = ease(between(x, 4, 13)) * ease(between(-z, 15, depth - run));
    const roll = between(x, 41.3, start);
    const px = corner > 0 ? edge + radius * Math.sin(turn) : x + (edge - start) * roll;
    const pz = -rear + radius * (1 - Math.cos(turn));
    positions[i] += (px - x) * blend;
    positions[i + 2] += (pz - z) * blend;
    if (top) continue;
    const up = normals[i + 1] < -0.8 ? normals[i + 1] : ny;
    const side = Math.sqrt(Math.max(0, 1 - up * up));
    const nx = normals[i] * (1 - blend) + Math.sin(turn) * side * blend;
    const vertical = normals[i + 1] * (1 - blend) + up * blend;
    const nz = normals[i + 2] * (1 - blend) - Math.cos(turn) * side * blend;
    const length = Math.hypot(nx, vertical, nz);
    normals[i] = nx / length;
    normals[i + 1] = vertical / length;
    normals[i + 2] = nz / length;
  }
}
