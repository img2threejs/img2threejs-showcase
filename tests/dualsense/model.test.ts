import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Group, Mesh, Raycaster, Vector3 } from 'three';
import { createDualSenseModel } from '../../src/demos/dualsense/createDualSenseModel.ts';
import { deck } from '../../src/demos/dualsense/shell.ts';

const keys = ['Up', 'Right', 'Down', 'Left'].map((key) => `D-pad ${key}`)
  .concat(['Triangle', 'Circle', 'Cross', 'Square', 'Create', 'Options', 'Home', 'Mic mute']);
const sticks = ['Left stick', 'Right stick'];
const triggers = ['Left trigger', 'Right trigger', 'Left bumper', 'Right bumper'];
const parts = [
  'Left front shell', 'Right front shell', 'Rear shell', 'Face bridge', 'Touch pad',
  ...keys, ...sticks, ...triggers,
];

function component(root: Group, name: string): Group {
  const part = root.children.find((child) => child.name === name);
  assert.ok(part instanceof Group, `${name} must be a separate assembly group`);
  return part;
}

function pivot(root: Group, name: string): Group {
  const motion = component(root, name).children.find((node) => node instanceof Group);
  assert.ok(motion instanceof Group, `${name} must have an independent motion pivot`);
  return motion;
}

function pose(object: Group): number[] {
  return [...object.position.toArray(), ...object.quaternion.toArray()];
}

function runtime(root: Group) {
  return {
    tick: root.userData.tick as (seconds: number) => void,
    animations: root.userData.sculptRuntime.animationController as {
      actions: ReadonlyArray<{ id: string; label: string; loop: boolean }>;
      active: string;
      play(id: string): void;
      stop(): void;
      subscribe(fn: (state: string) => void): () => void;
    },
  };
}

function advance(tick: (dt: number) => void, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 120); i++) tick(1 / 120);
}

test('the exterior has stable selectable owners and independently built geometry', () => {
  const root = createDualSenseModel();
  const next = createDualSenseModel();
  const bounds = new Box3().setFromObject(root, true);
  assert.ok(Math.abs(bounds.getSize(new Vector3()).x - 16) < 1e-5);
  assert.ok(Math.abs(bounds.getCenter(new Vector3()).x) < 1e-5);
  assert.ok(Math.abs(bounds.getCenter(new Vector3()).y) < 0.14);
  assert.equal(new Set(root.children.map((child) => child.name)).size, root.children.length);
  assert.deepEqual(root.children.map((child) => child.name), next.children.map((child) => child.name));
  for (const name of parts) {
    const owner = component(root, name);
    assert.notEqual(owner, component(next, name));
    const meshes: Mesh[] = [];
    owner.traverse((child) => {
      if (child === owner) return;
      assert.equal(child.name, '', `${name} has a competing nested part`);
      if (child instanceof Mesh) meshes.push(child);
    });
    assert.ok(meshes.some((mesh) => !mesh.userData.explodeWithParent), `${name} has nothing to explode`);
  }
  for (const name of ['Triangle', 'Circle', 'Cross', 'Square']) {
    const motion = pivot(root, name);
    assert.ok(motion.children.some((child) => child.userData.explodeWithParent), `${name} glyph does not ride its cap`);
  }
});

test('cap openings are recessed, and the lower arch contains real air', () => {
  const root = createDualSenseModel();
  root.updateMatrixWorld(true);
  const direction = new Vector3(0, 0, -1);
  for (const [key, wing] of [['Circle', 'Right front shell'], ['D-pad Left', 'Left front shell']]) {
    const cap = component(root, key);
    const shell = component(root, wing);
    const { x, y, z } = cap.position;
    const bore = new Raycaster(new Vector3(x, y, 9), direction).intersectObject(shell, true)[0];
    assert.ok(bore, `${key} is missing the floor of its well`);
    assert.ok(bore.point.z < z - .17, `${key}'s well is covered by the wing`);
    const beside = new Raycaster(new Vector3(x, y - .61, 9), direction).intersectObject(shell, true)[0];
    assert.ok(beside && beside.point.z > z - .13, `${key}'s opening cuts through the shell edge`);
  }
  for (const x of [-2.8, 0, 2.8]) {
    const ray = new Raycaster(new Vector3(x, -2.25, 9), direction);
    assert.deepEqual(ray.intersectObject(root, true), [], `shell fills the arch at ${x}`);
  }
});

test('the touch recess exposes its floor without cutting the bridge land', () => {
  const root = createDualSenseModel();
  root.updateMatrixWorld(true);
  const bridge = component(root, 'Face bridge');
  const direction = new Vector3(0, 0, -1);
  const depthAt = (x: number, y: number) =>
    new Raycaster(new Vector3(x, y, 9), direction).intersectObject(bridge, true)[0]?.point.z;
  const floor = [[0, 3.79], [-2.7, 4.89], [2.7, 4.89], [-2.4, 2.66], [2.4, 2.66]];
  for (const [x, y] of floor) {
    const z = depthAt(x, y);
    assert.ok(z !== undefined && Math.abs(z - (deck(x, y) - .24)) < .035,
      `expected touch recess floor first at (${x}, ${y}); got ${z}`);
  }
  for (const [x, y] of [[0, 5.28], [-3.065, 3.04], [3.065, 3.04], [-2.1, 2.29], [2.1, 2.29]]) {
    const z = depthAt(x, y);
    assert.ok(z !== undefined && Math.abs(z - deck(x, y)) < .025,
      `missing bridge land at (${x}, ${y}); got ${z}`);
  }
});

