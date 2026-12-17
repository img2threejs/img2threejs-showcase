import * as T from 'three';

export type Loop = T.Vector2[];
export type Height = (x: number, y: number) => number;
const smooth = T.MathUtils.smoothstep;
const v2 = (x: number, y: number) => new T.Vector2(x, y);

// Locked +Z outline, authored from the supplied projected spans. Each section starts/ends
// on a real assembly boundary. The opposite side is a reflection, not another trace.
const crown = new T.Path().moveTo(0, 5.58)
  .bezierCurveTo(1.12, 5.58, 2.60, 5.57, 3.54, 5.49);
const wing = new T.Path().moveTo(3.54, 5.49)
  .bezierCurveTo(4.76, 5.39, 5.91, 5.23, 6.35, 4.40)
  .bezierCurveTo(6.82, 3.88, 6.99, 2.74, 7.48, 0.93)
  .bezierCurveTo(7.74, -0.30, 8, -1.26, 8, -2.10)
  .bezierCurveTo(8, -3.17, 7.87, -4.41, 7.38, -5.08)
  .bezierCurveTo(7.12, -5.46, 6.83, -5.58, 6.57, -5.58);
const web = new T.Path().moveTo(6.57, -5.58)
  .bezierCurveTo(5.99, -5.58, 5.48, -4.56, 5.01, -3.24)
  .bezierCurveTo(4.47, -1.72, 4.12, -1.59, 3.23, -1.59)
  .bezierCurveTo(2.28, -1.59, 1.08, -1.59, 0, -1.59);

const reflection = (loop: Loop): Loop => loop.slice().reverse().map(({ x, y }) => v2(-x, y));
const join = (...sections: Loop[]): Loop => sections.flatMap((section, i) => i ? section.slice(1) : section);
const half = [crown.getPoints(10), wing.getPoints(10), web.getPoints(10)];
const outline = join(...half, ...half.slice().reverse().map(reflection)).slice(0, -1);
const rightA = half[0].length - 1;
const rightB = rightA + half[1].length - 1;
const leftA = outline.length - rightA;
const leftB = outline.length - rightB;
const rim = outline.map((p, i) => {
  const tangent = outline[(i + 1) % outline.length].clone()
    .sub(outline[(i + outline.length - 1) % outline.length]).normalize();
  return { p, inward: v2(tangent.y, -tangent.x) };
});

const grip = (y: number) => smooth(-y, 0.55, 5.58);
const shoulder = (y: number) => smooth(y, 3.10, 5.58);

export const front: Height = (x, y) => {
  const a = Math.abs(x);
  return 1.32 - 1.77 * grip(y) - 0.22 * shoulder(y)
    + 0.27 * Math.exp(-((a - 5.2) ** 2) / 5 - ((y - 2.45) ** 2) / 11)
    + 0.45 * Math.exp(-((a - 6.50) ** 2) / 3.5 - ((y + 3.20) ** 2) / 4.9);
};

export const rear: Height = (x, y) => {
  const a = Math.abs(x);
  return -1.67 - 0.24 * grip(y)
    - 0.52 * Math.exp(-((a - 5.15) ** 2) / 8 - ((y - 3.60) ** 2) / 4.5)
    - 0.90 * Math.exp(-((a - 6.55) ** 2) / 4.8 - ((y + 3.85) ** 2) / 3.6)
    + 0.14 * Math.exp(-((y + 0.55) ** 2) / 2.0)
    + 0.37 * smooth(-y, 4.65, 5.58);
};

const split: Height = (x, y) => -0.22 - 1.02 * grip(y) + 0.15 * shoulder(y) + 0.13 * Math.cos(x * 0.42);
export const deck: Height = (x, y) => front(x, y) - 0.070;

function inset(sample: (typeof rim)[number], back = false): number {
  const taper = grip(sample.p.y);
  if (back) return 0.73 - 0.19 * taper;
  // Carry the crown lip through the touchpad corners so the cap retains a
  // continuous land above the whole well. Narrow the return at the tight
  // grip tips so the inward offset cannot double back into the front seam.
  const crownLip = (1 - smooth(Math.abs(sample.p.x), 3.54, 4.46)) * smooth(sample.p.y, 5.02, 5.57);
  const controlLip = smooth(Math.abs(sample.p.x), 5.7, 6.8)
    * Math.exp(-((sample.p.y - 2.9) ** 2) / 2.1);
  const gripTip = smooth(-sample.p.y, 4.74, 5.58);
  return 0.60 - 0.13 * taper - 0.36 * crownLip - 0.30 * controlLip - .28 * gripTip;
}

