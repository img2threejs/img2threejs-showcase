// SPDX-License-Identifier: Apache-2.0
// Triangle crossing witness adapted from core forge/tests/test_detail_radio.py (see the port notice).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { Box3, BufferGeometry, DoubleSide, InstancedMesh, Matrix4, Mesh, Ray, Vector3 } from 'three';
import type { Object3D } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { createPocketRadioModel, placePocketRadio } from '../../src/demos/pocket-radio/createPocketRadioModel';
import { parts, tunerFlutes } from '../../src/demos/pocket-radio/radioParts';

const noop = () => {};
const context = new Proxy({
  measureText: () => ({ width: 1 }),
  createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
}, { get: (target, key) => Reflect.get(target, key) ?? noop });
Object.defineProperty(globalThis, 'document', { value: { createElement: () => ({ getContext: () => context }) } });

const evidence = process.env.EVIDENCE;
const mutationPath = evidence && join(evidence, 'model-mutation');
const mutation = mutationPath && existsSync(mutationPath) ? readFileSync(mutationPath, 'utf8').trim() : '';
const sheetName = 'Champagne sheet with round through-bores';
const clothName = 'Recessed dark woven backing';
const plateName = 'Enamel scale plate';
const revealName = 'Recessed bezel reveal';
const named = (root: Object3D, name: string) => {
  const item = root.getObjectByName(name);
  assert.ok(item, `missing ${name}`);
  return item;
};
const mesh = (root: Object3D, name: string): Mesh => {
  const item = named(root, name);
  assert.ok(item instanceof Mesh, `expected mesh ${name}`);
  return item;
};
const near = (actual: number, expected: number, eps: number, label: string) => {
  assert.ok(Math.abs(actual - expected) <= eps, `${label}: got ${actual}, expected ${expected} ± ${eps}`);
};
const fingerprint = (geo: BufferGeometry) => {
  const h = createHash('sha256');
  for (const attr of [geo.getAttribute('position'), geo.index]) if (attr) {
    h.update(new Uint8Array(attr.array.buffer, attr.array.byteOffset, attr.array.byteLength));
  }
  return h.digest('hex');
};

function raycast(root: Object3D, sources: Mesh[]) {
  const entries = sources.map(item => ({
    item,
    geometry: new MeshBVH(item.geometry, { indirect: true }),
    matrices: Array.from({ length: item instanceof InstancedMesh ? item.count : 1 }, (_, i) => {
      const matrix = new Matrix4();
      if (item instanceof InstancedMesh) item.getMatrixAt(i, matrix);
      return matrix.premultiply(item.matrixWorld).premultiply(root.matrixWorld.clone().invert());
    }).map(matrix => ({ matrix, inverse: matrix.clone().invert() })),
  }));
  const local = new Ray(), origin = new Ray(), point = new Vector3();
  return (x: number, y: number, z: number, sign = -1) => {
    origin.origin.set(x, y, z);
    origin.direction.set(0, 0, sign);
    let distance = Infinity, first: Mesh | undefined;
    for (const { item, geometry, matrices } of entries) for (const { matrix, inverse } of matrices) {
      local.copy(origin).applyMatrix4(inverse);
      const hit = geometry.raycastFirst(local, DoubleSide);
      if (!hit) continue;
      const d = point.copy(hit.point).applyMatrix4(matrix).distanceTo(origin.origin);
      if (d < distance) { distance = d; first = item; }
    }
    return first && { first, distance };
  };
}

function axialRings(geometry: BufferGeometry, z: number, finish: number, radius: number) {
  const position = geometry.getAttribute('position');
  const colors = geometry.getAttribute('color').array;
  const index = geometry.getIndex()!;
  const edges = new Map<number, Set<number>>();
  for (let i = 0; i < index.count; i += 3) for (let j = 0; j < 3; j++) {
    const a = index.getX(i + j), b = index.getX(i + (j + 1) % 3);
    if (Math.abs(position.getZ(a) - z) > 0.000002 || Math.abs(position.getZ(b) - z) > 0.000002
      || colors[a * 3] !== finish || colors[b * 3] !== finish) continue;
    if (!edges.has(a)) edges.set(a, new Set());
    if (!edges.has(b)) edges.set(b, new Set());
    edges.get(a)!.add(b);
    edges.get(b)!.add(a);
  }
  const centers: number[][] = [];
  for (const v of edges.keys()) {
    const pending = [v], loop = [];
    while (pending.length) {
      const a = pending.pop()!;
      const neighbors = edges.get(a);
      if (!neighbors) continue;
      assert.equal(neighbors.size, 2, 'bore loop vertex degree');
      loop.push(a);
      edges.delete(a);
      pending.push(...neighbors);
    }
    assert.equal(loop.length, 12, 'punch faces per loop');
    const x = loop.reduce((sum, i) => sum + position.getX(i), 0) / 12;
    const y = loop.reduce((sum, i) => sum + position.getY(i), 0) / 12;
    for (const i of loop) near(Math.hypot(position.getX(i) - x, position.getY(i) - y), radius, 0.000006, 'punch radius');
    centers.push([x, y]);
  }
  return centers;
}

