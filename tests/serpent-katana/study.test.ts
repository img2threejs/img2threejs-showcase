import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { VIEWS, VIEW_IDS, pixelRatio, frameFor } from '../../src/serpent-katana/framing';
import { createPlayback, DURATION } from '../../src/serpent-katana/playback';
// @ts-expect-error The model modules are plain JavaScript.
import { CLAY, SIZES, loadClay } from '../../src/serpent-katana/model/god/clay-data-unpack.js';
// @ts-expect-error The model modules are plain JavaScript.
import { VIEWS as MODEL_VIEWS } from '../../src/serpent-katana/model/views.js';
// @ts-expect-error The model modules are plain JavaScript.
import { DURATION as FILM_DURATION } from '../../src/serpent-katana/model/film.js';

const study = new URL('../../src/serpent-katana/', import.meta.url);
const read = (name: string) => readFile(new URL(name, study), 'utf8');
const head = () => readFile(new URL('data/head.bin', study));

test('the page offers the opening view and the five close-ups, each backed by a model view', () => {
  assert.deepEqual(VIEW_IDS, ['sword', 'eye', 'handle', 'guard', 'scabbard', 'head']);
  for (const id of VIEW_IDS) {
    const { model } = VIEWS[id];
    if (id === 'sword') assert.equal(model, null);
    else assert.ok(model && MODEL_VIEWS[model], `${id} has no model view`);
  }
});

test('a wide stage shows the authored picture, a narrow one frames it smaller and a tall one tilts the sword', () => {
  for (const id of VIEW_IDS) assert.deepEqual(frameFor(id, 16 / 9), { zoom: 1, roll: 0 });
  assert.equal(frameFor('film', 2.4).zoom, 1);
  assert.ok(Math.abs(frameFor('film', 8 / 9).zoom - 0.5) < 1e-9);
  assert.equal(frameFor('film', 0.6).roll, 0, 'the performance keeps its own camera');
  const tall = frameFor('sword', 0.6);
  assert.ok(tall.zoom < 1 && tall.zoom > frameFor('film', 0.6).zoom, 'the tilted sword is larger than the letterboxed one');
  assert.ok(Math.abs(tall.roll) > 30);
});

test('pixels match the approved page, and only a huge screen draws fewer', () => {
  assert.equal(pixelRatio(1280, 720, 1), 1.5);
  assert.equal(pixelRatio(1280, 720, 2), 2);
  assert.equal(pixelRatio(1920, 1080, 2), 2);
  assert.equal(pixelRatio(390, 640, 1), 1.5);
  assert.equal(pixelRatio(390, 640, 3), 2);
  assert.ok(pixelRatio(3840, 2160, 2) <= 1);
});

test('the opening view winds for ever and stays still for a visitor who prefers reduced motion', () => {
  const moving = createPlayback(false);
  assert.equal(moving.view, 'sword');
  assert.ok(moving.animating);
  moving.tick(2);
  assert.equal(moving.clock, 2);

  const still = createPlayback(true);
  assert.equal(still.animating, false);
  still.tick(2);
  assert.equal(still.clock, 0);
});

test('the performance is eighteen seconds, then the last shot is held while the small serpent winds on', () => {
  assert.equal(DURATION, FILM_DURATION);
  const play = createPlayback(false);
  play.play();
  assert.equal(play.view, 'film');
  play.tick(DURATION + 3);
  assert.equal(play.ended, true);
  assert.ok(play.animating);
  assert.equal(play.clock, DURATION + 3);
  play.setSerpent(false);
  assert.equal(play.clock, DURATION);
  assert.equal(play.animating, false);
  play.look('sword');
  assert.equal(play.view, 'sword');
  assert.equal(play.clock, 0);
});

test('reduced motion plays the performance only when asked, and it stops at its end', () => {
  const play = createPlayback(true);
  play.play();
  assert.ok(play.animating);
  play.tick(DURATION + 3);
  assert.equal(play.clock, DURATION);
  assert.equal(play.animating, false);
});

