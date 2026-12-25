import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Group, Object3D } from 'three';
import { VIEWS, distanceScale, isView, pixelRatio } from '../../src/dragon-revolver/framing';
import { PARTS } from '../../src/dragon-revolver/parts';
// @ts-expect-error The model modules are plain JavaScript.
import { createTimeline } from '../../src/dragon-revolver/model/weapon-timeline.js';

const study = new URL('../../src/dragon-revolver/', import.meta.url);
const read = (name: string) => readFile(new URL(name, study), 'utf8');

function mechanism() {
  const cart = Array.from({ length: 6 }, () => Object.assign(new Group(), { userData: { x: -0.68 } }));
  const rig = {
    hammer: new Object3D(), frameParts: { trigger: new Object3D() }, crane: new Object3D(),
    cylinderParts: { g: new Object3D(), cart }, head: { jaw: new Object3D() },
  };
  const update = createTimeline({ ...rig, neckPose() {} });
  const pose = (action: number, heat = 0.5) => {
    update(1, { heat, action });
    return {
      crane: rig.crane.rotation.x, hammer: rig.hammer.rotation.z, trigger: rig.frameParts.trigger.position.x,
      cartridge: cart[0].position.x, jaw: rig.head.jaw.rotation.z,
    };
  };
  return pose;
}

test('the open button lands on the fully open pose and closes back to rest', () => {
  const pose = mechanism();
  const rest = pose(0);
  const open = pose(0.5);
  assert.equal(rest.crane, 0);
  assert.ok(Math.abs(open.crane - 1.68) < 1e-9, 'crane fully out');
  assert.ok(rest.cartridge - open.cartridge > 0.2, 'cartridges slid back');
  // The study plays the opening half backwards to close.
  for (let action = 0.5; action > 0; action -= 0.05) pose(action);
  assert.deepEqual(pose(0), rest);
});

test('more fire opens the jaw wider', () => {
  const pose = mechanism();
  assert.ok(pose(0, 1).jaw < pose(0, 0).jaw - 0.2);
});

test('narrow stages step back, and small screens draw fewer pixels', () => {
  assert.equal(distanceScale(16 / 9), 1);
  assert.ok(Math.abs(distanceScale(0.75) - 2) < 1e-9);
  assert.equal(pixelRatio(390, 640, 3), 1.25);
  assert.equal(pixelRatio(1440, 810, 1), 1.5);
  assert.equal(pixelRatio(1440, 810, 2), 2);
  assert.ok(pixelRatio(3840, 2160, 2) <= 1);
});

test('views are looked up by own keys only', () => {
  assert.ok(isView('hero'));
  assert.equal(isView('toString'), false);
  assert.equal(isView(null), false);
  assert.equal(VIEWS.open.action, 0.5);
});

test('every selectable part has one label and one source object', async () => {
  const ids = PARTS.map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  const assembly = await read('model/weapon-assembly.js');
  const block = /const parts = \{([^}]*)\}/.exec(assembly)?.[1] ?? '';
  assert.deepEqual([...block.matchAll(/(\w+):/g)].map(([, id]) => id).sort(), [...ids].sort());
});

test('the gallery never loads the model, and the model never loads a file', async () => {
  assert.doesNotMatch(await read('exhibit.ts'), /from '(?!\.\.\/share')/);
  assert.match(await read('index.ts'), /import type \{ Stage \} from '\.\/stage'/);
  for (const name of await readdir(new URL('model/', study))) {
    assert.doesNotMatch(await read(`model/${name}`), /https?:|\bfetch\s*\(|Loader|import\.meta/, name);
  }
});
