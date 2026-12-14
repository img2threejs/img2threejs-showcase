import * as T from 'three';
import type { Step } from './assembly-plan';
import { threads, fastenerKey, type Screw } from './fasteners';
import { DEG } from './parts';

export type Footprint = {
  step: Step;
  screw?: Screw;
  rest: T.Quaternion;
  center: T.Vector3;
  size: T.Vector3;
  w: number;
  h: number;
  x: number;
  y: number;
};
const vec = new T.Vector3();
const front = new T.Vector3(0, 0, 1);
const half = Math.PI / 2;
const fromEuler = (x: number, y: number, z = 0) => new T.Quaternion().setFromEuler(new T.Euler(x, y, z));
function faceUp(step: Step, screw?: Screw) {
  const {
    component: { joint, assembly },
    article: { bounds, name },
  } = step;
  const { x, y, z } = bounds.getSize(vec);
  if (screw)
    return new T.Quaternion().setFromUnitVectors(
      new T.Vector3(...screw.normal).normalize(),
      new T.Vector3(-0.946, 0, 0.325).normalize(),
    );
  if (joint === 'board' && !name.startsWith('Shutter')) return fromEuler(0, Math.PI);
  if (joint === 'screen' || step.phase === 3) return fromEuler(0, Math.PI);
  if (joint === 'cell' || joint === 'card') return fromEuler(0, 0);
  if (joint === 'grip') return fromEuler(0.12, 0.55);
  if (joint === 'audio' || joint === 'audioCap') return fromEuler(0, -half);
  if (joint === 'remote' || joint === 'remoteCap' || joint === 'wifi') return fromEuler(0, half);
  if (joint === 'sole' || joint === 'door' || joint === 'latch' || joint === 'bay')
    return fromEuler(-half, 0, Math.PI);
  if (
    joint === 'deck' ||
    joint === 'shoe' ||
    joint === 'mode' ||
    joint === 'ev' ||
    joint === 'shutter' ||
    joint === 'shutterRing' ||
    joint === 'power' ||
    joint === 'function' ||
    name === 'Lower seal'
  )
    return fromEuler(half, 0);
  if (joint === 'flashHead' && name === 'Flash cap') return fromEuler(half, 0);
  if (name === 'Front casting') return fromEuler(0.075, -0.14);
  if (name === 'Optical tube') return fromEuler(0, half - 0.06);
  if (assembly !== 'camera' && x > y * 0.81 && x > z * 0.72) return fromEuler(0, 0);
  if (x < y && x < z) return fromEuler(0, half);
  if (y < z) return fromEuler(half, 0);
  return fromEuler(0, 0);
}
/** Measure in the chosen resting pose, including tilted screws and irregular
 * shells. The bottom vertex, not the centre of a coarse bounding box, is put
 * on the table. The same rigid rotation is used for picking and rendering. */
export function footprint(step: Step): Footprint {
  const { component, article } = step;
  const screw = threads.get(fastenerKey(component.assembly, article.name));
  const rest = faceUp(step, screw);
  const g = component.mesh.geometry;
  const p = g.attributes.position,
    index = g.index!;
  const box = new T.Box3();
  for (let k = article.start; k < article.start + article.count; k++) {
    const v = vec.fromBufferAttribute(p, index.getX(k));
    box.expandByPoint(v.applyQuaternion(rest));
  }
  const size = box.getSize(new T.Vector3());
  const center = box.getCenter(new T.Vector3()).applyQuaternion(rest.clone().invert());
  const w = Math.max(2.2, size.x),
    h = Math.max(2.2, size.y);
  return { step, screw, rest, center, size, w, h, x: 0, y: 0 };
}
export const axial = (item: Footprint) => {
  if (item.screw) return new T.Vector3(...item.screw.normal).normalize();
  const { component, phase, article } = item.step;
  if (component.assembly !== 'camera') return front.clone();
  if (phase === 5) return new T.Vector3(0, -1, 0);
  if ([1, 3].includes(phase)) return new T.Vector3(0, 0, -1);
  if (phase === 4 || component.part === 'finder') return new T.Vector3(0, 1, 0);
  if (component.part === 'microphone') return new T.Vector3(1, 0, 0);
  if (component.part === 'terminals' || article.name === 'Grip leather') return new T.Vector3(-1, 0, 0);
  return front.clone();
};

