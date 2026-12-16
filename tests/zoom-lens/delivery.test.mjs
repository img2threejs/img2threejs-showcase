import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import test from 'node:test';
import { startPagesServer } from '../share/pages-server.mjs';
import { parseHead } from '../../scripts/share-html.mjs';

const root = new URL('../../', import.meta.url);
const json = async name => JSON.parse(await readFile(new URL(name, root), 'utf8'));
const title = 'VELUN Modular Zoom Lens';
const desc = 'Lift the VELUN zoom lens cap to inspect its layered glass and seven-leaf iris. The optical layout is illustrative, not a measured prescription.';
const ogPath = '/og-fallback.899f6df25e.jpg';
const location = '/demo/zoom-lens/';
const webp = 'references/zoom-lens.webp';
const canonical = `https://img2threejs.io${location}`;
const text = async name => readFile(new URL(name, root), 'utf8');
const sha = value => createHash('sha256').update(value).digest('hex');

function verifyShare(html, policy) {
  const { entries, jsonLd } = parseHead(html);
  const tags = {
    '<title>': `${title} — img2threejs`, description: desc, canonical,
    'og:image': `https://img2threejs.io${ogPath}`, 'og:image:secure_url': `https://img2threejs.io${ogPath}`,
    'og:image:width': '1200', 'og:image:height': '630',
    'twitter:card': 'summary_large_image',
  };
  for (const [name, expected] of Object.entries(tags)) {
    const found = entries.get(name) ?? [];
    assert.deepEqual(found.map(tag => tag.value), [expected], `zoom head ${name} identity`);
    assert(Buffer.byteLength(html.slice(0, found[0].end)) <= 16384, `${name} within head read limit`);
  }
  // This site's Twitter cards inherit og:image; an explicit override must use the same image.
  const twitterImage = entries.get('twitter:image') ?? [];
  assert(twitterImage.length <= 1 && twitterImage.every(tag => tag.value === tags['og:image'] &&
    Buffer.byteLength(html.slice(0, tag.end)) <= 16384), 'Twitter must use the same shared card');
  assert(!html.includes('og-cover.png'), 'home cover does not leak into the demo head');
  assert.equal(jsonLd.length, 1, 'one JSON-LD script');
  const data = JSON.parse(jsonLd[0])['@graph'].filter(node => node['@type'] === 'WebPage');
  assert.equal(data.length, 1, 'one JSON-LD WebPage');
  assert.equal(data[0].name, title);
  assert.equal(data[0].url, canonical);
  assert.match(policy.fallbackCard['zoom-lens'], /Owner-approved shared fallback/);
  assert.equal(policy.cards['zoom-lens'], undefined);
}

test('zoom share identity', async () => {
  const bad = process.env.ZOOM_NEGATIVE === 'eos-head';
  verifyShare(await text(`dist/demo/${bad ? 'eos-m6-lens-studio' : 'zoom-lens'}/index.html`), await json('scripts/share-cards.json'));
  const sitemap = await text('dist/sitemap.xml');
  assert.equal(sitemap.split(`<loc>${canonical}</loc>`).length - 1, 1);
  const data = await json('dist/demos.json');
  const matches = data.demos.filter(x => x.id === 'zoom-lens');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].title, title);
  assert.equal(matches[0].shareUrl, canonical, 'dedicated canonical URL published');
  assert.equal(matches[0].url, 'https://img2threejs.io/#/demo/zoom-lens', 'legacy URL published');
  const server = await startPagesServer(new URL('dist/', root).pathname);
  try {
    const response = await fetch(new URL(`${location.slice(0, -1)}?ref=local`, server.origin), { redirect: 'manual' });
    assert.equal(response.status, 301);
    assert.equal(response.headers.get('location'), `${location}?ref=local`);
    const page = await fetch(new URL(location, server.origin));
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>VELUN Modular Zoom Lens/);
    const image = await fetch(new URL(webp, server.origin));
    assert.equal(image.headers.get('content-type'), 'image/webp');
    await image.arrayBuffer();
  } finally { await server.close(); }
});

async function sizes(dir, prefix = '') {
  const result = new Map();
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const key = prefix + entry.name;
    const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
    if (entry.isDirectory()) for (const [name, size] of await sizes(url, key + '/')) result.set(name, size);
    else {
      assert(entry.isFile(), `Unexpected Pages artifact: ${key}`);
      result.set(key, (await lstat(url)).size);
    }
  }
  return result;
}

test('zoom byte envelope', async () => {
  const dist = new URL('dist/', root);
  const base = Number(process.env.BASE_DIST_BYTES?.replaceAll(',', ''));
  assert(Number.isSafeInteger(base) && base > 0, 'Set BASE_DIST_BYTES from the clean parent Pages check');
  const files = await sizes(dist);
  if (process.env.ZOOM_NEGATIVE === 'over-budget') {
    const actual = [...files.values()].reduce((a, b) => a + b, 0);
    files.set('qa-fixture-padding.txt', base - actual + 131073);
  }
  const total = [...files.values()].reduce((a, b) => a + b, 0);
  assert(total - base <= 131072, `Published byte delta expected ≤131072; got ${total - base}`);
  assert(total <= 1_000_000_000, `Pages limit: ${total}`);
  assert(![...files.keys()].some(name => /^og\/zoom-lens\./.test(name)), 'No derivative OG card');
  assert.deepEqual([...files.keys()].filter(name => name.startsWith('source/')), ['source/index.json']);
  const image = await readFile(new URL(webp, dist));
  const ref = await json('tests/zoom-lens/reference.json');
  assert.equal(sha(image), ref.sha256['thumbnail.webp']);
  assert.equal(image.byteLength, 17182);
  assert(image.byteLength <= 32 * 1024 && image.byteLength <= 800 * 1024);
  assert.equal(image.subarray(0, 4).toString(), 'RIFF');
  assert.equal(image.subarray(8, 16).toString(), 'WEBPVP8 ');
  assert.deepEqual([image.readUInt16LE(26) & 0x3fff, image.readUInt16LE(28) & 0x3fff], [640, 560]);
  const chunks = [...files.keys()].filter(name => /^assets\/createZoomLensModel-.*\.js$/.test(name));
  assert.equal(chunks.length, 1, 'one lazy subject chunk');
  const chunk = await readFile(new URL(chunks[0], dist));
  console.log(JSON.stringify({ base, total, increment: total - base, files: files.size, thumbnail: image.byteLength,
    chunk: chunks[0], chunkRaw: chunk.byteLength, chunkGzip: gzipSync(chunk).byteLength }));
});
