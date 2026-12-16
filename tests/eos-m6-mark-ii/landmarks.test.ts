import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { Box3, Mesh, Vector3, type Object3D } from 'three';
import { createEosM6MarkIIModel, MM_TO_VIEWER } from '../../src/demos/eos-m6-mark-ii/createEosM6MarkIIModel';

type Triple = [number, number, number];
type View = { direction: Triple; target: Triple; pixelsPerMm: number;
  landmarks: { part: string; index: number; point: Triple; pixel: [number, number] }[] };
type Selector = { method: string; mesh?: string; meshes?: string[]; side?: number; child?: string;
  ocular?: string; primary?: string; alternate?: string };
type Shift = { name: string; mm: number; parts: string[]; index?: number };

const EPS = 1e-5; // Float32 mesh-coordinate comparison, not an image tolerance.
const hash = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const bounds = (points: Vector3[]) => new Box3().setFromPoints(points);
const center = (points: Vector3[]) => bounds(points).getCenter(new Vector3());
const close = (a: number, b: number) => Math.abs(a - b) <= EPS;

function named(root: Object3D, name: string): Object3D {
  const item = root.getObjectByName(name);
  assert.ok(item, `missing named component: ${name}`);
  return item;
}

function vertices(node: Object3D): Vector3[] {
  assert.ok(node instanceof Mesh, `${node.name} must be a mesh`);
  const positions = node.geometry.getAttribute('position');
  assert.ok(positions?.count > 0, `${node.name} has vertices`);
  return Array.from({ length: positions.count }, (_, i) => new Vector3().fromBufferAttribute(positions, i));
}

function support(points: Vector3[], score: (point: Vector3) => number): Vector3[] {
  assert.ok(points.length > 0, 'nonempty geometric surface');
  let max = -Infinity;
  for (const point of points) max = Math.max(max, score(point));
  assert.ok(Number.isFinite(max), 'finite support');
  return points.filter((point) => close(score(point), max));
}

function corner(points: Vector3[], sx: number, sy: number, rule: string) {
  if (rule === 'virtual') {
    const { min, max } = bounds(points);
    return new Vector3(sx < 0 ? min.x : max.x, sy < 0 ? min.y : max.y, min.z);
  }
  assert.equal(rule, 'diagonal');
  return center(support(points, ({ x, y }) => sx * x + sy * y));
}

function measure(root: Object3D, spec: Selector, index: number, alternate: boolean): Vector3 {
  const point = (node: Object3D, local: Vector3) => node.localToWorld(local).multiplyScalar(1 / MM_TO_VIEWER);
  if (spec.method === 'centers') {
    const mesh = named(root, spec.meshes![index]!);
    return point(mesh, center(vertices(mesh)));
  }
  if (spec.method === 'dial-centers') {
    const face = named(named(root, spec.meshes![index]!), spec.child!);
    return point(face, center(support(vertices(face), ({ y }) => y)));
  }
  const mesh = named(root, spec.mesh!);
  const local = vertices(mesh);
  const rule = (alternate ? spec.alternate : spec.primary) ?? 'diagonal';
  switch (spec.method) {
    case 'cap-corners': {
      const face = support(local, ({ z }) => spec.side! * z);
      return point(mesh, corner(face, index === 0 || index === 3 ? -1 : 1, index < 2 ? 1 : -1, rule));
    }
    case 'lens-rim': {
      // Lathe +Y is mounted along the camera's +Z; local -Z maps to camera +Y.
      const front = support(local, ({ y }) => y);
      if (index === 0) return point(mesh, center(front));
      const score = [null, ({ z }: Vector3) => -z, ({ x }: Vector3) => x,
        ({ z }: Vector3) => z, ({ x }: Vector3) => -x][index]!;
      return point(mesh, center(support(front, score)));
    }
    case 'finder': {
      if (index <= 1) return point(mesh, corner(support(local, ({ z }) => z), index === 0 ? -1 : 1, -1, rule));
      if (index === 2) return point(mesh, center(support(local, ({ y }) => y)));
      const ocular = named(root, spec.ocular!);
      const [seal] = ocular.children.filter((node) => node instanceof Mesh && node.name === '');
      assert.ok(seal, 'finder eyecup has a seal mesh');
      const cap = support(vertices(seal), ({ z }) => -z);
      const lateral = support(cap, ({ x }) => index === 3 ? -x : x);
      const p = center(lateral);
      p.y = center(cap).y;
      assert.ok(lateral.some(({ y }) => y <= p.y + EPS) && lateral.some(({ y }) => y >= p.y - EPS),
        'eyecup side reaches its rear cap mid-height');
      return point(seal, p);
    }
    case 'grip': {
      const p = center(support(local, ({ y }) => y));
      p.z = center(local).z;
      return point(mesh, p);
    }
    default: throw new Error(`unknown landmark selector: ${spec.method}`);
  }
}

function project(p: Vector3, view: View, { width, height }: { width: number; height: number }, misframe: boolean) {
  const n = new Vector3(...view.direction).normalize();
  const right = new Vector3(0, n.y === 1 ? 0 : 1, n.y === 1 ? -1 : 0).cross(n).normalize();
  const up = n.clone().cross(right);
  const q = p.clone().sub(new Vector3(...view.target));
  return [width / 2 + view.pixelsPerMm * right.dot(q) - (misframe ? width / 10 : 0),
    height / 2 - view.pixelsPerMm * up.dot(q)] as const;
}

