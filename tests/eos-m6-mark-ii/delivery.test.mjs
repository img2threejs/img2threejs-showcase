import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Box3, Vector3 } from 'three';
import { unzipSync } from 'three/addons/libs/fflate.module.js';
import { createSourceArchive, filesBelow, sourceCatalog } from '../../scripts/source-archives.mjs';
import { startPagesServer } from '../share/pages-server.mjs';

const id = 'eos-m6-mark-ii';
const root = path.resolve(import.meta.dirname, '../..');
const dist = process.env.EOS_DIST ?? path.join(root, 'dist');
const negative = process.env.EOS_NEGATIVE_CONTROL;
const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const thumbnail = `references/${id}.webp`;

async function entry() {
  const matches = (await sourceCatalog(root)).filter((record) => record.id === id);
  assert.equal(matches.length, 1, 'the camera has exactly one source archive entry');
  return matches[0];
}

function checkRightsAndFallback(card, approval, bytes) {
  assert.ok(approval, 'the exact authored thumbnail must have a provenance record');
  assert.equal(approval.sha256, sha256(bytes), 'the authored thumbnail digest does not match');
  assert.equal(approval.kind, 'authored', 'gallery thumbnail is an authored render');
  assert.ok(card.fallbackCard?.[id], 'generic social card has an explicit fallback decision');
  assert.ok(!card.cards?.[id], 'no dedicated social image is approved for this exhibit');
}

test('Delivery: rights and payload', async (t) => {
  const record = await entry();
  const card = await readJson(path.join(root, 'scripts/share-cards.json'));
  const factoryPath = `src/demos/${id}/createEosM6MarkIIModel.ts`;
  const bytes = await readFile(path.join(root, 'public', thumbnail));
  const credits = await readFile(path.join(root, `src/demos/${id}/CREDITS.md`), 'utf8');
  const digest = credits.match(/Gallery WebP SHA-256: `([a-f0-9]{64})`/)?.[1];
  assert.match(credits, /render of this model, not a source image/);
  const receipt = digest && { sha256: digest, kind: 'authored' };
  // This checks local publication provenance; a curator's distribution approval is a separate gate.
  if (negative === 'fallback') delete card.fallbackCard[id];
  checkRightsAndFallback(card, negative === 'missing-provenance' ? null : receipt,
    negative === 'thumbnail' ? Buffer.from('other render') : bytes);
  assert.ok(bytes.length <= 160 * 1024, 'thumbnail byte budget');
  const sourceZip = await createSourceArchive(root, record, await filesBelow(path.join(root, 'public')));
  const files = unzipSync(sourceZip);
  const text = (name) => Buffer.from(files[name]).toString('utf8');
  const inventory = Object.keys(files).sort();
  const manifest = JSON.parse(text('manifest.json'));
  assert.equal(manifest.showcase, id);
  assert.deepEqual(manifest.files, inventory);
  assert.equal(manifest.glbDependency, false);
  assert.deepEqual(inventory.filter((name) => name.startsWith('assets/')), [`assets/${thumbnail}`]);
  assert.equal(sha256(files[`assets/${thumbnail}`]), digest);
  assert.ok(!inventory.some((name) => /\.(?:glb|gltf|obj|zip)$/.test(name)), 'no mesh or embedded ZIP');
  assert.ok(inventory.filter((name) => name.startsWith('src/demos/')).every((name) =>
    name === 'src/demos/registry.ts' || name.startsWith(`src/demos/${id}/`)), 'no foreign exhibit source');
  const source = text(factoryPath);
  assert.match(source, /Independent procedural Three\.js study by Hoài Nhớ \(github\.com\/hoainho\)/);
  assert.match(source, /Canon Camera Museum body specifications.*dslr886_en\.pdf/);
  assert.match(source, /Canon Camera Museum body entry.*dslr886\.html/);
  assert.match(source, /Canon Asia EVF-DC2 product overview.*evf-dc2\/main\/product/);
  assert.match(source, /Canon Camera Museum lens specifications.*ef453\.html/);
  assert.match(source, /35° LCD action are illustrative/);
  assert.match(source, /Not affiliated with or endorsed by Canon/);
  assert.match(source, /No photographs, manufacturer artwork, brand graphics or sourced mesh data/);

  const extracted = await mkdtemp(path.join(tmpdir(), 'eos-m6-mark-ii-source-'));
  t.after(() => rm(extracted, { recursive: true, force: true }));
  for (const [name, data] of Object.entries(files)) {
    const output = path.resolve(extracted, name);
    assert.ok(output.startsWith(extracted + path.sep), 'only relative package paths');
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, data);
  }
  await symlink(path.join(root, 'node_modules'), path.join(extracted, 'node_modules'), 'dir');
  const run = spawnSync('npm', ['run', 'build'], { cwd: extracted, encoding: 'utf8' });
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.ok((await readdir(path.join(extracted, 'dist', 'assets'))).some((asset) => asset.endsWith('.js')));
  const [portable, gallery] = await Promise.all([import(path.join(extracted, factoryPath)), import(path.join(root, factoryPath))]);
  const portableModel = portable.createEosM6MarkIIModel();
  const galleryModel = gallery.createEosM6MarkIIModel();
  for (const part of ['Camera body', 'Tilting LCD', 'EF-M 15–45 zoom', 'EVF-DC2 finder']) {
    for (const corner of ['min', 'max']) {
      const point = (model) => new Box3().setFromObject(model.getObjectByName(part), true)[corner];
      assert.ok(new Vector3().subVectors(point(portableModel), point(galleryModel)).length() < 1e-6, `${part} ${corner}`);
    }
  }
  t.diagnostic(JSON.stringify({ archiveBytes: sourceZip.length, sha256: sha256(sourceZip), inventory }));
});

