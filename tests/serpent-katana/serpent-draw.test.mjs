import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Scene } from 'three';
import { countModel } from '../../src/serpent-katana/metrics.ts';
import { createCoil } from '../../src/serpent-katana/model/coil/index.js';
import { createFx } from '../../src/serpent-katana/model/fx.js';
import { loadClay } from '../../src/serpent-katana/model/god/clay-data-unpack.js';
import { createSerpent } from '../../src/serpent-katana/model/god/serpent.js';
import { createSword } from '../../src/serpent-katana/model/sword.js';

const packed = await readFile(new URL('../../src/serpent-katana/data/head.bin', import.meta.url));
await loadClay(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength));

const path = {
  at(d, p, tangent, back) {
    p.set(d, 0, 0);
    tangent?.set(1, 0, 0);
    back?.set(0, 1, 0);
  },
};

const drawBatches = ({ group }) => group.children
  .filter(({ geometry }) => geometry?.isInstancedBufferGeometry)
  .map(({ geometry }) => geometry);
const submitted = (batches) => batches.reduce((sum, g) => sum + g.index.count / 3 * g.instanceCount, 0);

test('only exposed serpent detail is submitted and the full draw returns as the serpent emerges', () => {
  const serpent = createSerpent();
  const batches = drawBatches(serpent);
  const full = submitted(batches);
  assert.ok(full > 1_000_000, 'the posed model has substantial instanced detail');

  serpent.update({ path, time: 0, head: 10, in0: 20 });
  assert.equal(submitted(batches), 0, 'no scales, plates or spines have emerged');

  serpent.update({ path, time: 1, head: 40, in0: 20 });
  const emerging = submitted(batches);
  assert.ok(emerging > 0 && full - emerging > 1_000_000, 'retain the exposed neck, not the hidden tail');
  for (let head = 40; head < 60; ++head) {
    serpent.update({ path, time: 1, head, in0: 20 });
    for (const g of batches) {
      const instances = g.attributes.iA;
      for (let i = g.instanceCount; i < instances.count; ++i) {
        const u = instances.getX(i);
        if (serpent.at(u).vis !== 0) assert.fail(`head ${head}, instance ${i} at ${u}: dropped an exposed instance`);
      }
    }
  }

  serpent.update({ path, time: 2, head: 250, in0: 20 });
  assert.equal(submitted(batches), full, 'previously hidden instances return');

  serpent.update({ path, time: 3, head: 250, in0: 20, out1: 80 });
  assert.ok(submitted(batches) > 0, 'a hidden neck does not remove the exposed tail');
});

test('Specs count the entire model before the first pose and after a trimmed pose', async () => {
  const scene = new Scene();
  const { rig, sword, saya } = createSword();
  const spirit = createSerpent();
  scene.add(rig);
  rig.add(spirit.group);
  const coil = createCoil(sword);
  const fx = createFx(rig, spirit, scene);
  const parts = [
    ['Sword', sword], ['Scabbard', saya], ['Small serpent', coil.snake.serpent.group, coil.steel.mesh],
    ['Great serpent', spirit.group], ['Colossus serpent', fx.giant.serpent.group], ['Effects', fx.group],
  ];
  const pinned = JSON.parse(await readFile(new URL('./metrics.json', import.meta.url), 'utf8'));
  const whole = value => value.toLocaleString('en-US');
  const specs = () => {
    const { triangles, meshes, materials, imageTextures } = countModel(parts);
    return { Triangles: whole(triangles), 'Mesh nodes': whole(meshes), Materials: whole(materials), 'Image textures': whole(imageTextures) };
  };

  assert.deepEqual(specs(), pinned, 'before the first pose');
  spirit.update({ path, time: 1, head: 10, in0: 20 });
  assert.equal(submitted(drawBatches(spirit)), 0, 'the posed serpent no longer submits its detail batches');
  assert.deepEqual(specs(), pinned, 'after a trimmed pose');

  spirit.update({ path, time: 2, head: 40, in0: 20, tongue: .5, gape: .2 });
  assert.deepEqual(specs(), pinned, 'after the trimmed serpent extends its tongue');
});