function capPoint(sample: (typeof rim)[number], back = false): T.Vector2 {
  return sample.p.clone().addScaledVector(sample.inward, inset(sample, back));
}

function sidePoint(sample: (typeof rim)[number], angle: number): T.Vector3 {
  const back = angle > Math.PI / 2;
  const lip = capPoint(sample, back);
  const extremum = (back ? rear : front)(lip.x, lip.y);
  const edge = split(sample.p.x, sample.p.y);
  const point = sample.p.clone().addScaledVector(sample.inward, inset(sample, back) * (1 - Math.sin(angle)));
  // The upper shoulder has a shallow continuous saddle for the bumper's travel.
  const shoulderSlot = smooth(sample.p.y, 4.51, 5.08)
    * Math.exp(-(((Math.abs(sample.p.x) - 4.95) / 1.14) ** 4) - ((angle - 1.68) / .84) ** 4);
  point.y -= .43 * shoulderSlot;
  return new T.Vector3(point.x, point.y, edge + (extremum - edge) * Math.abs(Math.cos(angle)));
}

function capNormal(x: number, y: number, z: Height, sign: number): T.Vector3 {
  const d = 0.004;
  return new T.Vector3(
    (z(x - d, y) - z(x + d, y)) * sign,
    (z(x, y - d) - z(x, y + d)) * sign,
    2 * d * sign,
  ).normalize();
}

export function ellipse(x: number, y: number, rx: number, ry = rx, segments = 32): Loop {
  return Array.from({ length: segments }, (_, i) => {
    const a = (i / segments) * 2 * Math.PI;
    return v2(x + rx * Math.cos(a), y + ry * Math.sin(a));
  });
}

/** An exact shared edge for a rounded convex quadrilateral or molded key. */
export function rounded(points: readonly (readonly [number, number])[], radius: number, steps = 5): Loop {
  const polygon = points.map(([x, y]) => v2(x, y));
  return polygon.flatMap((p, i) => {
    const before = polygon[(i + polygon.length - 1) % polygon.length].clone().sub(p);
    const after = polygon[(i + 1) % polygon.length].clone().sub(p);
    const a = p.clone().add(before.setLength(Math.min(radius, before.length() * 0.48)));
    const b = p.clone().add(after.setLength(Math.min(radius, after.length() * 0.48)));
    return new T.QuadraticBezierCurve(a, p, b).getPoints(steps);
  });
}

export function rectangle(x: number, y: number, w: number, h: number, r: number): Loop {
  return rounded([[x - w / 2, y - h / 2], [x + w / 2, y - h / 2],
    [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]], r);
}

