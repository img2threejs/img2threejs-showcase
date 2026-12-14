import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, rm, mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { checkDemoHtml, checkHome, checkImage, checkSharePages, sha256 } from './check-share-pages.mjs';
import { expectedDemo, loadShareCatalog, loadShareInputs, root, writeSharePages } from './share-pages.mjs';
import { parseHead, parseFallback } from './share-html.mjs';
import { startPagesServer } from '../tests/share/pages-server.mjs';

const cards = JSON.parse(await readFile(new URL('./share-cards.json', import.meta.url)));
const baseline = JSON.parse(await readFile(new URL('./share-home-baseline.json', import.meta.url)));
const goodJpeg = await readFile(path.join(root, 'public', cards.fallback.file));
const goodPng = await readFile(path.join(root, 'public', baseline.image.file));
const a = { id: 'a', catalog: 'three', title: 'A & B "q" <i>', blurb: 'A & B "q" <i> make up a model with enough description for the crawler to report its distinctive features.',
  updatedAt: '2026-12-14', author: 'A & C', status: 'final' };
const b = { ...a, id: 'b', title: 'Another demo', author: 'B' };
const record = { file: `b.${cards.fallback.sha256.slice(0, 10)}.jpg`, sha256: cards.fallback.sha256, basis: 'test fixture', approved: '2026-12-14' };
const site = baseline.meta.canonical;

async function fixture(t, { catalog = [a, b], cardRecords = {
  fallback: { ...cards.fallback, approval: undefined, approved: '2026-12-14' }, cards: { b: record }, fallbackCard: { a: 'test fixture' },
} } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'share-pages-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const home = await readFile(path.join(root, 'index.html'));
  await writeFile(path.join(dir, 'index.html'), home);
  await writeFile(path.join(dir, cards.fallback.file), goodJpeg);
  await writeFile(path.join(dir, baseline.image.file), goodPng);
  if (cardRecords.cards.b?.file) {
    await mkdir(path.join(dir, 'og'));
    await writeFile(path.join(dir, 'og', record.file), goodJpeg);
  }
  const options = { catalog, site, cards: cardRecords };
  await writeFile(path.join(dir, 'demos.json'), JSON.stringify({ schema: 1, demos: catalog.filter((entry) => entry.catalog === 'three').map(({ id }) => ({
    id, url: `${site}#/demo/${id}`, shareUrl: `${site}demo/${id}/`,
  })) }));
  const page = (id) => path.join(dir, 'demo', id, 'index.html');
  return { dir, options, page, generate: () => writeSharePages(dir, options), check: (fields) => checkSharePages(dir, { ...options, ...fields }) };
}

async function verify(run, expected) {
  assert.ok(run.includes(expected), `expected ${expected}; got ${JSON.stringify(run)}`);
}

test('parser keeps ordered duplicate tags, quoted values and raw JSON-LD', () => {
  const { entries, jsonLd } = parseHead(`<html><head><TITLE>A &amp; B</TITLE>
    <meta content='A &quot;B&quot; > C'\n property='og:title'>
    <meta property="og:title" content="other" />
    <script type="application/ld+json">{"name":"A &amp; B"}</script></head></html>`);
  assert.equal(entries.get('<title>')[0].value, 'A & B');
  assert.deepEqual(entries.get('og:title').map(({ value }) => value), ['A "B" > C', 'other']);
  assert.equal(JSON.parse(jsonLd[0]).name, 'A &amp; B');
});

