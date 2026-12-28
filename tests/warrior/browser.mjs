// Real-browser check of the Reload cover on a production build: it belongs to the Warrior's page and to no other.
// CHROME=<chromium binary> [DIST=dist] [EVIDENCE=<directory for screenshots>] node --import tsx --test tests/warrior/browser.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { launchChrome } from '../../scripts/make-og-demo.mjs';
import { startPagesServer } from '../share/pages-server.mjs';

const TIMEOUT = 300_000;
const dist = path.resolve(process.env.DIST ?? 'dist');
const cover = '[data-warrior-reload]';
let server, browser;

before(async () => {
  server = await startPagesServer(dist, { shell: path.join(dist, 'index.html') });
  browser = await launchChrome();
});
after(async () => { await browser?.close(); await server?.close(); });

// Holds the Warrior's data until `answer(status)`; later requests go through.
async function visit(run) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    let answer, asked;
    const held = new Promise((resolve) => { answer = resolve; });
    const requested = new Promise((resolve) => { asked = resolve; });
    let first = true;
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== server.origin) return route.abort();
      if (!first || !/surfaceData/.test(url.pathname)) return route.continue();
      first = false;
      asked();
      return route.fulfill({ status: await held, body: '' });
    });
    await page.goto(`${server.origin}/?quality=low#/demo/warrior?view`, { waitUntil: 'domcontentloaded' });
    await requested;
    await run(page, answer);
  } finally { await context.close(); }
}

const open = (page, id) => page.evaluate((hash) => { window.location.hash = hash; }, `#/demo/${id}`);
const title = (page, text) => page.waitForFunction((name) => document.querySelector('.demo-page h2')?.textContent.includes(name),
  text, { timeout: TIMEOUT });
const drawn = (page) => page.waitForFunction(() => window.__IMG2THREEJS_READY__ === true && !document.querySelector('.ldr:not([data-warrior-reload])'),
  null, { timeout: TIMEOUT });
const covers = (page) => page.locator(cover).count();
// The return may reload the page once, so this waits for an outcome: the whole figure or the cover.
const returned = async (page) => {
  await open(page, 'warrior');
  await page.waitForFunction((selector) => document.querySelector(selector) || (window.__IMG2THREEJS_READY__ === true
    && !document.querySelector('.ldr') && document.querySelector('.demo-page h2')?.textContent.includes('Mouse Warrior')
    && window.__IMG2THREEJS_VIEWER__?.partManifest().parts.length === 48), cover, { timeout: TIMEOUT });
  assert.equal(await covers(page), 0, 'cover on return');
};
const picture = async (page, name) => {
  if (process.env.EVIDENCE) await page.screenshot({ path: path.join(process.env.EVIDENCE, `${name}.png`) });
};

test('leaving before the data fails: the next study stays uncovered, and the Warrior loads on return', { timeout: TIMEOUT }, () =>
  visit(async (page, answer) => {
    await open(page, 'dualsense');
    await title(page, 'DualSense');
    const refused = page.waitForResponse((response) => /surfaceData/.test(response.url()));
    answer(503);
    await refused;
    await page.waitForTimeout(1500);
    assert.equal(await covers(page), 0, 'cover on the other study after the late failure');
    await drawn(page);
    assert.equal(await covers(page), 0, 'cover on the other study once it is drawn');
    await picture(page, 'other-study');
    await returned(page);
    await picture(page, 'return');
  }));

test('leaving with the cover visible: it goes with the page and is gone on return', { timeout: TIMEOUT }, () =>
  visit(async (page, answer) => {
    answer(503);
    await page.waitForSelector(cover, { timeout: TIMEOUT });
    await picture(page, 'cover');
    await open(page, 'dualsense');
    await title(page, 'DualSense');
    assert.equal(await covers(page), 0, 'cover on the other study');
    await returned(page);
  }));