function indexed(positions: number[], indices: number[]): T.BufferGeometry {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

export function plate(contour: Loop, holes: Loop[], z: Height, sign: number, divisions: number): T.BufferGeometry {
  const triangles = T.ShapeUtils.triangulateShape(contour, holes);
  const points = contour.concat(...holes);
  const indices: number[] = [];
  const midpoints = new Map<number, number>();
  // Shared subdivision edges stay on the sampled outline; analytic normals avoid
  // creases where an ear-clipped fan meets the broad, curved palm surface.
  const stride = points.length * 4 ** divisions + 1;
  const midpoint = (a: number, b: number): number => {
    const id = Math.min(a, b) * stride + Math.max(a, b);
    let index = midpoints.get(id);
    if (index === undefined) {
      index = points.push(points[a].clone().lerp(points[b], 0.5)) - 1;
      midpoints.set(id, index);
    }
    return index;
  };
  const emit = (a: number, b: number, c: number, level: number): void => {
    if (!level) { indices.push(a, b, c); return; }
    const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
    emit(a, ab, ca, level - 1);
    emit(ab, b, bc, level - 1);
    emit(ca, bc, c, level - 1);
    emit(ab, bc, ca, level - 1);
  };
  for (const [a, b, c] of triangles) {
    const p = points[a], q = points[b], r = points[c];
    const winding = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    if (sign * winding > 0) emit(a, b, c, divisions);
    else emit(a, c, b, divisions);
  }
  const positions: number[] = [], normals: number[] = [];
  for (const { x, y } of points) {
    positions.push(x, y, z(x, y));
    normals.push(...capNormal(x, y, z, sign).toArray());
  }
  const geometry = indexed(positions, indices);
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
  return geometry;
}

/** Join matching loops. Both shell rolls and the molded return walls use the same winding. */
export function strips(rows: T.Vector3[][], reverse = false, closed = true): T.BufferGeometry {
  const positions: number[] = [], indices: number[] = [];
  const columns = rows[0].length;
  for (const row of rows) for (const p of row) positions.push(p.x, p.y, p.z);
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < (closed ? columns : columns - 1); j++) {
      const a = i * columns + j, b = i * columns + (j + 1) % columns;
      const c = b + columns, d = a + columns;
      if (reverse) indices.push(a, d, b, b, d, c);
      else indices.push(a, b, d, b, c, d);
    }
  }
  const geometry = indexed(positions, indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function mesh(parent: T.Group, geometry: T.BufferGeometry, material: T.Material, detail = false): T.Mesh {
  const object = new T.Mesh(geometry, material);
  if (detail) object.userData.explodeWithParent = true;
  parent.add(object);
  return object;
}

export type Aperture = { loop: Loop; depth: number; floorDivisions?: number };
export type Port = Aperture & { fill: T.Material; inlay?: { loop: Loop; material: T.Material }[] };
export type Shells = { left: T.Group; right: T.Group; bridge: T.Group; back: T.Group };
export type Openings = { left: Aperture[]; right: Aperture[]; bridge: Aperture[]; back: Aperture[] };
export type Finishes = { front: T.Material; back: T.Material; bridge: T.Material; gasket: T.Material; cavity: T.Material };

function pocket(parent: T.Group, hole: Aperture, height: Height, sign: number, material: T.Material): void {
  const boundary = T.ShapeUtils.isClockWise(hole.loop) ? hole.loop.slice().reverse() : hole.loop;
  const floor: Height = (x, y) => height(x, y) - sign * hole.depth;
  mesh(parent, strips([
    boundary.map(({ x, y }) => new T.Vector3(x, y, height(x, y))),
    boundary.map(({ x, y }) => new T.Vector3(x, y, floor(x, y))),
  ], sign < 0), material, true);
  mesh(parent, plate(boundary, [], floor, sign, hole.floorDivisions ?? 0), material, true);
}

function cap(parent: T.Group, contour: Loop, apertures: Aperture[], height: Height, sign: number, material: T.Material, cavity: T.Material): void {
  const openings = apertures.map(({ loop }) => loop);
  mesh(parent, plate(contour, openings, height, sign, 3), material);
  // Keep the inner wall as real geometry: back-face culling must not turn
  // separated panels into disconnected-looking edge ribbons.
  mesh(parent, plate(contour, openings, (x, y) => height(x, y) - sign * .15, -sign, 2), material, true);
  for (const aperture of apertures) pocket(parent, aperture, height, sign, cavity);
}

const gap = 0.020;
const frontEnd = Math.PI / 2 - 0.025;
const backStart = Math.PI / 2 + 0.024;
const lipTaper = (y: number) => smooth(y, -5.55, -4.70);

function roll(parent: T.Group, samples: typeof rim, a: number, b: number, material: T.Material, closed: boolean, height?: Height): void {
  const steps = b - a > 0.1 ? 12 : 2;
  const rows = Array.from({ length: steps + 1 }, (_, i) => samples.map((sample) => {
    const p = sidePoint(sample, T.MathUtils.lerp(a, b, i / steps));
    if (height === deck && a === 0) p.z -= 0.070 * (1 - i / steps) ** 2;
    return p;
  }));
  const geometry = strips(rows, false, closed);
  if (height) {
    const back = b === Math.PI;
    const row = rows[back ? steps : 0];
    const offset = back ? steps * row.length : 0;
    const normals = geometry.getAttribute('normal');
    row.forEach(({ x, y }, i) => {
      const normal = capNormal(x, y, height, back ? -1 : 1);
      normals.setXYZ(offset + i, normal.x, normal.y, normal.z);
    });
  }
  mesh(parent, geometry, material);
  if (height) {
    const sign = b === Math.PI ? 1 : -1;
    const liner = rows.map((row, i) => {
      const angle = T.MathUtils.lerp(a, b, i / steps);
      const rounded = Math.sin(angle) ** 2;
      return row.map((point, j) => {
        const taper = lipTaper(point.y);
        const width = (.031 + .149 * taper) * rounded;
        const { inward } = samples[j];
        return new T.Vector3(point.x + inward.x * width, point.y + inward.y * width,
          point.z + sign * (.15 * Math.abs(Math.cos(angle)) + .036 * taper * rounded));
      });
    });
    mesh(parent, strips(liner, true, closed), material, true);
  }
}

/** Cut real openings in the crown and arch rolls in (x, roll angle) space. */
function portRoll(parent: T.Group, samples: typeof rim, ports: Port[], top: boolean, skin: T.Material): void {
  const stations = top ? samples : samples.slice().reverse();
  const first = stations[0].p.x, last = stations[stations.length - 1].p.x;
  const surface = (x: number, angle: number, recess = 0): T.Vector3 => {
    let i = 1;
    while (i < stations.length - 1 && x > stations[i].p.x) i++;
    const a = stations[i - 1], b = stations[i];
    const t = T.MathUtils.clamp((x - a.p.x) / (b.p.x - a.p.x), 0, 1);
    const p = sidePoint(a, angle).lerp(sidePoint(b, angle), t);
    if (!top) p.z -= 0.070 * (1 - angle / frontEnd) ** 2;
    p.y -= (top ? 1 : -1) * recess;
    return p;
  };
  const mapped = (loop: Loop, holes: Loop[], recess: number, divisions: number, material: T.Material, detail: boolean): void => {
    const geometry = plate(loop, holes, () => 0, top ? 1 : -1, divisions);
    const pos = geometry.getAttribute('position'), normals = geometry.getAttribute('normal');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), angle = pos.getY(i);
      const p = surface(x, angle, recess);
      const dx = surface(x + .001, angle).sub(surface(x - .001, angle));
      const da = surface(x, angle + .001).sub(surface(x, angle - .001));
      const n = angle < .0001
        ? capNormal(p.x, p.y, top ? front : deck, 1)
        : dx.cross(da).normalize().multiplyScalar(top ? 1 : -1);
      pos.setXYZ(i, p.x, p.y, p.z);
      normals.setXYZ(i, n.x, n.y, n.z);
    }
    mesh(parent, geometry, material, detail);
  };
  const end = (x: number) => Array.from({ length: 12 }, (_, i) => v2(x, frontEnd * i / 12));
  const outlineUV = stations.map(({ p }) => v2(p.x, 0))
    .concat(end(last).slice(1), stations.slice().reverse().map(({ p }) => v2(p.x, frontEnd)), end(first).slice(1).reverse());
  mapped(outlineUV, ports.map((port) => port.loop), 0, 2, skin, !top);
  for (const port of ports) {
    const rim = T.ShapeUtils.isClockWise(port.loop) ? port.loop.slice().reverse() : port.loop;
    mesh(parent, strips([
      rim.map(({ x, y }) => surface(x, y)),
      rim.map(({ x, y }) => surface(x, y, port.depth)),
    ], !top), port.fill, true);
    mapped(rim, [], port.depth, 1, port.fill, true);
    for (const inlay of port.inlay ?? []) mapped(inlay.loop, [], port.depth - 0.014, 1, inlay.material, true);
  }
}