type Row = { items: Footprint[]; w: number; h: number };
type Tray = { rows: Row[]; w: number; h: number };
function shelves(sorted: Footprint[], width: number, gap: number): Tray {
  const rows: Row[] = [];
  for (const item of sorted) {
    let row = rows.find((r) => r.w + item.w + gap <= width && item.h > r.h * 0.42);
    if (!row) {
      row = { w: 0, h: item.h, items: [] };
      rows.push(row);
    }
    if (row.items.length) row.w += gap;
    row.w += item.w;
    row.items.push(item);
  }
  const h = rows.reduce((v, r) => v + r.h + gap, -gap);
  return { rows, h, w: Math.max(...rows.map((r) => r.w)) };
}
function arrange(tray: Tray, x: number, y: number, w: number, h: number, gap: number) {
  const dy = (h - tray.h) / Math.max(1, tray.rows.length - 1);
  let top = y;
  for (const row of tray.rows) {
    const dx = Math.min((w - row.w) / Math.max(1, row.items.length - 1), gap * 1.25);
    let left = x + (w - row.w - dx * (row.items.length - 1)) / 2;
    row.items.sort((a, b) => a.step.phase - b.step.phase || a.step.index - b.step.index);
    for (const obj of row.items) {
      obj.x = left + obj.w / 2;
      obj.y = top - row.h / 2;
      left += obj.w + gap + dx;
    }
    top -= row.h + gap + dy;
  }
}
/** Separate trays for the body and the selected optical train. On phones
 * the second tray sits below the first. Search widths deterministically. */
export function pack(items: Footprint[], aspect: number) {
  const portrait = aspect < 1,
    gap = 4,
    gutter = 19;
  const sorted = [...items].sort((a, b) => b.h - a.h || b.w - a.w || a.step.index - b.step.index);
  const group = [
    sorted.filter((e) => e.step.component.assembly === 'camera'),
    sorted.filter((e) => e.step.component.assembly !== 'camera'),
  ];
  const trays = group.map((set) => {
    const area = set.reduce((a, b) => a + (b.h + gap) * (b.w + gap), 0);
    const mid = Math.sqrt(area * aspect * (portrait ? 2 : 0.5));
    const result = [];
    for (let i = 0; i <= 36; i++) result.push(shelves(set, mid * (0.66 + i * 0.027), gap));
    return result;
  });
  let chosen = { a: trays[0][0], b: trays[1][0], w: 0, h: 0, score: Infinity };
  for (const a of trays[0])
    for (const b of trays[1]) {
      const w = portrait ? Math.max(a.w, b.w) : a.w + b.w + gutter;
      const h = portrait ? a.h + b.h + gutter : Math.max(a.h, b.h);
      const score =
        Math.max(w / aspect, h) +
        0.13 * Math.abs(w / aspect - h) +
        0.14 * (portrait ? Math.abs(a.w - b.w) : Math.abs(a.h - b.h));
      if (score < chosen.score) chosen = { a, b, w, h, score };
    }
  const { w, h, a, b } = chosen;
  arrange(a, -w / 2, h / 2, portrait ? w : a.w, portrait ? a.h : h, gap);
  arrange(
    b,
    portrait ? -w / 2 : w / 2 - b.w,
    portrait ? -h / 2 + b.h : h / 2,
    portrait ? w : b.w,
    portrait ? b.h : h,
    gap,
  );
  return { w, h };
}

// Directions are computed from the active lens geometry, including an adapter.
export function stageRotation(yaw: number, pitch: number, roll: number) {
  return new T.Quaternion().setFromEuler(new T.Euler(pitch * DEG, -yaw * DEG, -roll * DEG, 'ZXY'));
}