test('generated fallback and render pages each have exact text, image, credit, and round-tripped JSON-LD', async (t) => {
  const f = await fixture(t);
  assert.equal(await f.generate(), 2);
  const first = await Promise.all([f.page('a'), f.page('b'), path.join(f.dir, 'sitemap.xml')].map((file) => readFile(file, 'utf8')));
  assert.equal(await f.generate(), 2);
  assert.deepEqual(await Promise.all([f.page('a'), f.page('b'), path.join(f.dir, 'sitemap.xml')].map((file) => readFile(file, 'utf8'))), first);
  const [htmlA, htmlB] = first;
  const headA = parseHead(htmlA), headB = parseHead(htmlB);
  for (const [entry, head] of [[a, headA], [b, headB]]) {
    assert.equal(head.entries.get('<title>')[0].value, `${entry.title} — img2threejs`);
    assert.equal(head.entries.get('og:title')[0].value, entry.title);
    assert.equal(head.entries.get('description')[0].value, entry.blurb);
    const node = JSON.parse(head.jsonLd[0])['@graph'].find((node) => node['@type'] === 'WebPage');
    assert.equal(node.name, entry.title);
    assert.equal(node.description, entry.blurb);
  }
  assert.deepEqual(Array.from(headA.entries).filter(([key]) => key.startsWith('og:image')).map(([, [{ value }]]) => value), [
    site + cards.fallback.file, site + cards.fallback.file, 'image/jpeg', '1200', '630', cards.fallback.alt,
  ]);
  assert.deepEqual(Array.from(headB.entries).filter(([key]) => key.startsWith('og:image')).map(([, [{ value }]]) => value), [
    site + `og/${record.file}`, site + `og/${record.file}`, 'image/jpeg', '1200', '630',
    'Rendered view of Another demo from the img2threejs showcase. Model by B.',
  ]);
  assert.deepEqual(parseFallback(htmlA).paragraphs, [a.blurb]);
  assert.deepEqual(parseFallback(htmlB).paragraphs, [b.blurb, 'Model by B.']);
  assert.ok(!htmlA.includes('og-cover.png') && !htmlB.includes('og-cover.png'));
  assert.deepEqual((await f.check({ release: true })).issues, []);
});

