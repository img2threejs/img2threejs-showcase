import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { ExtrudeGeometry } from '../src/extrude-r169.ts';

const outline = (points) => points.map(([x, y]) => new THREE.Vector2(x, y));
const options = { depth: 1, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 1 };

/** Edges that do not border a second triangle, so a closed solid has none. */
function openEdges({ attributes: { position } }) {
  const edges = new Map();
  const corner = (i) => [position.getX(i), position.getY(i), position.getZ(i)].map((v) => v.toFixed(5)).join();
  for (let i = 0; i < position.count; i += 3) {
    for (let j = 0; j < 3; j += 1) {
      const [a, b] = [corner(i + j), corner(i + (j + 1) % 3)];
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      edges.set(key, (edges.get(key) ?? 0) + (a < b ? 1 : -1));
    }
  }
  return [...edges.values()].filter(Boolean).length;
}

test('a bar thinner than its inset bevel still has both caps filled', () => {
  const bar = new THREE.Shape(outline([[0.02, 0], [0.98, 0], [1, 0.02], [1, 0.03], [0.98, 0.05], [0.02, 0.05], [0, 0.03], [0, 0.02]]));
  assert.equal(openEdges(new ExtrudeGeometry(bar, { ...options, bevelOffset: -0.05 })), 0);
});

test('a hole drawn in the direction of its shape keeps its bevel side', () => {
  const plate = new THREE.Shape(outline([[0, 0], [0, 4], [4, 4], [4, 0]]));
  plate.holes.push(new THREE.Path(outline([[1, 1], [1, 3], [3, 3], [3, 1]])));
  const { position } = new ExtrudeGeometry(plate, options).attributes;
  const inner = Array.from({ length: position.count }, (_, i) => position.getX(i)).filter((x) => x > 0.5 && x < 2);
  assert.ok(Math.abs(Math.max(...inner) - 1) < 1e-6 && Math.abs(Math.min(...inner) - 0.95) < 1e-6, `${Math.min(...inner)} to ${Math.max(...inner)}`);
});

test('the engine functions are back in place afterwards', () => {
  const before = [THREE.Shape.prototype.extractPoints, THREE.ShapeUtils.isClockWise, THREE.ShapeUtils.triangulateShape];
  assert.throws(() => new ExtrudeGeometry(new THREE.Shape(), { ...options, curveSegments: -1, get depth() { throw new Error('stop'); } }), /stop/);
  assert.deepEqual([THREE.Shape.prototype.extractPoints, THREE.ShapeUtils.isClockWise, THREE.ShapeUtils.triangulateShape], before);
});

test('earbud shell and three slabs retain their authored triangles and surface area', async (t) => {
  // Only the decal rasterization needs a DOM; all four geometries are built by the real model factory.
  const ignore = () => {};
  const context = new Proxy({ measureText: () => ({ width: 1 }) }, { get: (target, key) => target[key] ?? ignore });
  const oldDocument = globalThis.document;
  t.after(() => { globalThis.document = oldDocument; });
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  const { createSonyWf1000xm3Model } = await import('../src/demos/sony-wf1000xm3/createSonyWf1000xm3Model.ts');
  const model = createSonyWf1000xm3Model();
  const expected = [
    [9300, 15.94130314681436], // pierced shell
    [5816, 8.823319472582142], // well-floor slab
    [5816, 9.766139406629863], // outer lid
    [5816, 5.234232316497811], // inner lid
  ];
  const triangle = new THREE.Triangle();
  const metrics = [];
  model.traverse(({ geometry }) => {
    if (geometry?.type !== 'ExtrudeGeometry') return;
    const { position } = geometry.attributes;
    let area = 0;
    for (let i = 0; i < position.count; i += 3) {
      triangle.setFromAttributeAndIndices(position, i, i + 1, i + 2);
      area += triangle.getArea();
    }
    metrics.push([position.count / 3, area]);
  });
  assert.equal(metrics.length, expected.length);
  for (let i = 0; i < expected.length; i++) {
    assert.equal(metrics[i][0], expected[i][0], 'bevel triangles, part ' + i);
    assert.ok(Math.abs(metrics[i][1] - expected[i][1]) < 1e-6, 'bevel area, part ' + i + ': ' + metrics[i][1]);
  }
});
