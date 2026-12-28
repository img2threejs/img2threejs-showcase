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
