// The White Tiger page as it is published, without a browser: every attack button must play its attack and its sound.
// Nothing is drawn here, so the picture and the shaders are checked by browser.mjs instead.
// [DIST=<directory that holds white-tiger-hammer/>] node --test tests/white-tiger-hammer/page.test.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { openPage } from './stand-in.mjs';

const root = process.env.DIST ? path.resolve(process.env.DIST) : fileURLToPath(new URL('../../public', import.meta.url));
const directory = path.join(root, 'white-tiger-hammer');
const LENGTH = { rend: 6.6, orbit: 6.7, hurl: 6.5, quake: 9.2, roar: 15.3 };

const open = async (options) => {
  const page = await openPage(directory, options);
  await page.until(() => page.viewer, 'the start of the viewer');
  return page;
};

async function press(page, id) {
  const b = page.$$('[data-skill]').find((e) => e.dataset.skill === id);
  assert.ok(b && !b.disabled && !page.$('#bar').hidden, `${id} can be pressed`);
  b.dispatchEvent(new Event('click'));
  return b;
}
async function attack(page, id) {
  const b = await press(page, id);
  await page.until(() => page.viewer.state().id === id, `attack ${id}`);
  await page.until(() => page.playing().length, `sound of ${id}`);
  const before = page.viewer.state().t, draws = page.count.draws;
  await page.run(500);
  const { id: active, t } = page.viewer.state();
  assert.equal(active, id);
  assert.ok(t > before + 0.4, `${id}: the animation moves on (${before} to ${t})`);
  assert.ok(page.count.draws > draws, `${id}: pictures are drawn`);
  assert.ok(b.classList.contains('playing'), `${id}: its button is marked`);
  const [source, ...others] = page.playing();
  assert.equal(others.length, 0, `${id}: one sound at a time`);
  assert.equal(source.buffer.silent, false, `${id}: the clip is not silent`);
  assert.ok(Math.abs(source.buffer.duration - LENGTH[id]) < 0.1, `${id}: its own clip plays (${source.buffer.duration} s)`);
}
async function everyAttack(options) {
  const page = await open(options);
  assert.equal(page.contexts.length, 0, 'no sound before the first press');
  assert.deepEqual(page.$$('[data-skill]').map((b) => b.dataset.skill), Object.keys(LENGTH));
  for (const id of Object.keys(LENGTH)) await attack(page, id);
  return page;
}

test('every attack button plays its attack and its sound; muting and leaving silence it', async () => {
  const page = await everyAttack();
  page.press('#sound');
  await page.run(500);
  assert.equal(page.playing().length, 0, 'muted');
  assert.equal(page.viewer.state().id, 'roar', 'the attack goes on without sound');
  page.press('#sound');
  await page.until(() => page.playing().length, 'sound after unmuting');
  page.hide(true);
  await page.run(500);
  assert.equal(page.playing().length, 0, 'left');
  page.hide(false);
  await page.until(() => page.playing().length, 'sound on return');
  page.press('#reset');
  await page.run(1500);
  assert.equal(page.playing().length, 0, 'reset');
  assert.deepEqual(page.errors, []);
});

for (const [what, text] of [['viewer.play', 'await viewer.play(id)'], ['source.start', 'source.start(0, Math.max(0, at))']]) {
  test(`this test notices when ${what} is removed`, async () => {
    const edit = { 'showcase.js': (code) => { assert.equal(code.split(text).length, 2, `${text} is in showcase.js once`); return code.replace(text, 'void 0'); } };
    await assert.rejects(everyAttack({ edit, patience: 25 }), /(attack|sound of) rend did not happen/);
  });
}

test('a sound that finishes decoding after the page was hidden waits for the return', async () => {
  const page = await open();
  page.hold();
  await press(page, 'hurl');
  await page.until(() => page.pending(), 'decoding');
  page.hide(true);
  page.release();
  await page.run(300);
  assert.equal(page.sources.length, 0, 'nothing starts while hidden');
  const { t } = page.viewer.state();
  page.hide(false);
  await page.until(() => page.playing().length, 'sound on return');
  assert.ok(Math.abs(page.viewer.state().t - t) < 0.5, 'the attack goes on where it stopped');
});

test('a tiger that does not load is announced on its button, which tries again', async () => {
  let broken = true;
  const page = await open({ failing: (name) => broken && name.startsWith('spirit') });
  const b = await press(page, 'roar');
  await page.until(() => b.classList.contains('failed'), 'the message');
  assert.match(b.textContent, /did not load.*Try again/s);
  assert.equal(page.viewer.state().id, null);
  broken = false;
  await attack(page, 'roar');
  assert.ok(!b.classList.contains('failed'));
  assert.match(b.textContent, /Roar of the White Tiger/);
});

test('losing the 3D view stops the sound, the animation and the controls', async () => {
  const page = await open();
  await attack(page, 'quake');
  page.$('#stage canvas').dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  const { draws } = page.count;
  await page.run(500);
  assert.equal(page.playing().length, 0);
  assert.equal(page.contexts[0].state, 'closed');
  assert.equal(page.count.draws, draws, 'nothing is drawn any more');
  assert.equal(page.viewer.state().id, null);
  assert.ok(page.$('#bar').hidden && page.$('#input-hint').hidden);
  assert.ok(page.$$('.toolbar button').every((b) => b.disabled));
  assert.ok(!page.$('#viewer-fallback').hidden && !page.$('#retry').disabled);
});