test('checker rejects independent head mutations with named diagnostics', async (t) => {
  const f = await fixture(t);
  await f.generate();
  const html = await readFile(f.page('a'), 'utf8');
  const render = await readFile(f.page('b'), 'utf8');
  const json = parseHead(html).jsonLd[0];
  const mutatePage = (mutate) => {
    const graph = JSON.parse(json);
    mutate(graph['@graph'].find((node) => node['@type'] === 'WebPage'));
    return html.replace(json, () => JSON.stringify(graph).replaceAll('<', '\\u003c'));
  };
  const cases = [
    ['V2 a: <title>', html.replace(/<title>[^<]+<\/title>/, '<title>Another demo — img2threejs</title>')],
    ['V2 a: canonical', html.replace('rel="canonical" href="https://img2threejs.io/demo/a/"', 'rel="canonical" href="https://img2threejs.io/demo/b/"')],
    ['V2 a: og:title', html.replace(/property="og:title" content="[^"]*"/, `property="og:title" content="${baseline.meta['og:title']}"`)],
    ['V2 a: og:image', html.replaceAll(site + cards.fallback.file, site + `og/${record.file}`)],
    ['V3 a: og-cover.png', html.replaceAll(site + cards.fallback.file, baseline.meta['og:image'])],
    ['V3 a: twitter:title', html.replace('</head>', '<meta name="twitter:title" content="stale"></head>')],
    ['V2 a: og:locale', html.replace(/<meta property="og:locale"[^>]*>/, '')],
    ['V2 a: og:locale', html.replace('</head>', '<meta property="og:locale" content="en_US"></head>')],
    ['V3 a: og:surprise', html.replace('</head>', '<meta property="og:surprise" content="x"></head>')],
    ['V5 a: required tag after byte 16384', html.replace(/(<meta property="og:locale"[^>]*>)/, `<!--${'é'.repeat(8192)}-->$1`)],
    ['V4 a: description', mutatePage((page) => { page.description = 'wrong page description'; })],
    ['V4 a: isPartOf', mutatePage((page) => { delete page.isPartOf; })],
  ];
  assert.deepEqual((await f.check()).issues, []);
  for (const [diagnostic, bad] of cases) {
    assert.notEqual(bad, html, diagnostic);
    await writeFile(f.page('a'), bad);
    await verify((await f.check()).issues, diagnostic);
  }
  await writeFile(f.page('a'), html);
  await writeFile(f.page('b'), render.replace('Model by B."', 'A model."'));
  await verify((await f.check()).issues, 'V2 b: og:image:alt');
  await writeFile(f.page('b'), render);
  await rm(f.page('b'));
  await verify((await f.check()).issues, 'V1 b: missing page');
  await mkdir(path.dirname(f.page('other')));
  await writeFile(f.page('other'), html);
  await verify((await f.check()).issues, 'V1 other: extra page');
});

test('invalid catalog never writes output; scaffold gets the site description', async (t) => {
  const f = await fixture(t);
  for (const [entry, rule] of [
    [{ ...a, id: '../unsafe' }, /C1 \.\.\/unsafe: unsafe id/], [a, /C1 a: duplicate id/],
    [{ ...b, title: '   ' }, /C2 b: title/], [{ ...b, title: 'TODO replace title' }, /C2 b: title/],
    [{ ...b, shareDescription: 'short' }, /C3 b: shareDescription/],
    [{ ...b, updatedAt: '2026-02-30' }, /C4 b: updatedAt/],
  ]) {
    await assert.rejects(writeSharePages(f.dir, { ...f.options, catalog: [a, entry] }), rule);
    assert.ok(!(await readdir(f.dir)).some((name) => name === 'demo' || name === 'sitemap.xml'));
  }
  const input = { ...f.options, catalog: [a, { ...b, status: 'placeholder', blurb: 'TODO: replace the scaffolded blurb.' }] };
  await writeSharePages(f.dir, input);
  const head = parseHead(await readFile(f.page('b'), 'utf8'));
  assert.equal(head.entries.get('og:description')[0].value, baseline.meta.description);
  assert.deepEqual((await checkSharePages(f.dir, input)).issues, []);
});

test('structure probe rejects JPEG/PNG header-only, spoofed bytes, wrong size, 120001 bytes and wrong digest', () => {
  const fallback = { ...cards.fallback, id: 'fallback', width: 1200, height: 630, type: 'image/jpeg' };
  const pin = (bytes, image = fallback) => ({ ...image, sha256: sha256(bytes),
    file: image.type === 'image/jpeg' ? `og-fallback.${sha256(bytes).slice(0, 10)}.jpg` : image.file, bytes: bytes.length });
  assert.deepEqual(checkImage(goodJpeg, fallback), []);
  assert.deepEqual(checkImage(goodPng, baseline.image), []);
  const sos = goodJpeg.indexOf(Buffer.from([0xff, 0xda]));
  assert.ok(sos > 0);
  const headerJpeg = goodJpeg.subarray(0, sos + 2 + goodJpeg.readUInt16BE(sos + 2));
  assert.match(checkImage(headerJpeg, pin(headerJpeg))[0], /^V7a fallback:/);
  const headerPng = goodPng.subarray(0, 33);
  assert.match(checkImage(headerPng, pin(headerPng, baseline.image))[0], /^V7a home: missing PNG IEND/);
  const fake = Buffer.from('<html>not a jpeg</html>');
  assert.match(checkImage(fake, pin(fake))[0], /^V7a fallback: not a JPEG/);
  assert.match(checkImage(goodJpeg, { ...fallback, width: 1199 })[0], /^V7a fallback: expected/);
  const app = Buffer.alloc(120001 - goodJpeg.length);
  app.writeUInt16BE(0xffe2); app.writeUInt16BE(app.length - 2, 2);
  const big = Buffer.concat([goodJpeg.subarray(0, 2), app, goodJpeg.subarray(2)]);
  assert.match(checkImage(big, pin(big))[0], /^V7a fallback: 120001 bytes/);
  assert.match(checkImage(goodJpeg, { ...fallback, sha256: 'f'.repeat(64) })[0], /^V7b fallback: sha256/);
});

test('home baseline is independent of the source head; sitemap rejects a stray location', async (t) => {
  const f = await fixture(t);
  await f.generate();
  assert.deepEqual(await checkHome(f.dir, baseline), []);
  const homePath = path.join(f.dir, 'index.html');
  const sourceCopy = path.join(f.dir, 'source-index.html');
  const shell = await readFile(homePath, 'utf8');
  const bad = shell.replace(/(<meta name="twitter:title" content=")[^"]+/, '$1Another valid title');
  await writeFile(sourceCopy, bad);
  await writeFile(homePath, bad);
  assert.deepEqual(await checkHome(f.dir, baseline), ['V9 home: twitter:title']);
  const sitemapPath = path.join(f.dir, 'sitemap.xml');
  await writeFile(sitemapPath, (await readFile(sitemapPath, 'utf8')).replace('</urlset>', '<url><loc>https://img2threejs.io/stray/</loc></url></urlset>'));
  await verify((await f.check({ only: 'V10' })).issues, 'V10 sitemap: loc set differs');
});

test('served swapped heads and HTML masquerading as JPEG fail even with status 200', async (t) => {
  const f = await fixture(t);
  await f.generate();
  const server = await startPagesServer(f.dir);
  t.after(() => server.close());
  const expected = expectedDemo(a, await loadShareInputs(f.dir, f.options));
  const url = `${server.origin}/demo/a/`;
  assert.deepEqual(checkDemoHtml(await (await fetch(url)).text(), expected), []);
  await writeFile(f.page('a'), await readFile(f.page('b')));
  const swapped = await fetch(url);
  assert.equal(swapped.status, 200);
  await verify(checkDemoHtml(await swapped.text(), expected), 'V2 a: canonical');
  const image = `${server.origin}/${cards.fallback.file}`;
  assert.deepEqual(checkImage(Buffer.from(await (await fetch(image)).arrayBuffer()), expected.image), []);
  await writeFile(path.join(f.dir, cards.fallback.file), '<html>not an image</html>');
  const spoofed = await fetch(image);
  assert.equal(spoofed.status, 200);
  assert.equal(spoofed.headers.get('content-type'), 'image/jpeg');
  assert.match(checkImage(Buffer.from(await spoofed.arrayBuffer()), expected.image)[0], /^V7a fallback: not a JPEG/);
});

test('a new catalog demo gets a page, fallback card and canonical share URL without owner records', async (t) => {
  const { catalog } = await loadShareCatalog();
  const id = 'new-catalog-fixture';
  const f = await fixture(t, { catalog: [...catalog, { ...a, id }], cardRecords: cards });
  assert.equal(await f.generate(), catalog.length + 1);
  const html = await readFile(f.page(id), 'utf8');
  const { entries } = parseHead(html);
  assert.equal(entries.get('og:image')[0].value, site + cards.fallback.file);
  assert.match(await readFile(path.join(f.dir, 'sitemap.xml'), 'utf8'), new RegExp(`<loc>${site}demo/${id}/</loc>`));
  const demos = JSON.parse(await readFile(path.join(f.dir, 'demos.json'), 'utf8'));
  const added = demos.demos.find((entry) => entry.id === id);
  assert.equal(added.shareUrl, `${site}demo/${id}/`);
  assert.deepEqual((await f.check()).issues, []);
  delete added.shareUrl;
  await writeFile(path.join(f.dir, 'demos.json'), JSON.stringify(demos));
  await verify((await f.check({ only: 'V11' })).issues, `V11 ${id}: shareUrl missing`);
  await rm(f.page(id));
  await verify((await f.check({ only: 'V1' })).issues, `V1 ${id}: missing page`);
});

test('release requires recorded reasons and byte-bound provenance; revocation changes the page to fallback', async (t) => {
  const f = await fixture(t);
  await f.generate();
  const manifest = f.options.cards;
  assert.deepEqual((await f.check({ release: true })).issues, []);
  delete manifest.fallbackCard.a;
  const ordinary = await f.check();
  assert.deepEqual(ordinary.issues, []);
  assert.deepEqual(ordinary.partition.unrecorded, ['a']);
  await verify((await f.check({ release: true })).issues, 'V8 a: not recorded');
  manifest.fallbackCard.a = 'test fixture';
  const fallback = manifest.fallback;
  delete manifest.fallback;
  await verify((await f.check({ release: true })).issues, 'V8 fallback: not recorded');
  manifest.fallback = fallback;
  const [input, pin] = Object.entries(fallback.inputs)[0];
  const changed = Buffer.from(await readFile(path.join(root, input)));
  changed[0] ^= 1;
  fallback.inputs = { ...fallback.inputs, [input]: sha256(changed) };
  await verify((await f.check({ release: true })).issues, `V8 fallback: input changed ${input}`);
  fallback.inputs[input] = pin;
  const imagePath = path.join(f.dir, fallback.file);
  const image = Buffer.from(goodJpeg);
  image[10] ^= 1;
  await writeFile(imagePath, image);
  assert.ok((await f.check()).issues.some((issue) => issue.startsWith('V7b fallback: sha256')));
  await writeFile(imagePath, goodJpeg);
  manifest.fallbackCard.b = 'test fixture';
  await verify((await f.check()).issues, 'V8 b: in both lists');
  delete manifest.cards.b;
  await verify((await f.check()).issues, 'V8 b: card without clearance');
  await rm(path.join(f.dir, 'og', record.file));
  await f.generate();
  assert.deepEqual((await f.check({ release: true })).issues, []);
  assert.equal(parseHead(await readFile(f.page('b'), 'utf8')).entries.get('og:image')[0].value, site + fallback.file);
});