test('both rear trigger wells retain mirrored floors and shoulder land', () => {
  const root = createDualSenseModel();
  root.updateMatrixWorld(true);
  const back = component(root, 'Rear shell');
  const direction = new Vector3(0, 0, 1);
  const depthAt = (x: number, y: number) =>
    new Raycaster(new Vector3(x, y, -9), direction).intersectObject(back, true)[0]?.point.z;
  const sites = [
    { x: 4.875, y: 4.295, floor: false }, { x: 4.875, y: 4.05, floor: true },
    { x: 4.55, y: 4.00, floor: true }, { x: 5.29, y: 3.94, floor: true },
    { x: 4.875, y: 3.62, floor: false }, { x: 4.22, y: 4.08, floor: false },
  ];
  for (const { x, y, floor } of sites) {
    const hits = [-x, x].map(sign => depthAt(sign, y));
    for (const [i, z] of hits.entries()) {
      assert.ok(z !== undefined && (floor ? z > -2.00 : z < -2.05),
        `missing ${floor ? 'trigger floor' : 'shoulder land'} at (${i === 0 ? -x : x}, ${y}); got ${z}`);
    }
    assert.ok(hits[0] !== undefined && hits[1] !== undefined && Math.abs(hits[0] - hits[1]) < .015,
      `asymmetric rear well depth at ±${x}, ${y}: ${hits}`);
  }
});

test('the separated shells expose inner palm surfaces and a returned crown lip', () => {
  const root = createDualSenseModel();
  root.updateMatrixWorld(true);
  const shell = component(root, 'Rear shell');
  const palm = new Raycaster(new Vector3(6.3, -3, 9), new Vector3(0, 0, -1)).intersectObject(shell, true)[0];
  assert.ok(palm && palm.point.z < -1, 'rear palm is invisible from inside the separated shell');
  for (const [name, x, y] of [['Left front shell', -6.7, -2.7], ['Right front shell', 6.7, -2.7], ['Face bridge', 0, 0]] as const) {
    const inside = new Raycaster(new Vector3(x, y, -9), new Vector3(0, 0, 1)).intersectObject(component(root, name), true);
    assert.ok(inside.length, `${name} is invisible from inside the separated shell`);
  }
  const crown = new Raycaster(new Vector3(.95, 5.24, -9), new Vector3(0, 0, 1)).intersectObject(shell, true);
  assert.ok(crown.some(hit => hit.point.z > .6), 'crown front edge has no inward return');
});

test('each action moves only its input pivots and never overwrites separation', () => {
  const root = createDualSenseModel();
  const { tick, animations } = runtime(root);
  assert.deepEqual(animations.actions.map(({ id, label }) => [id, label]), [
    ['keys', 'Press keys'], ['sticks', 'Sweep sticks'], ['triggers', 'Pull triggers'],
  ]);
  const names = [...keys, ...sticks, ...triggers];
  const pivots = names.map((name) => pivot(root, name));
  const neutral = pivots.map(pose);
  const separated = component(root, 'Triangle');
  separated.position.add(new Vector3(4, 2, 3));
  const offset = separated.position.clone();
  for (const [action, expected] of [['keys', keys], ['sticks', sticks], ['triggers', triggers]] as const) {
    animations.play(action);
    const moved = new Set<string>();
    for (let i = 0; i < 480; i++) {
      tick(1 / 120);
      pivots.forEach((node, index) => {
        if (pose(node).some((value, axis) => Math.abs(value - neutral[index][axis]) > 1e-5)) moved.add(names[index]);
      });
    }
    assert.deepEqual([...moved].sort(), [...expected].sort(), action);
    assert.ok(separated.position.equals(offset));
  }
});

test('switch, stop, finish and replay return to exact rest without drift', () => {
  const root = createDualSenseModel();
  const { tick, animations } = runtime(root);
  const pivots = [...keys, ...sticks, ...triggers].map((name) => pivot(root, name));
  const neutral = pivots.map(pose);
  const events: string[] = [];
  const unsubscribe = animations.subscribe((active) => events.push(active));
  assert.deepEqual(events, ['idle']);
  animations.play('sticks');
  advance(tick, 0.4);
  const first = pivots.map(pose);
  assert.notDeepEqual(first, neutral);
  animations.play('triggers');
  assert.deepEqual(pivots.map(pose), neutral);
  advance(tick, 0.4);
  animations.stop();
  assert.deepEqual(pivots.map(pose), neutral);
  animations.play('sticks');
  advance(tick, 0.4);
  assert.deepEqual(pivots.map(pose), first);
  advance(tick, 10);
  assert.deepEqual(pivots.map(pose), neutral);
  assert.equal(animations.active, 'idle');
  assert.deepEqual(events, ['idle', 'sticks', 'triggers', 'idle', 'sticks', 'idle']);
  unsubscribe();
  animations.play('keys');
  assert.equal(events.at(-1), 'idle');
});