test('Model: approved seven-view named landmark fidelity', async (t) => {
  const { EOS_TARGET_DIR, EOS_CORRESPONDENCE, EOS_CORRESPONDENCE_SHA256, EOS_NEGATIVE_CONTROL } = process.env;
  assert.ok(EOS_TARGET_DIR && EOS_CORRESPONDENCE && EOS_CORRESPONDENCE_SHA256,
    'supply the approved external target and frozen correspondence digest');
  const mappingBytes = await readFile(EOS_CORRESPONDENCE);
  assert.equal(hash(mappingBytes), EOS_CORRESPONDENCE_SHA256, 'correspondence must be frozen before measuring');
  const mapping = JSON.parse(mappingBytes.toString()) as { schema: number; target: string;
    sets: Record<string, Selector>; controls: Record<string, Shift> };
  assert.equal(mapping.schema, 1);
  const targetBytes = await readFile(path.join(EOS_TARGET_DIR, 'landmarks.json'));
  assert.equal(hash(targetBytes), mapping.target, 'target must match the approved frozen bytes');
  const target = JSON.parse(targetBytes.toString()) as { neutral: boolean; image: { width: number; height: number };
    views: Record<string, View>; targetLevels: { maxLandmarkErrorImageDiagonal: number } };
  assert.equal(target.neutral, true);
  const { image, views } = target;
  assert.equal(Object.keys(views).length, 7);
  const diagonal = Math.hypot(image.width, image.height);
  const limit = .02;
  assert.equal(target.targetLevels.maxLandmarkErrorImageDiagonal, limit);
  const nominal = createEosM6MarkIIModel();
  assert.equal(named(nominal, 'Tilting LCD').rotation.x, 0, 'all views compare the neutral pose');
  nominal.updateMatrixWorld(true);
  const shift = EOS_NEGATIVE_CONTROL ? mapping.controls[EOS_NEGATIVE_CONTROL] : undefined;
  const misframe = EOS_NEGATIVE_CONTROL === 'fidelity';
  assert.ok(!EOS_NEGATIVE_CONTROL || shift || misframe, 'unknown fidelity negative control');
  const model = shift ? createEosM6MarkIIModel() : nominal;
  if (shift) {
    named(model, shift.name).position.x += shift.mm;
    model.updateMatrixWorld(true);
  }
  const cache = new Map<string, [Vector3, Vector3, Vector3]>();
  const rows = Object.entries(views).flatMap(([viewId, view]) => {
    const seen = new Set<string>();
    return view.landmarks.map(({ part, index, point, pixel }) => {
      const key = `${part}[${index}]`;
      assert.ok(!seen.has(key), `one ${key} observation in ${viewId}`);
      seen.add(key);
      const projectedTarget = project(new Vector3(...point), view, image, false);
      assert.ok(projectedTarget.every((v, i) => Math.abs(v - pixel[i]!) <= .005001), `unchanged camera convention: ${viewId}/${key}`);
      const selector = mapping.sets[part]!;
      assert.ok(selector, `missing named correspondence for ${part}`);
      let points = cache.get(key);
      if (!points) {
        const before = measure(nominal, selector, index, false);
        points = [shift ? measure(model, selector, index, false) : before, measure(nominal, selector, index, true), before];
        cache.set(key, points);
      }
      const [primary, alternate, original] = points;
      const actual = project(primary, view, image, misframe && viewId === 'front');
      const error = ([x, y]: readonly [number, number]) => Math.hypot(x - pixel[0], y - pixel[1]) / diagonal;
      const refError = error(project(original, view, image, false));
      return { viewId, part, index, key, pixel, actual, mm: primary.toArray(), error: error(actual),
        alternateMM: alternate.toArray(), alternateError: error(project(alternate, view, image, false)), refError };
    });
  });
  assert.equal(rows.length, 80, 'all approved observations must be measured');
  assert.equal(cache.size, 27, 'all named points must be measured');
  for (const row of rows) t.diagnostic(JSON.stringify(row));
  const exceeds = (row: (typeof rows)[number]) => row.error > limit;
  const failures = rows.filter(exceeds);
  if (shift || misframe) {
    const relevant = rows.filter(({ part, index, viewId }) => shift
      ? shift.parts.includes(part) && (shift.index === undefined || shift.index === index) : viewId === 'front');
    assert.ok(relevant.length > 0, 'negative control exercises a named landmark on its own component');
    const newlyFailing = relevant.filter((row) => row.refError <= limit && exceeds(row));
    assert.ok(newlyFailing.length > 0, 'negative control must push an otherwise passing associated point over 2%');
    assert.equal(newlyFailing.length, 0,
      `named landmark exceeds 2% after ${shift ? `${shift.mm} mm ${shift.name} shift` : 'front camera misframe'}: ${newlyFailing.map(({ viewId, key }) => `${viewId}/${key}`).join(', ')}`);
  }
  assert.deepEqual(failures.map(({ viewId, key, error }) => [viewId, key, (error * 100).toFixed(3)]), [],
    'named landmarks must each be within 2% of image diagonal (alternate diagnostics do not choose the best fit)');
});