type Triangle = [Vector3, Vector3, Vector3] & { box: Box3 };
function triangles(mesh: Mesh): Triangle[] {
  const p = mesh.geometry.getAttribute('position'), index = mesh.geometry.index;
  const out: Triangle[] = [];
  const matrix = new Matrix4();
  for (let k = 0; k < (mesh instanceof InstancedMesh ? mesh.count : 1); k++) {
    if (mesh instanceof InstancedMesh) {
      mesh.getMatrixAt(k, matrix);
      matrix.premultiply(mesh.matrixWorld);
    } else matrix.copy(mesh.matrixWorld);
    for (let i = 0; i < (index?.count ?? p.count); i += 3) {
      const points = [0, 1, 2].map(j => new Vector3().fromBufferAttribute(p, index?.getX(i + j) ?? i + j).applyMatrix4(matrix));
      out.push(Object.assign(points, { box: new Box3().setFromPoints(points) }) as Triangle);
    }
  }
  return out;
}

const eps = 2e-6, ray = new Ray(), hit = new Vector3(), dir = new Vector3(), off = new Vector3();
function pierces(a: Triangle, b: Triangle) {
  for (let i = 0; i < 3; i++) {
    const length = dir.subVectors(a[(i + 1) % 3], a[i]).length();
    if (length < eps || !ray.set(a[i], dir.normalize()).intersectTriangle(...b, false, hit)) continue;
    const s = hit.distanceTo(a[i]);
    if (s > eps && s < length - eps && b.every((c, j) => {
      dir.subVectors(b[(j + 1) % 3], c).normalize();
      off.subVectors(hit, c);
      return off.addScaledVector(dir, -off.dot(dir)).length() >= eps;
    })) return true;
  }
  return false;
}

function crossings(layer: Triangle[], part: Triangle[]) {
  const cells = new Map<number, number[]>(), bound = new Box3();
  const span = (box: Box3, visit: (cell: number) => void) => {
    for (let x = Math.floor(box.min.x); x <= Math.floor(box.max.x); x++)
      for (let y = Math.floor(box.min.y); y <= Math.floor(box.max.y); y++) visit(x * 4096 + y);
  };
  part.forEach((t, k) => {
    bound.union(t.box);
    span(t.box, cell => (cells.get(cell) ?? cells.set(cell, []).get(cell)!).push(k));
  });
  let count = 0;
  const seen = new Set<number>();
  for (const t of layer) {
    if (!t.box.intersectsBox(bound)) continue;
    seen.clear();
    span(t.box, cell => {
      for (const k of cells.get(cell) ?? []) {
        if (seen.has(k)) continue;
        seen.add(k);
        const u = part[k];
        if (u.box.intersectsBox(t.box) && (pierces(t, u) || pierces(u, t))) count++;
      }
    });
  }
  return count;
}

