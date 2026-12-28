import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prewarmWarrior } from '../../src/demos/warrior/createWarriorModel';

// The whole route change is checked in a real browser by browser.mjs; this part needs none, so it runs in CI.
test('data that fails after the visitor left covers no other study, and the next visit loads it', async () => {
  const covers: unknown[] = [];
  const element = () => ({ dataset: {}, style: {}, append() {}, addEventListener() {}, setAttribute() {} });
  const otherStage = { querySelector: () => null, append: (cover: unknown) => covers.push(cover) };
  const scope = globalThis as { document?: unknown };
  const { atob } = globalThis;
  scope.document = { createElement: element, querySelector: () => ({ parentElement: otherStage }) };
  globalThis.atob = () => { throw new Error('the data did not arrive'); };
  try {
    await assert.rejects(prewarmWarrior(), /did not arrive/);
  } finally {
    globalThis.atob = atob;
    delete scope.document;
  }
  assert.equal(covers.length, 0, 'a cover was put on the study that is open now');
  await prewarmWarrior();
});