function edgeReturn(part: T.Group, edge: Loop, z: Height, depth: number, material: T.Material, opposite = false): void {
  mesh(part, strips([
    edge.map(({ x, y }) => new T.Vector3(x, y, z(x, y))),
    edge.map(({ x, y }) => new T.Vector3(x, y, z(x, y) - depth * (.14 + .86 * smooth(y, -5.38, -4.63)))),
  ], opposite, false), material, true);
}

function crownReturns(parent: T.Group, samples: typeof rim, material: T.Material): void {
  // The white crown is part of the rear assembly. From inside, its front
  // edge hooks down and behind the face recess instead of ending in a card.
  const frontEdge = samples.map((sample) => sidePoint(sample, 0));
  mesh(parent, strips([
    frontEdge,
    frontEdge.map((p) => new T.Vector3(p.x, p.y - .079, p.z - .059)),
    frontEdge.map((p) => new T.Vector3(p.x, p.y - .131, p.z - .220)),
  ], false, false), material, true);
  for (const [i, side] of [-1, 1].entries()) {
    const sample = samples[i === 0 ? 0 : samples.length - 1];
    const edge = Array.from({ length: 13 }, (_, j) => sidePoint(sample, frontEnd * j / 12));
    mesh(parent, strips([
      edge,
      edge.map((p) => new T.Vector3(p.x - side * .035, p.y - .099, p.z - .035)),
      edge.map((p) => new T.Vector3(p.x - side * .160, p.y - .168, p.z - .067)),
    ], side > 0, false), material, true);
  }
}

