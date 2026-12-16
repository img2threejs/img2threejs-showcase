import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

const id = 'silver-teapot';
const dist = process.env.TEAPOT_DIST ?? 'dist';
const reference = 'references/silver-teapot.jpg';
const referenceDigest = 'aad6498986cafa97dbd0aeeaac7e1623e3a20468cbbbfea1299f02fcac9ae43b';
const digest = (data) => createHash('sha256').update(data).digest('hex');

test('credit: the published museum photograph is the unmodified Met 8381 Open Access image', async () => {
  const file = await readFile(process.env.TEAPOT_REFERENCE ?? join('public', reference));
  assert.equal(file.length, 38721, 'DP105047 file length');
  assert.equal(digest(file), referenceDigest, 'DP105047 digest for accession 69.147');
  assert(file.length <= 819200, 'catalog reference image byte cap');
  assert.equal(digest(await readFile(join(dist, reference))), referenceDigest, 'published museum photograph');
});

async function inventory(root, segment = '', files = new Map()) {
  for (const entry of await readdir(join(root, segment), { withFileTypes: true })) {
    const relative = join(segment, entry.name);
    if (entry.isDirectory()) await inventory(root, relative, files);
    else {
      assert(entry.isFile(), `unexpected output type: ${relative}`);
      files.set(relative, (await lstat(join(root, relative))).size);
    }
  }
  return files;
}

test('budget: one catalog photograph, no binary model or new share art, total allocation 128 KiB', async () => {
  const base = Number(process.env.TEAPOT_BASE_BYTES);
  assert(Number.isSafeInteger(base) && base > 0, 'TEAPOT_BASE_BYTES must be the clean-main receipt');
  const files = await inventory(dist);
  const total = [...files.values()].reduce((sum, bytes) => sum + bytes, 0);
  const delta = total - base;
  assert(delta > 0 && delta <= 131072, `Pages delta ${delta} B exceeds 131072 B or is not a positive feature delta`);
  assert(total <= 1e9, `Pages ${total} B exceeds 1 GB`);
  const subject = [...files].filter(([name]) => name.toLowerCase().includes('silverteapot') || name.includes(id));
  assert.deepEqual(subject.map(([name]) => name).filter((name) => /\.(png|jpe?g|webp|avif|svg)$/i.test(name)), [reference]);
  assert.deepEqual(subject.map(([name]) => name).filter((name) => name.endsWith('.html')), [`demo/${id}/index.html`]);
  assert.equal(subject.filter(([name]) => /^assets\/createSilverTeapotModel-[\w-]+\.js$/.test(name)).length, 1);
  assert(!subject.some(([name]) => /\.(glb|gltf|fbx|obj|stl|ply|usdz|zip|bin)$/i.test(name)), 'no teapot models or ZIPs in Pages');
  const inputs = JSON.parse(await readFile(new URL('../../scripts/share-cards.json', import.meta.url), 'utf8'));
  const html = await readFile(join(dist, 'demo', id, 'index.html'), 'utf8');
  assert(!inputs.cards[id] && inputs.fallbackCard[id], 'the teapot uses the shared card');
  assert(html.includes(inputs.fallback.file) && !html.includes('DP105047'), 'the museum image is not an OG card');
  console.log(JSON.stringify({ base, total, delta, files: files.size, subject: Object.fromEntries(subject), sharedNetBytes: delta - subject.reduce((a, [, size]) => a + size, 0) }));
});
