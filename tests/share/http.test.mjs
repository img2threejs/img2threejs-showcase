import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'vite';
import { startPagesServer } from './pages-server.mjs';

const agents = ['facebookexternalhit/1.1', 'Twitterbot/1.0', 'Slackbot-LinkExpanding 1.0', 'Discordbot/2.0'];
const dist = path.resolve(process.env.SHARE_DIST ?? 'dist');
let server, catalog, site;
before(async () => {
  const vite = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false }, define: { 'import.meta.env.DEV': 'false' } });
  try {
    ({ shareCatalog: catalog } = await vite.ssrLoadModule('/src/share-catalog.ts'));
    ({ SITE_URL: site } = await vite.ssrLoadModule('/src/site-data.ts'));
  }
  finally { await vite.close(); }
  server = await startPagesServer(dist);
});
after(() => server?.close());

test('strict server serves directory indexes and preserves queries without a SPA fallback', async () => {
  const redirect = await fetch(`${server.origin}/living-room?x=1`, { redirect: 'manual' });
  assert.equal(redirect.status, 301);
  assert.equal(new URL(redirect.headers.get('location'), redirect.url).href, `${server.origin}/living-room/?x=1`);
  assert.match((await fetch(`${server.origin}/living-room/index.html`)).headers.get('content-type'), /^text\/html/);
  assert.equal((await fetch(`${server.origin}/demo/nope/`)).status, 404);
  assert.equal((await fetch(`${server.origin}/og/missing.jpg`)).status, 404);
});

for (const agent of agents) {
  test(`${agent} gets actual per-demo heads and bound image bytes without JavaScript`, async () => {
    const options = { headers: { 'user-agent': agent }, redirect: 'manual' };
    const imageReads = new Set();
    let inputs;
    for (const entry of catalog) {
      const { id } = entry;
      const url = `${server.origin}/demo/${id}/`;
      const redirect = await fetch(`${url.slice(0, -1)}?x=1`, options);
      assert.equal(redirect.status, 301, `${id}: slash redirect`);
      assert.equal(new URL(redirect.headers.get('location'), redirect.url).href, `${url}?x=1`, id);
      const response = await fetch(url, options);
      assert.equal(response.status, 200, id);
      assert.match(response.headers.get('content-type'), /^text\/html/);
      const { checkDemoHtml, checkImage, sha256 } = await import('../../scripts/check-share-pages.mjs');
      const { expectedDemo, loadShareInputs } = await import('../../scripts/share-pages.mjs');
      inputs ??= await loadShareInputs(dist, { catalog, site });
      const expected = expectedDemo(entry, inputs);
      const diagnostics = checkDemoHtml(await response.text(), expected);
      assert.deepEqual(diagnostics, [], `${id}: ${diagnostics.join('; ')}`);
      const image = expected.image;
      if (!imageReads.has(image.file)) {
        const served = await fetch(new URL(image.file, server.origin), options);
        assert.equal(served.status, 200, image.file);
        assert.equal(served.headers.get('content-type'), image.type);
        const bytes = Buffer.from(await served.arrayBuffer());
        assert.deepEqual(checkImage(bytes, image), []);
        assert.equal(sha256(bytes), sha256(await readFile(path.join(dist, image.file))));
        imageReads.add(image.file);
      }
    }
    assert.equal((await fetch(`${server.origin}/demo/nope/`, options)).status, 404);
  });
}