export function buildShells(parts: Shells, finish: Finishes, holes: Openings, ports: { top: Port[]; bottom: Port[] }): void {
  const p = rim.map((sample) => capPoint(sample));
  const n = p.length;
  const start = p[rightA], end = p[rightB];
  const seam = new T.Path().moveTo(start.x, start.y)
    .bezierCurveTo(3.47, 4.83, 3.37, 3.97, 3.11, 3.04)
    .bezierCurveTo(2.98, 2.38, 3.03, 2.21, 3.78, 1.91)
    .bezierCurveTo(4.42, 1.62, 4.61, 0.97, 4.91, 0.02)
    .bezierCurveTo(5.37, -1.50, 5.97, -4.23, end.x, end.y)
    .getPoints(12);
  const shifted = (direction: number): Loop => seam.map(({ x, y }, i) => {
    const ramp = Math.sin(Math.PI * i / (seam.length - 1));
    return v2(x + direction * gap * ramp, y);
  });
  const outer = shifted(1), inner = shifted(-1);
  const leftOuter = reflection(outer), leftInner = reflection(inner);
  const right = p.slice(rightA, rightB + 1), left = p.slice(leftB, leftA + 1);
  const bridge = join(p.slice(leftA).concat(p.slice(0, rightA + 1)), inner,
    p.slice(rightB, leftB + 1), leftInner).slice(0, -1);
  cap(parts.right, right.concat(outer.slice(1, -1).reverse()), holes.right, front, 1, finish.front, finish.cavity);
  cap(parts.left, left.concat(leftOuter.slice(1, -1).reverse()), holes.left, front, 1, finish.front, finish.cavity);
  cap(parts.bridge, bridge, holes.bridge, deck, 1, finish.bridge, finish.cavity);
  cap(parts.back, rim.map((sample) => capPoint(sample, true)), holes.back, rear, -1, finish.back, finish.cavity);
  roll(parts.right, rim.slice(rightA, rightB + 1), 0, frontEnd, finish.front, false, front);
  roll(parts.left, rim.slice(leftB, leftA + 1), 0, frontEnd, finish.front, false, front);
  const roof = rim.slice(leftA, n).concat(rim.slice(0, rightA + 1));
  portRoll(parts.back, roof, ports.top, true, finish.front);
  crownReturns(parts.back, roof, finish.front);
  const straight = web.curves[web.curves.length - 1].getPoints(10).length - 1;
  const archCentre = (rightB + leftB) / 2;
  const archStart = archCentre - straight, archEnd = archCentre + straight;
  roll(parts.bridge, rim.slice(rightB, archStart + 1), 0, frontEnd, finish.bridge, false, deck);
  portRoll(parts.bridge, rim.slice(archStart, archEnd + 1), ports.bottom, false, finish.bridge);
  roll(parts.bridge, rim.slice(archEnd, leftB + 1), 0, frontEnd, finish.bridge, false, deck);
  roll(parts.back, rim, backStart, Math.PI, finish.back, true, rear);
  // The dark gasket lives on the back assembly; it is not another loose component.
  roll(parts.back, rim, frontEnd, backStart, finish.gasket, true);
  parts.back.children[parts.back.children.length - 1].userData.explodeWithParent = true;

  // Fold each exposed flange under its molded edge. The visible strips own
  // their return walls, including the white roof that comes off with the back.
  const returnRim = (part: T.Group, samples: typeof rim, angle: number, finish: T.Material, close = false): void => {
    const edge = samples.map((sample) => sidePoint(sample, angle));
    const inner = edge.map((point, i) => {
      const taper = lipTaper(point.y);
      const width = .031 + .149 * taper;
      return new T.Vector3(
        point.x + samples[i].inward.x * width,
        point.y + samples[i].inward.y * width,
        point.z + (angle < Math.PI / 2 ? .040 : -.040) * taper,
      );
    });
    mesh(part, strips([edge, inner], angle < Math.PI / 2, close), finish, true);
  };
  returnRim(parts.right, rim.slice(rightA, rightB + 1), frontEnd, finish.front);
  returnRim(parts.left, rim.slice(leftB, leftA + 1), frontEnd, finish.front);
  returnRim(parts.bridge, rim.slice(rightB, leftB + 1), frontEnd, finish.bridge);
  returnRim(parts.back, roof, frontEnd, finish.front);
  returnRim(parts.back, rim, backStart, finish.back, true);
  edgeReturn(parts.right, outer, front, 0.23, finish.front, true);
  edgeReturn(parts.left, leftOuter, front, 0.23, finish.front, true);
  edgeReturn(parts.bridge, inner, deck, 0.24, finish.bridge);
  edgeReturn(parts.bridge, leftInner, deck, 0.24, finish.bridge);
}