test('the sculpted head is one gzip file of the sizes the model reads', async () => {
  const packed = await head();
  const bytesPer = [2, 2, 1, 1, 4, 4, 4];
  const total = SIZES.reduce((sum: number, length: number, i: number) => sum + Math.ceil((length * bytesPer[i % 7]) / 4) * 4, 0);
  assert.equal(gunzipSync(packed).byteLength, total);

  await loadClay(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength));
  const { CLAY: loaded } = await import('../../src/serpent-katana/model/god/clay-data-unpack.js' as string);
  assert.equal(CLAY === null, false);
  assert.equal(loaded.up.attributes.position.count, SIZES[0] / 3);
  assert.equal(loaded.low.attributes.position.count, SIZES[7] / 3);
  assert.equal(loaded.up.index.count, SIZES[4]);
  assert.equal(loaded.upScales.M.length, SIZES[5]);
});

// Recorded from the loader and the 3,638,492-byte file first published (commit 51c59fd), before repacking.
const APPROVED_GEOMETRY = '0ca205ded8a76eee2ab685808990ae314c91e015b27b7d1f32fc7876395b5f45';

test('the repacked head gives the model the same bytes as the first published file, in under 1.8 MB', async () => {
  const packed = await head();
  assert.ok(packed.byteLength < 1_800_000, `head.bin is ${packed.byteLength} bytes`);
  await loadClay(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength));
  const { CLAY: loaded } = await import('../../src/serpent-katana/model/god/clay-data-unpack.js' as string);
  const hash = createHash('sha256');
  for (const [geometry, scales] of [[loaded.up, loaded.upScales], [loaded.low, loaded.lowScales]]) {
    const arrays = [...['position', 'normal', 'aData', 'aMore'].map((name) => geometry.attributes[name].array),
      geometry.index.array, scales.M, scales.A];
    for (const a of arrays) hash.update(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
  }
  assert.equal(hash.digest('hex'), APPROVED_GEOMETRY);
});

test('the gallery never loads the model or its data, and only the stage fetches', async () => {
  assert.doesNotMatch(await read('exhibit.ts'), /from '(?!\.\.\/share')/);
  assert.match(await read('index.ts'), /import type \{ Stage \} from '\.\/stage'/);
  assert.doesNotMatch(await read('view.ts'), /engine|model\/|head\.bin|from 'three/);
  assert.match(await read('stage.ts'), /head\.bin\?url/);
  for (const name of await readdir(new URL('model/', study), { recursive: true })) {
    if (!name.endsWith('.js')) continue;
    assert.doesNotMatch(await read(`model/${name}`), /https?:|\bfetch\s*\(|virtual:|\batob\b|document\.getElementById/, name);
  }
});

test('the page carries the agreed credit and says it was not made with the pipeline', async () => {
  assert.match(await read('exhibit.ts'), /generatedWith: 'Built in Three\.js · img2threejs showcase'/);
  const view = await read('view.ts');
  assert.ok(view.includes('<p id="caption" aria-hidden="true"><b>img2threejs</b></p>'));
  assert.ok(view.includes('This study was not made with the img2threejs pipeline.'));
  for (const name of await readdir(study, { recursive: true })) {
    if (/\.(ts|js|css)$/.test(name)) assert.doesNotMatch(await read(name), /opus|claude|sonnet/i, name);
  }
});

test('neither the katana nor the dragon revolver mentions Ling', async () => {
  for (const folder of [study, new URL('../dragon-revolver/', study)]) {
    for (const name of await readdir(folder, { recursive: true })) {
      if (!/\.(ts|js|css)$/.test(name)) continue;
      assert.doesNotMatch(await readFile(new URL(name, folder), 'utf8'), /\bling(?:\b|[-_ .]?3)/i, `${folder.pathname}${name}`);
    }
  }
});