test('Delivery: delivery surface', async (t) => {
  const server = await startPagesServer(dist);
  t.after(() => server.close());
  const url = `/demo/${id}/`;
  const fetchPath = (name, options) => fetch(server.origin + name, options);
  const response = await fetchPath(negative === 'route' ? `${url}wrong` : url);
  assert.equal(response.status, 200, 'canonical camera HTML must exist');
  const pageHead = Buffer.from(await response.arrayBuffer()).subarray(0, 16_384).toString('utf8');
  assert.match(pageHead, /<title>[^<]*EOS M6 Mark II[^<]*<\/title>/);
  assert.match(pageHead, /rel="canonical" href="https:\/\/img2threejs\.io\/demo\/eos-m6-mark-ii\/"/);
  const metadata = Object.fromEntries(Array.from(pageHead.matchAll(/<meta property="(og:[^"]+)" content="([^"]+)"/g), ([, key, value]) => [key, value]));
  assert.match(metadata['og:title'], /EOS M6 Mark II/);
  assert.ok(metadata['og:description'].length >= 50 && metadata['og:description'].length <= 200);
  assert.equal(metadata['og:url'], `https://img2threejs.io${url}`);
  const { fallback } = await readJson(path.join(root, 'scripts/share-cards.json'));
  assert.equal(metadata['og:image'], `https://img2threejs.io/${fallback.file}`);
  assert.equal(metadata['og:image:width'], '1200');
  assert.equal(metadata['og:image:height'], '630');
  assert.equal(metadata['og:image:alt'], fallback.alt);
  assert.match(await (await fetchPath('/sitemap.xml')).text(), /https:\/\/img2threejs\.io\/demo\/eos-m6-mark-ii\//);
  const home = await (await fetchPath('/')).text();
  assert.ok(!home.includes(metadata['og:image']), 'home keeps its own share image');
  const donate = await fetchPath('/donate.html', { redirect: 'manual' });
  assert.equal(donate.status, 200);
  const manifest = await (await fetchPath('/source/index.json')).json();
  const archive = manifest.archives[id];
  const filename = `${id}-source.zip`;
  assert.equal(manifest.schemaVersion, 1);
  assert.match(manifest.tag, /^showcase-sources-[a-f0-9]{64}$/);
  assert.equal(archive.filename, filename);
  assert.equal(archive.url, `https://github.com/img2threejs/img2threejs-showcase/releases/download/${manifest.tag}/${filename}`);
  assert.equal((await fetchPath(`/source/${filename}`)).status, 404, 'no ZIP served from Pages');
  const staged = path.join(root, '.release/showcase-sources', filename);
  assert.equal(archive.bytes, (await stat(staged)).size);
  assert.equal(archive.sha256, sha256(await readFile(staged)));
  t.diagnostic(JSON.stringify({ canonical: metadata['og:url'], fallback: metadata['og:image'], archive }));
});
