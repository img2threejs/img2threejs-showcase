import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { test } from 'node:test';
import { gunzipSync, inflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { startPagesServer } from '../share/pages-server.mjs';

const publicDir = new URL('../../public/', import.meta.url);
const page = new URL('soul-lantern-fan/', publicDir);
const cover = new URL('references/soul-lantern-fan.webp', publicDir);
const packs = ['fan-desktop', 'fan-phone', 'fox-page', 'fox-phone'].map((name) => `assets/${name}.pack`);
const stills = ['still-wide', 'still-tall'].map((name) => `assets/${name}.webp`);
const sounds = ['ambience', 'awakening', 'cuts', 'cyclone', 'judgment', 'lilies', 'phantoms', 'seal'].map((id) => `sounds/${id}.m4a`);
const files = ['index.html', 'startup.js', 'showcase.js', 'showcase.css', 'viewer.js', 'credits.txt', 'licenses.txt', ...packs, ...stills, ...sounds];
const hash = (value) => createHash('sha256').update(value).digest('hex');

async function walk(url, prefix = '') {
  const result = [];
  for (const item of await readdir(url, { withFileTypes: true })) {
    const name = prefix + item.name;
    if (item.isDirectory()) result.push(...await walk(new URL(`${name}/`, page), `${name}/`));
    else { assert.ok(item.isFile(), `Not a regular file: ${name}`); result.push(name); }
  }
  return result.sort();
}

test('only the published files are shipped, and every one loads from the showcase route', async () => {
  assert.deepEqual(await walk(page), files.toSorted());
  const html = await readFile(new URL('index.html', page), 'utf8');
  const shell = await readFile(new URL('showcase.js', page), 'utf8');
  const versioned = new Map();
  for (const file of ['showcase.css', 'startup.js', 'viewer.js', 'showcase.js']) {
    const urls = [...html.matchAll(new RegExp(`(?:href|src)="(${file.replace('.', '\\.')}\\?v=\\d+)"`, 'g'))].map(([, url]) => url);
    assert.equal(urls.length, file === 'startup.js' ? 2 : 1, `${file}: cache-busted references`);
    assert.equal(new Set(urls).size, 1, `${file}: preload and execution URL must match`);
    versioned.set(file, urls[0]);
  }
  assert.equal(/\bimport\('\.\/([^']+)'\)/.exec(shell)?.[1], versioned.get('viewer.js'), 'viewer preload matches the dynamic import');
  const server = await startPagesServer(fileURLToPath(publicDir));
  try {
    for (const file of [...files, '../references/soul-lantern-fan.webp']) {
      const expected = await readFile(new URL(file, page));
      const response = await fetch(`${server.origin}/soul-lantern-fan/${versioned.get(file) ?? file}`);
      assert.equal(response.status, 200, file);
      assert.ok(expected.length > 0, file);
      assert.ok(Buffer.from(await response.arrayBuffer()).equals(expected), file);
    }
    for (const file of ['index.html', 'viewer.js', 'showcase.js', 'startup.js', 'credits.txt']) {
      const forbidden = (await readFile(new URL(file, page), 'utf8')).match(/reference\.png|\/(?:Users|home)\/|(?:side[-_ ]by[-_ ]side|outline[-_ ]overlay)\.(?:png|jpe?g|webp)|fox-desktop\.pack/i);
      assert.equal(forbidden?.[0], undefined, file);
    }
  } finally { await server.close(); }
});

test('all eight mixes have complete recording credits; every packed texture has a credit and valid image data', async () => {
  const credits = await readFile(new URL('credits.txt', page), 'utf8');
  const licenses = await readFile(new URL('licenses.txt', page), 'utf8');
  assert.match(licenses, /three\.js[\s\S]+MIT License[\s\S]+fflate[\s\S]+Copyright[\s\S]+Apache License/);
  const entries = [...credits.matchAll(/^".+" by .+\n  https:\/\/freesound\.org\/people\/[^/]+\/sounds\/(\d+)\/\n  CC0 1\.0, used in: (.+)$/gm)];
  const ids = entries.map((entry) => entry[1]).sort();
  // Web mix recording IDs, sorted and joined with commas; excludes recordings used only in the film.
  assert.equal(hash(ids.join(',')), 'ce6067d2b556cc5cb52d0c99636cfb9f67c951cce97b1708bbc0f81786cb9741');
  const mixes = new Set(entries.flatMap((entry) => entry[2].split(', ')));
  for (const sound of sounds) {
    assert.ok(mixes.has(sound.slice('sounds/'.length, -'.m4a'.length)), sound);
    const audio = await readFile(new URL(sound, page));
    assert.equal(audio.toString('ascii', 4, 8), 'ftyp', sound);
  }
  for (const file of packs) {
    const bytes = await readFile(new URL(file, page));
    assert.equal(bytes.toString('ascii', 0, 4), 'SLF2', file);
    let start = 8 + bytes.readUInt32LE(4);
    const { first, all } = JSON.parse(inflateRawSync(bytes.subarray(8, start)));
    assert.ok(first > 0 && first <= all.length, file);
    if (file.startsWith('assets/fan-')) {
      const later = all.slice(first);
      assert.ok(later.some(({ key }) => all.slice(0, first).some((early) => early.key === key)), `${file}: fine fan must replace coarse data`);
    }
    const textureKeys = new Set();
    for (const { key, parts, type, size } of all) {
      if (!parts) {
        assert.ok(size > 0 && start + size <= bytes.length, `${file}: incomplete mesh ${key}`);
        start += size;
        continue;
      }
      assert.ok(credits.includes(`\n  ${key}: `), `${file}: missing credit for ${key}`);
      textureKeys.add(key);
      for (const length of parts) {
        assert.ok(length > 12 && start + length <= bytes.length, `${file}: incomplete texture ${key}`);
        if (type === 'avif') assert.equal(bytes.toString('ascii', start + 4, start + 12), 'ftypavif', key);
        else {
          assert.equal(type, 'webp', key);
          assert.equal(bytes.toString('ascii', start + 8, start + 12), 'WEBP', key);
        }
        start += length;
      }
    }
    assert.ok(textureKeys.size > 0, file);
    assert.equal(start, bytes.length, `${file}: trailing data`);
  }
});

test('the complete page and cover fit their Pages allowance', async () => {
  const { size: imageBytes } = await stat(cover);
  const total = (await Promise.all(files.map((file) => stat(new URL(file, page))))).reduce((sum, file) => sum + file.size, imageBytes);
  assert.ok(imageBytes > 0 && imageBytes <= 800 * 1024, `${imageBytes} cover bytes`);
  assert.ok(total <= 22_000_000, `${total} showcase bytes`);
});

test('the existing Figure high-detail stream is exactly the same after lossless repacking', async () => {
  const module = await readFile(new URL('../../src/demos/girl-character/surfaceData.ts', import.meta.url), 'utf8');
  const [, packed] = module.match(/export const SURFACE_STREAM_GZIP =\s*'([A-Za-z0-9+/=]+)'/) ?? [];
  assert.ok(packed, 'Expected the packed stream');
  const original = gunzipSync(Buffer.from(packed, 'base64'));
  assert.equal(hash(original.toString('base64')), 'd0068d167e917995d323936c4b03d36e166102b60c2dafe66bc66973a7371334');
  assert.ok(module.length < 11_000_000, `${module.length} bytes in the packed module`);
});

for (const [name, file, expected, limit] of [
  ['Dual-Sword Warrior', 'girl-character-3/meshData.ts', '75e88cd2a07fe89aee1c513521470c1ec3c95ec6a3458a989aec2618fed78e6d', 17_000_000],
  ['Mars Cat high detail', 'mars-cat/surfaceData.ts', '392e122fd9a7a0a69d3375ebb75588fc125408edc6fa6a984d302404c6c8c027', 7_000_000],
]) {
  test(`${name} restores the original decoder input byte for byte`, async () => {
    const module = await readFile(new URL(`../../src/demos/${file}`, import.meta.url), 'utf8');
    const [, packed] = module.match(/export const (?:MESH|SURFACE)_STREAM_GZIP =\s*'([A-Za-z0-9+/=]+)'/) ?? [];
    assert.ok(packed, 'Expected the packed stream');
    // SHA-256 of the decoded base64 payload at the stage 1 commit, before gzip.
    assert.equal(hash(gunzipSync(Buffer.from(packed, 'base64'))), expected);
    assert.ok(Buffer.byteLength(module) < limit, `${Buffer.byteLength(module)} bytes in the packed module`);
  });
}
