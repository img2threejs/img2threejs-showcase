import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { strFromU8, unzipSync, zipSync } from 'three/examples/jsm/libs/fflate.module.js';

const json = async url => JSON.parse(await readFile(url, 'utf8'));
const root = new URL('../../', import.meta.url);
const ref = await json(new URL('./reference.json', import.meta.url));
const sha = data => createHash('sha256').update(data).digest('hex');

test('zoom release contents', async () => {
  const [{ archives }, deployed] = await Promise.all([
    json(new URL('.release/showcase-sources/index.json', root)),
    json(new URL('dist/source/index.json', root)),
  ]);
  const meta = archives['zoom-lens'];
  assert.deepEqual(deployed.archives['zoom-lens'], meta);
  assert.equal(meta.filename, 'zoom-lens-source.zip');
  const bytes = await readFile(new URL(`.release/showcase-sources/${meta.filename}`, root));
  assert.equal(bytes.byteLength, meta.bytes);
  assert.equal(sha(bytes), meta.sha256);
  let archive = unzipSync(bytes);
  const noticePath = 'src/demos/zoom-lens/NOTICE.txt';
  if (process.env.ZOOM_NEGATIVE === 'missing-license') {
    delete archive[noticePath];
    archive = unzipSync(zipSync(archive));
  }
  assert(archive[noticePath], 'The vendored Apache notice is missing from the source ZIP');
  const notice = strFromU8(archive[noticePath]);
  const licenseStart = notice.indexOf('                                 Apache License');
  assert(licenseStart >= 0, 'Full Apache license not present');
  assert.equal(sha(notice.slice(licenseStart)), ref.sha256.LICENSE, 'Full pinned Apache license bytes');
  for (const words of ['img2threejs / Hoài Nhớ', ref.pin, 'Showcase modifications', 'Jonathan Zander', 'public domain',
    'glass shapes, coatings, iris, hidden mount details and cap travel are illustrative', 'Physical scale is unknown']) {
    assert(notice.includes(words), `License/credit must disclose ${words}`);
  }
  assert(Object.keys(archive).every(name => !name.startsWith('src/demos/') ||
    name.startsWith('src/demos/zoom-lens/') || name === 'src/demos/registry.ts'), 'No foreign demo code');
  assert(Object.keys(archive).every(name => !/\.(?:gltf|glb|bin|webm|mp4)$/i.test(name)), 'No precomputed model or film');
  assert(archive['src/demos/zoom-lens/createZoomLensModel.ts'], 'Own editable factory is included');
  assert.deepEqual(JSON.parse(strFromU8(archive['manifest.json'])).files, Object.keys(archive).sort());
  console.log(`zoom-lens-source.zip: ${bytes.byteLength} bytes, SHA256 ${meta.sha256}`);
});
