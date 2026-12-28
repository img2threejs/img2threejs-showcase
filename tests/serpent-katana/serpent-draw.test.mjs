import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { loadClay } from '../../src/serpent-katana/model/god/clay-data-unpack.js';
import { createSerpent } from '../../src/serpent-katana/model/god/serpent.js';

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
  for (const g of batches) {
    for (let i = g.instanceCount; i < g.attributes.iA.count; ++i) {
      assert.equal(serpent.at(g.attributes.iA.getX(i)).vis, 0, 'never drop an exposed instance');
    }
  }

  serpent.update({ path, time: 2, head: 250, in0: 20 });
  assert.equal(submitted(batches), full, 'previously hidden instances return');

  serpent.update({ path, time: 3, head: 250, in0: 20, out1: 80 });
  assert.ok(submitted(batches) > 0, 'a hidden neck does not remove the exposed tail');
});
