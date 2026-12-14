import * as T from 'three';
import type { Primitive } from './archive';
import type { Point } from './parts';
import { shoeInset } from './accessory-shoe';
import { micOutline, microphones } from './deck';
import { flashContour, pocket, registerShoulder } from './flash-profile';

// Milling an opening through the measured skin retains its UVs and occlusion.
// Only triangles crossing the six cutting planes are split. The rim and the
// recessed lining are separate replaceable articles in the service view.
type Plane = [number, number, number, number];
export function mill(part: Primitive, lo: Point, hi: Point, planes?: Plane[]): Primitive {
  return clip(part, lo, hi, 'outside', planes);
}

// The same plane intersections can also preserve a patch of skin for
// printing. This keeps the ink exactly on the original shell at any scale.
export function clip(
  part: Primitive,
  lo: Point,
  hi: Point,
  keep: 'inside' | 'outside',
  planes?: Plane[],
): Primitive {
  const cuts: Plane[] = planes ?? [
    [1, 0, 0, -lo[0]],
    [-1, 0, 0, hi[0]],
    [0, 1, 0, -lo[1]],
    [0, -1, 0, hi[1]],
    [0, 0, 1, -lo[2]],
    [0, 0, -1, hi[2]],
  ];
  const { p, n, uv, indices, light } = part;
  const xyz = Array.from(p),
    normal = Array.from(n),
    tex = uv && Array.from(uv),
    ao = light && Array.from(light);
  const out: number[] = [];
  const distance = (id: number, p: Plane) =>
    xyz[id * 3] * p[0] + xyz[id * 3 + 1] * p[1] + xyz[id * 3 + 2] * p[2] + p[3];
  function cut(a: number, b: number, t: number) {
    if (t < 1e-6) return a;
    if (t > 1 - 1e-6) return b;
    const id = xyz.length / 3;
    function lerp(q: number[], dim: number) {
      for (let j = 0; j < dim; j++) q.push(q[a * dim + j] * (1 - t) + q[b * dim + j] * t);
    }
    lerp(xyz, 3);
    lerp(normal, 3);
    if (tex) lerp(tex, 2);
    if (ao) lerp(ao, 1);
    return id;
  }
  const emit = (poly: number[]) => {
    for (let k = 1; k + 1 < poly.length; k++) {
      const [a, b, c] = [poly[0], poly[k], poly[k + 1]];
      if (a !== b && b !== c && a !== c) out.push(a, b, c);
    }
  };
  outer: for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]];
    for (let k = 0; k < 3; k++) {
      const x = p[3 * a + k],
        y = p[3 * b + k],
        z = p[3 * c + k];
      if (Math.max(x, y, z) <= lo[k] || Math.min(x, y, z) >= hi[k]) {
        if (keep === 'outside') out.push(a, b, c);
        continue outer;
      }
    }
    let poly = [a, b, c];
    for (const plane of cuts) {
      if (poly.length < 3) break;
      const inside: number[] = [],
        outer: number[] = [];
      for (let j = 0; j < poly.length; j++) {
        const a = poly[j],
          b = poly[(j + 1) % poly.length];
        const da = distance(a, plane),
          db = distance(b, plane),
          ok = da >= 0;
        (ok ? inside : outer).push(a);
        if (ok !== db >= 0) {
          const next = cut(a, b, da / (da - db));
          inside.push(next);
          outer.push(next);
        }
      }
      if (keep === 'outside') emit(outer);
      poly = inside;
    }
    if (keep === 'inside') emit(poly);
  }
  // Unused vertices must not contribute to the fitted viewport or tray footprint.
  const used = Array.from(new Set(out));
  const remap = new Map(used.map((idx, i) => [idx, i]));
  const take = (values: number[], width: number) =>
    Float32Array.from(used.flatMap((i) => values.slice(i * width, i * width + width)));
  return {
    ...part,
    p: take(xyz, 3),
    n: take(normal, 3),
    uv: tex && take(tex, 2),
    light: ao && Uint8Array.from(used, (i) => ao[i]),
    indices: Uint32Array.from(out, (i) => remap.get(i)!),
  };
}

/** Machine the socket through the receiving skin in the actual screw
 * frame. The stepped counterbore insert lines the wall of this cut. */
export function bore(part: Primitive, seat: Point, normal: Point, radius: number) {
  const c = new T.Vector3(...seat);
  const q = new T.Quaternion().setFromUnitVectors(
    new T.Vector3(0, 0, 1),
    new T.Vector3(...normal).normalize(),
  );
  const offsets = (v: number) => c.clone().addScalar(v).toArray();
  const planes: Plane[] = [];
  const side = (x: number, y: number, z: number, d: number) => {
    const n = new T.Vector3(x, y, z).applyQuaternion(q);
    planes.push([n.x, n.y, n.z, d * radius - n.dot(c)]);
  };
  side(0, 0, 1, 0.64);
  side(0, 0, -1, 0.56);
  for (let i = 0; i < 20; i++) {
    const a = (i * Math.PI) / 10;
    side(Math.cos(a), Math.sin(a), 0, 1.055);
  }
  return mill(part, offsets(-1.4 * radius), offsets(1.4 * radius), planes);
}
function cutFromAbove(part: Primitive, profile: T.Vector2[], bottom: number) {
  const { min, max } = new T.Box2().setFromPoints(profile);
  const cuts: Plane[] = [[0, 1, 0, -bottom]];
  for (let i = 0; i < profile.length; i++) {
    const a = profile[i],
      b = profile[(i + 1) % profile.length];
    const dx = a.y - b.y,
      dz = b.x - a.x;
    cuts.push([dx, 0, dz, -a.x * dx - a.y * dz]);
  }
  return mill(part, [min.x, bottom, min.y], [max.x, 41, max.y], cuts);
}
export function serviceOpenings(key: number, p: Primitive) {
  // The old finder lettering occluded the middle of the black cover,
  // leaving a dark wedge after the print was removed.
  if (key === 318 && p.finish === 62 && p.light) {
    const light = p.light.slice();
    for (let i = 0; i < light.length; i++) {
      if (p.n[3 * i + 2] > 0.98 && p.p[3 * i + 2] > -4.5) light[i] = 255;
    }
    return { ...p, light };
  }
  if (key === 0 || key === 3) p = mill(p, [-56, -40, -23.9], [-19, -26.7, -5.44]);
  if (key === 0) p = mill(p, [-90, -1.6, -21.69], [-55, 17.47, -12.54]);
  if (key === 2 && (p.finish === 4 || p.finish === 5)) {
    const shifted = Float32Array.from(p.p),
      normals = Float32Array.from(p.n),
      light = p.light?.slice();
    // The old extruded lettering also cast a baked shadow on the alloy.
    // Clear only the outward-facing surface directly beneath that print.
    if (p.finish === 4 && light)
      for (let i = 0; i < light.length; i++) {
        const x = shifted[3 * i],
          y = shifted[3 * i + 1],
          z = shifted[3 * i + 2];
        if (x > 14 && x < 42 && y > 28 && y < 35 && z > -5.35 && normals[3 * i + 2] > 0.7) light[i] = 255;
      }
    registerShoulder(shifted, normals, light);
    p = cutFromAbove({ ...p, p: shifted, n: normals, light }, flashContour(), pocket.bottom);
    if (p.finish === 4) {
      for (const { x, y } of microphones) p = cutFromAbove(p, micOutline(x), y - 0.8);
      p = mill(p, [-11.48, 34.5 - shoeInset, -27.49], [10.02, 40, -5.23]);
    }
  }
  return p;
}