const cases: Record<string, () => void | Promise<void>> = {
  'datum and seats': async () => {
    const { root } = createPocketRadioModel(mutation === 'stale count' ? 28 : 40);
    assert.deepEqual(root.userData.scaleReference, {
      name: 'unflared upper cabinet mold datum (X -70..70)', units: 140, MM_PER_UNIT: null,
    });
    const native = createPocketRadioModel(28);
    const knobs = [root, native.root].map(r => mesh(r, 'Tuner-flutes') as InstancedMesh);
    assert.deepEqual(knobs.map(k => k.count), [40, 28], 'distinct flute counts');
    assert.notEqual(...[root, native.root].map(r => fingerprint(mesh(r, 'Scalloped tuner wall and face roll').geometry)) as [string, string]);
    for (const key of [sheetName, plateName, revealName, 'Grille front perimeter', 'Open rear louvre bank']) {
      assert.equal(fingerprint(mesh(root, key).geometry), fingerprint(mesh(native.root, key).geometry), key);
    }
    assert.equal(fingerprint(mesh(named(root, 'Enamel cabinet'), 'Rolled edge').geometry),
      fingerprint(mesh(named(native.root, 'Enamel cabinet'), 'Rolled edge').geometry));
    assert.equal(fingerprint(mesh(named(root, 'Crowned upper fascia'), 'Face').geometry),
      fingerprint(mesh(named(native.root, 'Crowned upper fascia'), 'Face').geometry));
    for (const count of [28, 40]) {
      if (!evidence) throw new Error('EVIDENCE must contain the pinned Python-generated radio-parts descriptors');
      const descriptor = readFileSync(join(evidence, 'upstream', `radio-parts-${count}.mjs`), 'utf8').trim();
      const pinned = JSON.parse(descriptor.slice('export default '.length, -1));
      const compare = (a: unknown, b: unknown): void => {
        if (typeof a === 'number') { near(a, b as number, 1e-10, 'core recipe coordinate'); return; }
        if (a && b && typeof a === 'object' && typeof b === 'object') {
          for (const [key, value] of Object.entries(a)) compare(value, (b as Record<string, unknown>)[key]);
          return;
        }
        assert.equal(a, b);
      };
      compare({ ...parts, tuner: { ...parts.tuner, flutes: tunerFlutes(count) } }, pinned);
    }
    const rear = named(root, 'Inferred rear assembly');
    root.updateMatrixWorld(true);
    const bank = mesh(rear, 'Open rear louvre bank');
    const probeVents = raycast(rear, [bank]);
    for (const x of [-27, 27]) for (const y of [9.35, 14.45, 19.55, 24.65, 29.75]) {
      assert.equal(probeVents(x, y, 21), undefined, 'rear vent is really cut');
      assert.equal(probeVents(x, y + 1.1, 21)?.first, bank, 'solid web borders vent');
    }
    const ring = mesh(rear, 'Turned nickel jack surround'), cup = mesh(rear, 'Inset socket cup');
    const socket = raycast(rear, [ring, cup]);
    assert.equal(socket(59.1, -15.4, 22)?.first, cup);
    const lip = socket(61.8, -15.4, 22);
    assert.equal(lip?.first, ring);
    assert.ok(lip.distance < socket(59.1, -15.4, 22)!.distance);
    const shell = mesh(named(root, 'Enamel cabinet'), 'Rolled edge').geometry.getAttribute('position');
    assert.ok(new Set(Array.from(shell.array).filter((_, i) => i % 3 === 2)).size >= 12, 'rolled cabinet profile has depth');
    placePocketRadio(root);
    root.updateMatrixWorld(true);
    const shoes = [named(root, 'Left rubber shoe'), named(root, 'Right rubber shoe')];
    const [left, right] = shoes.map(o => new Box3().setFromObject(o, true));
    assert.ok(left.max.x < right.min.x, 'shoe contact patches are disjoint');
    for (const [i, bounds] of [left, right].entries()) {
      near(bounds.min.y, 0, 0.001, `${shoes[i].name} foot level`);
      let area = 0;
      shoes[i].traverse(o => {
        if (!(o instanceof Mesh)) return;
        for (const [a, b, c] of triangles(o)) if (Math.max(Math.abs(a.y), Math.abs(b.y), Math.abs(c.y)) <= 0.001) {
          area += dir.subVectors(b, a).cross(off.subVectors(c, a)).length() / 2;
        }
      });
      assert.ok(area >= 0.03, `${shoes[i].name}: ${area} square world units of footing`);
    }
    near(new Box3().setFromObject(root, true).min.y, 0, 0.001, 'no lower mesh');
  },
  'axial bores': () => {
    const { root } = createPocketRadioModel();
    const screen = mesh(root, sheetName);
    const front = 19.4, rear = front - 0.43;
    const mouths = axialRings(screen.geometry, front, 221, 0.568);
    const throats = axialRings(screen.geometry, front - 0.14, 67, 0.445);
    const exits = axialRings(screen.geometry, rear, 57, 0.445);
    assert.deepEqual([mouths.length, throats.length, exits.length], [2268, 2268, 2268]);
    for (const loop of [throats, exits]) loop.forEach(([x, y], i) => {
      near(x, mouths[i][0], 0.000004, 'aligned bore centre x');
      near(y, mouths[i][1], 0.000004, 'aligned bore centre y');
    });
    root.updateMatrixWorld(true);
    const cloth = mesh(root, clothName);
    const eligible: Mesh[] = [];
    cloth.parent!.traverse(o => { if (o instanceof Mesh) eligible.push(o); });
    if (mutation !== 'remove trim') for (const n of ['Recessed analog dial', 'Concentric tuning assembly']) {
      named(root, n).traverse(o => {
        if (o instanceof Mesh && !Array.isArray(o.material) && !o.material.transparent && o.material.alphaTest === 0) eligible.push(o);
      });
    }
    const sheet = raycast(root, [screen]), assembly = raycast(root, eligible);
    const firstHits: Record<string, number> = {};
    let isolatedClear = 0;
    for (const [x, y] of mouths) {
      if (!sheet(x, y, 27) && !sheet(x, y, 18, 1)) isolatedClear++;
      const first = assembly(x, y, 27)?.first.name ?? '<no hit>';
      firstHits[first] = (firstHits[first] ?? 0) + 1;
    }
    assert.equal(isolatedClear, 2268, 'isolated sheet through-rays');
    console.log('first-hit histogram', firstHits);
    assert.equal(firstHits[clothName], 2204, 'original trim occultation preserves 64 blocked centres');
    assert.ok(Object.keys(firstHits).every(n => [clothName,
      'Oxidized brass bezel return', 'Burnished brass bezel rim', revealName,
      'Scalloped tuner wall and face roll', 'Dished tuner face surround', 'Fixed stepped annular collar',
      'Tuner skirt underside with axle clearance', 'Tuner-flutes',
    ].includes(n)), 'unexpected first hit');
    const [x, y] = mouths[0];
    near(sheet(x + 0.75, y, 22)!.distance, 22 - front, 0.000002, 'solid mouth web');
    near(sheet(x + 0.75, y, 17, 1)!.distance, rear - 17, 0.000002, 'solid exit web');
  },
  'contact pairs': () => {
    const { root, pointer, setDetail } = createPocketRadioModel();
    root.updateMatrixWorld(true);
    const face = mesh(root, plateName), reveal = mesh(root, revealName);
    const pairs = crossings(triangles(face), triangles(reveal));
    assert.equal(pairs, 0, 'scale plate / reveal open-interior triangle crossings');
    const seat = named(root, 'Dark enamel scale support');
    const faceBox = new Box3().setFromObject(face, true), seatBox = new Box3().setFromObject(seat, true);
    near(faceBox.min.z - seatBox.max.z, 0, 0.02, 'axial plate support gap');
    assert.ok(seatBox.min.x > faceBox.min.x && seatBox.max.x < faceBox.max.x, 'seat contained within scale');
    const p = face.geometry.getAttribute('position'), r = reveal.geometry.getAttribute('position');
    const p0 = new Vector3(), r0 = new Vector3();
    let minimum = Infinity;
    const ring = parts.dial.opening.points.length;
    // Intersect each real reveal segment with the back/front planes of the scale,
    // then find the closest section-line segment to each extruded scale vertex.
    for (let j = 0; j < p.count; j++) {
      p0.fromBufferAttribute(p, j).add(face.position);
      const z = Math.max(p0.z, r.getZ(2 * ring));
      for (let k = 0; k < ring; k++) {
        const a = k + 2 * ring, b = (k + 1) % ring + 2 * ring;
        const t = (z - r.getZ(a)) / (r.getZ(a - ring) - r.getZ(a));
        const ax = r.getX(a) + t * (r.getX(a - ring) - r.getX(a));
        const ay = r.getY(a) + t * (r.getY(a - ring) - r.getY(a));
        const bx = r.getX(b) + t * (r.getX(b - ring) - r.getX(b));
        const by = r.getY(b) + t * (r.getY(b - ring) - r.getY(b));
        const dx = bx - ax, dy = by - ay;
        const u = Math.max(0, Math.min(1, ((p0.x - ax) * dx + (p0.y - ay) * dy) / (dx * dx + dy * dy)));
        minimum = Math.min(minimum, r0.set(ax + dx * u, ay + dy * u, p0.z).distanceTo(p0));
      }
    }
    assert.ok(minimum >= 0.05 && minimum <= 0.15, `local reveal clearance ${minimum} outside 0.05..0.15`);
    const print = mesh(root, 'Individually placed dial scale and numerals');
    near(print.getWorldPosition(new Vector3()).z - faceBox.max.z, 0.008, 0.000002, 'print offset');
    const trim: Mesh[] = [];
    for (const n of ['Recessed analog dial', 'Concentric tuning assembly'])
      named(root, n).traverse(o => { if (o instanceof Mesh) trim.push(o); });
    const clashes: Record<string, number> = {};
    for (const layer of [mesh(root, sheetName), mesh(root, clothName)]) {
      const own = triangles(layer);
      for (const part of trim) {
        const n = crossings(own, triangles(part));
        if (n) clashes[`${layer.name} / ${part.name}`] = n;
      }
    }
    assert.deepEqual(clashes, {});
    const glass: Triangle[] = [];
    named(root, 'Recessed smoked glass').traverse(o => { if (o instanceof Mesh) glass.push(...triangles(o)); });
    const plate = triangles(face);
    for (let i = 0; i <= 8; i++) {
      setDetail(i / 8);
      root.updateMatrixWorld(true);
      pointer.traverse(o => { if (o instanceof Mesh) {
        const t = triangles(o);
        assert.equal(crossings(t, glass), 0, `glass at ${i}/8`);
        assert.equal(crossings(t, plate), 0, `scale at ${i}/8`);
      } });
    }
    const radial = (part: Mesh) => {
      const pos = part.geometry.getAttribute('position');
      const radii = Array.from({ length: pos.count }, (_, i) => Math.hypot(pos.getX(i), pos.getZ(i)));
      return [Math.min(...radii), Math.max(...radii)];
    };
    const [spindleInner, spindleOuter] = radial(mesh(root, 'Hollow concentric moving spindle'));
    const [collarInner] = radial(mesh(root, 'Fixed stepped annular collar'));
    assert.ok(collarInner - spindleOuter > 0.25);
    assert.ok(spindleInner - 3 > 0.12);
    console.log({ crossings: pairs, revealClearance: minimum, seatGap: faceBox.min.z - seatBox.max.z,
      collarClearance: collarInner - spindleOuter, axleClearance: spindleInner - 3 });
  },
  'tune sweep': () => {
    const { root, knob, pointer, setDetail } = createPocketRadioModel();
    root.updateMatrixWorld(true);
    const fixed = ['Enamel cabinet', 'Fixed stepped annular collar', plateName, 'Recessed smoked glass'].map(n => named(root, n));
    const initial = fixed.map(o => o.matrixWorld.toArray());
    const rest = [knob, pointer].map(o => o.matrixWorld.toArray());
    const needle = mesh(pointer, 'Tapered gold traveling needle');
    const positions = needle.geometry.getAttribute('position');
    let tip = new Vector3(0, -Infinity, 0);
    for (let i = 0; i < positions.count; i++) if (positions.getY(i) > tip.y) tip = new Vector3().fromBufferAttribute(positions, i);
    for (const t of [0, .25, .5, .75, 1, .75, .5, .25, 0]) {
      const before = pointer.rotation.z;
      setDetail(t);
      if (mutation === 'decouple') pointer.rotation.z = before;
      root.updateMatrixWorld(true);
      const radians = (51 - 104 * t) * Math.PI / 180;
      near(knob.rotation.z, radians, 1e-6, `knob at ${t}`);
      near(pointer.rotation.z, radians, 1e-6, `needle at ${t}`);
      const world = needle.localToWorld(tip.clone());
      const tick = pointer.parent!.localToWorld(new Vector3(-Math.sin(radians) * 15.25, pointer.position.y + Math.cos(radians) * 15.25, world.z));
      near(world.distanceTo(tick), 0, 0.05, 'pointer versus corresponding outer tick');
      assert.deepEqual(fixed.map(o => o.matrixWorld.toArray()), initial);
    }
    for (const bad of [NaN, Infinity, -0.001, 1.001]) {
      assert.throws(() => setDetail(bad), RangeError);
      root.updateMatrixWorld(true);
      assert.deepEqual([knob, pointer].map(o => o.matrixWorld.toArray()), rest);
    }
  },
};

const selected = process.env.RADIO_CASE;
assert.ok(selected && Object.hasOwn(cases, selected), `Unknown RADIO_CASE ${selected}`);
test(selected, cases[selected]);
