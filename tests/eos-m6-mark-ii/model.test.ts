import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, BoxGeometry, Euler, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Raycaster, Vector3, type Object3D } from 'three';
import { createEosM6MarkIIModel, MM_TO_VIEWER } from '../../src/demos/eos-m6-mark-ii/createEosM6MarkIIModel';
import { LCD_SWEEP } from '../../src/demos/eos-m6-mark-ii/tilt';

const mode = process.env.EOS_NEGATIVE_CONTROL;
const stages = [0, .25, .50, .75, 1];
const mm = 1 / MM_TO_VIEWER;
const tolerance = 1.5;

function object(root: Object3D, name: string): Object3D {
  const node = root.getObjectByName(name);
  assert.ok(node, `missing editable ${name}`);
  return node;
}

function box(node: Object3D): Box3 {
  node.updateWorldMatrix(true, true);
  return new Box3().setFromObject(node, true);
}

function near(actual: number, expected: number, epsilon: number, desc: string): void {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${desc}: ${actual}, expected ${expected} ± ${epsilon}`);
}

function sampleDimensions(node: Object3D): Vector3 {
  return box(node).getSize(new Vector3()).multiplyScalar(mm);
}

function localOrigin(node: Object3D): Vector3 {
  return node.getWorldPosition(new Vector3()).multiplyScalar(mm);
}

function values(root: Object3D): Map<Object3D, number[]> {
  root.updateMatrixWorld(true);
  const matrices = new Map<Object3D, number[]>();
  root.traverse((o) => matrices.set(o, [...o.matrixWorld.elements]));
  return matrices;
}

function sameMatrices(rest: Map<Object3D, number[]>, actual: Map<Object3D, number[]>): void {
  for (const [node, initial] of rest) actual.get(node)!.forEach((value, i) => near(value, initial[i], 1e-6, node.name));
}

test('Model: metric landmarks', () => {
  const root = createEosM6MarkIIModel();
  const body = object(root, 'Camera body');
  const grip = object(body, 'Wrapped hand grip');
  if (mode === 'metric') grip.position.x += 88;
  assert.ok(box(grip).max.x < 0, 'grip stays on the operator’s right');
  const bodyMM = sampleDimensions(body);
  [119.6, 70, 49.2].forEach((expected, i) => near(bodyMM.getComponent(i), expected, tolerance, 'body envelope'));
  const zoom = object(root, 'EF-M 15–45 zoom');
  const lensMM = sampleDimensions(zoom);
  near(Math.max(lensMM.x, lensMM.y), 60.9, tolerance, 'compact diameter');
  near(lensMM.z, 44.5, tolerance, 'compact length');
  near((box(zoom).min.z - object(body, 'EF-M mounting flange').getWorldPosition(new Vector3()).z) * mm, 0, .5, 'mount plane');
  const mountBase = localOrigin(object(body, 'EF-M mounting flange'));
  const lensBase = localOrigin(zoom);
  assert.ok(Math.hypot(mountBase.x - lensBase.x, mountBase.y - lensBase.y) <= .5, 'coaxial lens and mount');
  const {x,y} = sampleDimensions(object(body, 'Active LCD cover glass'));
  near(Math.hypot(x,y), 76.2, tolerance, 'active diagonal');
  near(x / y, 1.5, .02, 'active aspect ratio');
  const hingeR = localOrigin(object(body, 'Right hinge barrel'));
  const hingeL = localOrigin(object(body, 'Left hinge barrel'));
  assert.ok(hingeL.x - hingeR.x > 40);
  near(hingeR.y, hingeL.y, .001, 'horizontal hinge');
  near(hingeR.z, hingeL.z, .001, 'coaxial hinge');
  const dialA = object(body, 'Mode dial');
  const dialB = object(body, 'Shutter and command dial');
  assert.ok(localOrigin(dialA).distanceTo(localOrigin(dialB)) > 20);
  assert.ok(box(dialA).max.y > box(dialB).max.y, 'faces occupy distinct deck levels');
  const finder = object(root, 'EVF-DC2 finder');
  assert.ok(box(finder).max.y > box(body).max.y + .25, 'finder rises above body');
  assert.ok(box(object(finder, 'Finder eyecup')).min.z < box(object(finder, 'Curved silver finder case')).min.z);
  const carrier = object(zoom, 'Stepped inner carrier') as Mesh;
  assert.ok(sampleDimensions(carrier).x < lensMM.x - 2, 'carrier is stepped inward');
  assert.ok(sampleDimensions(carrier).z > 3, 'carrier is not a disc');
  const lugs = [1,2,3].map((n) => box(object(zoom, `Hood lug ${n}`)).getCenter(new Vector3()));
  lugs.forEach((p, i) => assert.ok(p.distanceTo(lugs[(i+1)%3]) * mm > 40, 'distinct hood-lug positions'));
  assert.ok(box(object(zoom, 'Recessed coated front element')).max.z < box(object(zoom, 'Filter seat')).max.z - 2 * MM_TO_VIEWER);
});

test('Model: geometry budget', (t) => {
  const root = createEosM6MarkIIModel();
  const rubber = object(root, 'Wrapped hand grip') as Mesh;
  const deck = object(root, 'Bevelled top deck') as Mesh;
  assert.ok((deck.material as MeshStandardMaterial).metalness > .5);
  assert.ok((rubber.material as MeshStandardMaterial).roughness > .8);
  assert.ok((deck.material as MeshStandardMaterial).roughness + .25 < (rubber.material as MeshStandardMaterial).roughness);
  if (mode === 'budget') {
    const excess = new InstancedMesh(new BoxGeometry(), deck.material, 9_000);
    for (let i = 0; i < excess.count; i++) excess.setMatrixAt(i, new Matrix4());
    root.add(excess);
  }
  let triangles = 0;
  let drawCalls = 0;
  root.updateMatrixWorld(true);
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const g = node.geometry, p = g.getAttribute('position');
    const bounds = sampleDimensions(node).toArray();
    assert.ok(bounds.every((x) => Number.isFinite(x) && x > 0), `${node.name}: finite volumetric extents`);
    assert.ok(p.array.every(Number.isFinite), `${node.name}: finite vertices`);
    triangles += (g.index?.count ?? p.count) / 3 * (node instanceof InstancedMesh ? node.count : 1);
    drawCalls += Array.isArray(node.material) ? g.groups.length : 1;
  });
  assert.ok(triangles <= 100_000, `drawn triangle budget exceeded: ${triangles}`);
  assert.ok(drawCalls <= 160, `mesh draw budget exceeded: ${drawCalls}`);
  const side = new Raycaster(new Vector3(3,.12,-.15), new Vector3(-1,0,0));
  const back = new Raycaster(new Vector3(.18,-.07,-3), new Vector3(0,0,1));
  for (const ray of [side, back]) assert.ok(ray.intersectObject(root, true).length > 0, 'no open façade from side or back');
  t.diagnostic(JSON.stringify({ triangles, drawCalls }));
});

test('Model: hinge and reset', (t) => {
  const root = createEosM6MarkIIModel();
  const pivot = object(root, 'Tilting LCD');
  const finder = object(root, 'EVF-DC2 finder');
  const deck = object(root, 'Bevelled top deck');
  const eyecup = object(finder, 'Finder eyecup');
  const display = object(pivot, 'Active LCD cover glass');
  const hingeEnds = [object(root, 'Right hinge barrel'), object(root, 'Left hinge barrel')]
    .map((o) => pivot.worldToLocal(o.getWorldPosition(new Vector3())));
  const screenLinks = new Set<Object3D>();
  pivot.traverse((o) => screenLinks.add(o));
  const controller = root.userData.sculptRuntime.animationController;
  const tick = root.userData.tick as (dt: number) => void;
  const observerEvents: string[] = [];
  const unsubscribe = controller.subscribe((state: string) => observerEvents.push(state));
  assert.deepEqual(observerEvents, ['idle']);
  const other = createEosM6MarkIIModel();
  const otherRest = values(other);
  const rest = values(root);
  const fixed = new Map([...rest].filter(([node]) => !screenLinks.has(node)));
  const endpointRest = hingeEnds.map((p) => pivot.localToWorld(p.clone()));
  const bottom = new Vector3(0,-44,-2.8);
  const bottomRest = pivot.localToWorld(bottom.clone());
  let minAccessoryGap = Infinity;
  let minDeckGap = Infinity;
  const angles: number[] = [];
  const sample = () => {
    root.updateMatrixWorld(true);
    for (const [i, p] of hingeEnds.entries()) assert.ok(pivot.localToWorld(p.clone()).distanceTo(endpointRest[i]) * mm <= .2,
      'stationary physical hinge endpoints');
    const pose = new Euler().setFromRotationMatrix(new Matrix4().extractRotation(pivot.matrixWorld)).x;
    if (Math.abs(pose) > .01) {
      assert.ok(pivot.localToWorld(bottom.clone()).z < bottomRest.z, 'lower edge lifts rearward');
      assert.ok(new Vector3(0,0,-1).transformDirection(display.matrixWorld).y > 0, 'display faces upward');
    }
    const screen = box(pivot);
    minDeckGap = Math.min(minDeckGap, (box(deck).min.z - screen.max.z) * mm);
    for (const o of [finder, eyecup]) minAccessoryGap = Math.min(minAccessoryGap, (box(o).min.y - screen.max.y) * mm);
    sameMatrices(fixed, values(root));
    angles.push(pose * 180 / Math.PI);
  };
  controller.play('tilt-screen');
  sample();
  for (const p of stages.slice(1)) {
    tick(LCD_SWEEP.travel * .25);
    if (mode === 'hinge' && p === .25) pivot.rotation.x *= -1;
    sample();
  }
  near(angles.at(-1)!, 35, 1, 'outward endpoint');
  assert.ok(angles.every((v, i) => i === 0 || v >= angles[i - 1]), 'outward stroke is monotonic');
  tick(LCD_SWEEP.dwell);
  const returnStart = angles.length;
  sample();
  for (const _ of stages.slice(1)) { tick(LCD_SWEEP.travel * .25); sample(); }
  assert.ok(angles.slice(returnStart).every((v, i) => i === 0 || v <= angles[returnStart + i - 1]), 'return stroke is monotonic');
  tick(.0001);
  assert.equal(controller.active,'idle');
  assert.ok(minAccessoryGap >= 1, `accessory clearance ${minAccessoryGap} mm`);
  assert.ok(minDeckGap > 0, `deck clearance ${minDeckGap} mm`);
  sameMatrices(rest, values(root));
  for (const interruption of [.21, 2.29]) {
    controller.play('tilt-screen'); tick(interruption);
    assert.notEqual(pivot.rotation.x, 0);
    controller.stop();
    assert.equal(controller.active, 'idle');
    sameMatrices(rest, values(root));
  }
  sameMatrices(otherRest, values(other));
  unsubscribe();
  const eventCount = observerEvents.length;
  controller.play('tilt-screen'); controller.stop();
  assert.equal(observerEvents.length, eventCount);
  t.diagnostic(JSON.stringify({ angles, minDeckGap, minAccessoryGap }));
});

test('Model: reduced motion holds a settled pose', (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia');
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true, value: () => ({ matches: true } as MediaQueryList),
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'matchMedia', original);
    else Reflect.deleteProperty(globalThis, 'matchMedia');
  });
  const root = createEosM6MarkIIModel();
  const pivot = object(root, 'Tilting LCD');
  const { animationController: control } = root.userData.sculptRuntime;
  control.play('tilt-screen');
  near(pivot.rotation.x * 180 / Math.PI, 35, 1, 'settled immediately');
  if (mode === 'reduced') pivot.rotation.x *= .5;
  root.userData.tick(LCD_SWEEP.dwell * .5);
  near(pivot.rotation.x * 180 / Math.PI, 35, 1, 'no interpolated travel');
  root.userData.tick(LCD_SWEEP.dwell * .5 + .01);
  assert.equal(pivot.rotation.x, 0);
  assert.equal(control.active, 'idle');
});
