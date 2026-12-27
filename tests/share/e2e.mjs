import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startPagesServer } from './pages-server.mjs';
import { expectedDemo, loadShareCatalog, loadShareInputs } from '../../scripts/share-pages.mjs';
import { FALLBACK_INPUTS, FALLBACK_TEMPLATE, launchChrome, sha256, writeFallback, writeRenderCard } from '../../scripts/make-og-demo.mjs';

const TIMEOUT = 180_000;
const A = 'bmx-endurance', B = 'warhauler';
const shells = new Map([
  ['man-robot-studio', { root: '.robot-studio', canvas: '#robot-canvas canvas', ready: '#robot-header-state[data-state=ready]', bad: '#robot-header-state[data-state=error]' }],
  ['coffee-house', { root: '.pixi-showcase', canvas: '#pixi-canvas-root canvas', ready: '.pixi-showcase[data-state=ready]', bad: '.pixi-showcase[data-state=error]' }],
  ['eos-m6-lens-studio', { root: '#eos-m6-lens-studio', canvas: '#eos-m6-lens-studio #scene', ready: '#eos-m6-lens-studio[data-ready=yes]', bad: '#eos-m6-lens-studio #wait.error' }],
  ['dragon-revolver', { root: '#dragon-revolver', canvas: '#dragon-revolver #stage canvas', ready: '#dragon-revolver[data-ready=yes]', bad: '#dragon-revolver #wait.error' }],
  ['serpent-katana', { root: '#serpent-katana', canvas: '#serpent-katana #stage canvas', ready: '#serpent-katana[data-ready=yes]', bad: '#serpent-katana #wait.error' }],
]);
const standalone = new Map(Object.entries({ phoenix: '/phoenix/', 'skybound-adventure': '/skybound-adventure.html',
  'iphone-duo': '/iphone-duo.html#explore', 'warm-modern-house': '/warm-modern-house/', 'living-room': '/living-room/',
  'modern-bedroom': '/modern-bedroom/', greenvale: '/greenvale.html' }));
const demo = (id) => `/demo/${id}/`;
const sorted = (values) => [...values].sort();

export async function bitmapInfo(page, bytes, type, sample = false) {
  return page.evaluate(async ({ base64, type, sample }) => {
    const data = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([data], { type }));
    try {
      const { width, height } = bitmap;
      if (!sample) return { width, height };
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext('2d');
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(0, 0, width, height).data;
      let nonFlat = false;
      for (let i = 4; i < pixels.length && !nonFlat; i += 4) {
        nonFlat = pixels[i] !== pixels[0] || pixels[i + 1] !== pixels[1] || pixels[i + 2] !== pixels[2];
      }
      return { width, height, nonFlat };
    } finally { bitmap.close(); }
  }, { base64: bytes.toString('base64'), type, sample });
}

export async function waitForDemoReady(page, id, { timeout = TIMEOUT, flat = true } = {}) {
  const special = shells.get(id);
  if (special) {
    const root = page.locator(special.root);
    await root.waitFor({ timeout });
    const found = await root.getAttribute('data-demo-id');
    if (found !== id) throw new Error(`model mismatch (${found})`);
    const state = await page.locator(`${special.ready}, ${special.bad}`).first().waitFor({ timeout }).catch(() => false);
    if (state === false || await page.locator(special.bad).count()) throw new Error('not ready');
  } else {
    const readiness = await page.waitForFunction(() => {
      const parts = window.__IMG2THREEJS_PARTS__;
      if (!parts) return false;
      return parts.prewarm === 'failed' || (['none', 'ok'].includes(parts.prewarm) && !document.querySelector('.ldr'));
    }, null, { timeout }).catch(() => false);
    const found = await page.evaluate(() => window.__IMG2THREEJS_PARTS__?.model);
    if (found !== undefined && found !== id) throw new Error(`model mismatch (${found})`);
    if (!readiness) throw new Error('not ready');
    const diagnostic = await page.evaluate(async (expected) => {
      const data = window.__IMG2THREEJS_PARTS__;
      if (data.model !== expected) return `model mismatch (${data.model})`;
      if (data.prewarm === 'failed') return 'prewarm failed';
      if (!(data.subject?.triangles > 0)) return 'no subject geometry';
      const frame = data.frame;
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      return data.frame > frame ? null : 'no frame drawn';
    }, id);
    if (diagnostic) throw new Error(diagnostic);
    if (id === 'monster-tree') await page.locator('.groot-local-readiness[data-ready=true]').waitFor({ state: 'attached', timeout });
  }
  const canvas = page.locator(special?.canvas ?? '#demo-canvas-mount canvas');
  await canvas.waitFor({ timeout });
  if (flat) {
    const result = await bitmapInfo(page, await canvas.screenshot({ timeout }), 'image/png', true);
    if (!result.nonFlat) throw new Error('flat capture');
  }
  return canvas;
}

let failures = 0;
async function step(name, run) {
  try {
    const evidence = await run();
    console.log(`PASS ${name}${evidence === undefined ? '' : `: ${evidence}`}`);
  } catch (error) {
    failures++;
    console.error(`FAIL ${name}: ${error.message}`);
  }
}

async function withPage(browser, origin, options, run) {
  const { sink = false, reducedMotion = 'reduce', route } = options;
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion, serviceWorkers: 'block' });
  const events = [], requests = { answered: 0, blocked: 0 };
  const externalResponses = [];
  try {
    await context.route('**/*', async (intercept) => {
      const request = intercept.request();
      const url = new URL(request.url());
      if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) {
        if (!route || !(await route(intercept, url))) await intercept.continue();
      } else if (sink && url.hostname === 'www.googletagmanager.com' && url.pathname === '/gtag/js') {
        requests.answered++;
        await intercept.fulfill({ body: '', contentType: 'application/javascript' });
      } else {
        requests.blocked++;
        await intercept.abort();
      }
    });
    if (sink) {
      context.on('response', (response) => {
        const url = new URL(response.url());
        if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== origin) externalResponses.push(response);
      });
      await context.exposeBinding('recordEvent', ({ frame }, entry) => events.push({ url: frame.url(), ...entry }));
    }
    await context.addInitScript(({ sink }) => {
      window.__shareShows = [];
      window.addEventListener('pageshow', (event) => window.__shareShows.push(event.persisted));
      // Skip only the existing Groot tutorial in this browser profile, not the game or its input assertions.
      localStorage.setItem('groot:forest-ftue:v1', 'done');
      localStorage.setItem('groot:render-scale:v1', '0.7');
      if (sink) {
        const data = [];
        data.push = function (...entries) {
          for (const entry of entries) {
            if (entry[0] === 'event') void window.recordEvent({ name: entry[1], payload: entry[2], documentUrl: location.href });
          }
          return Array.prototype.push.apply(this, entries);
        };
        window.dataLayer = data;
      }
    }, { sink });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const result = await run(page, { context, events, requests });
    for (const response of externalResponses) {
      assert.equal(new URL(response.url()).hostname, 'www.googletagmanager.com', 'unexpected off-origin response');
      assert.equal(await response.serverAddr(), null, 'gtag.js must be fulfilled by the test, not the network');
    }
    return result;
  } finally { await context.close(); }
}

async function open(page, origin, address, landing = address) {
  const response = await page.goto(origin + address, { waitUntil: 'domcontentloaded', timeout: TIMEOUT });
  assert.ok(!response || response.ok(), `${address}: HTTP ${response?.status()}`);
  if (landing !== address) await page.waitForURL(origin + landing, { waitUntil: 'commit', timeout: 15_000 });
  assert.equal(page.url(), origin + landing, 'url');
}

async function workbench(page, id) {
  await page.locator('.archive-card').first().waitFor({ state: 'attached' });
  if (id) await page.waitForFunction((id) => document.querySelector('#wb-open-full')?.href.endsWith(`/demo/${id}/`), id);
}

async function clickArchiveCard(page, id, bfcache = false) {
  const card = page.locator(`.archive-card[data-archive-id="${id}"]`);
  if (!(await card.isVisible())) await page.locator('#archive-more').click();
  await card.scrollIntoViewIfNeeded();
  // Chrome evicts a frozen page when late asset responses exceed its cache buffer. Let the
  // lazy archive requests settle after scrolling, rather than selecting the reload path by timing.
  if (bfcache) await page.waitForLoadState('networkidle', { timeout: TIMEOUT });
  await card.click();
}

async function marker(page) {
  return page.evaluate(() => (window.__shareMarker ??= Math.random().toString(36)));
}

async function lastPageshow(page, restored, mark) {
  await page.waitForFunction(() => window.__shareShows?.length > 0);
  await page.waitForFunction(() => document.readyState !== 'loading');
  const state = await page.evaluate(() => ({ persisted: window.__shareShows.at(-1), marker: window.__shareMarker,
    reasons: performance.getEntriesByType('navigation')[0]?.notRestoredReasons?.toJSON() }));
  assert.equal(state.persisted, restored, restored
    ? `document was not restored from the cache${state.reasons ? `: ${JSON.stringify(state.reasons)}` : ''}` : 'unexpected cache restore');
  if (restored) assert.equal(state.marker, mark, 'same document marker');
  else assert.notEqual(state.marker, mark, 'new document marker');
}

function monitor(page, origin) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('requestfailed', (request) => { if (request.url().startsWith(origin + '/')) errors.push(`${request.url()}: ${request.failure()?.errorText}`); });
  page.on('response', (response) => {
    if (!response.url().startsWith(origin + '/')) return;
    if (response.status() >= 400) errors.push(`${response.url()}: HTTP ${response.status()}`);
    if (response.request().resourceType() !== 'document' && response.headers()['content-type']?.startsWith('text/html')) errors.push(`${response.url()}: HTML returned for resource`);
  });
  return async () => {
    assert.deepEqual(errors, [], 'same-origin and page errors');
    assert.equal(await page.getByText('The interactive viewer could not be loaded.', { exact: false }).count(), 0);
  };
}

async function intro(browser, origin) {
  for (const [url, expected] of [['/', 'pending'], [demo(A), null]]) await step(`intro ${url}`, () =>
    withPage(browser, origin, { reducedMotion: 'no-preference', route: async (route) => {
      if (route.request().resourceType() !== 'script') return false;
      await route.abort(); return true;
    } }, async (page) => {
      await page.addInitScript(() => {
        const observer = new MutationObserver((records) => {
          if (records.some((record) => record.attributeName === 'data-intro' && record.oldValue === 'pending')
            || document.documentElement?.dataset.intro === 'pending') window.__shareIntroSeen = 'pending';
        });
        observer.observe(document, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['data-intro'] });
      });
      await open(page, origin, url);
      assert.equal(await page.evaluate(() => window.__shareIntroSeen ?? null), expected, 'parser-time intro');
    }));
}

async function boot(browser, origin, onlyIntro) {
  await intro(browser, origin);
  if (onlyIntro) return;
  for (const id of [A, ...shells.keys()]) {
    for (const legacy of [false, true]) await step(`boot-${legacy ? 'legacy' : 'path'}-${id}`, () => withPage(browser, origin, {}, async (page) => {
      await open(page, origin, legacy ? `/#/demo/${id}` : demo(id), demo(id));
      await waitForDemoReady(page, id);
    }));
  }
}

async function invariants(browser, origin) {
  for (const [name, address] of [['hash-query', `/#/demo/${A}?capture=1`], ['search-query', `/?capture=1#/demo/${A}`], ['live-hash', '/']]) {
    await step(`invariant-${name}`, () => withPage(browser, origin, {}, async (page) => {
      await open(page, origin, address);
      const mark = await marker(page);
      if (name === 'live-hash') {
        await workbench(page);
        await page.evaluate((id) => { location.hash = `#/demo/${id}`; }, A);
      }
      await page.waitForFunction((id) => window.__IMG2THREEJS_PARTS__?.model === id, A, { timeout: TIMEOUT });
      assert.equal(await marker(page), mark);
      assert.equal(page.url(), origin + (name === 'live-hash' ? `/#/demo/${A}` : address));
    }));
  }
}

async function nav(browser, origin, bfcache, dir, metadata) {
  const homeHtml = await readFile(path.join(dir, 'index.html'), 'utf8');
  const baseline = JSON.parse(await readFile(new URL('../../scripts/share-home-baseline.json', import.meta.url)));
  const input = await loadShareInputs(dir, metadata);
  assert.ok(homeHtml.includes(baseline.meta['<title>']));
  async function inspect(page, url, id, exhibit) {
    assert.equal(page.url(), origin + url, 'url');
    if (id) await waitForDemoReady(page, id);
    else await workbench(page, exhibit);
    const entry = metadata.catalog.find((entry) => entry.id === id);
    const pathDemo = url.startsWith('/demo/') ? expectedDemo(entry, input) : undefined;
    const meta = pathDemo?.meta ?? baseline.meta;
    const documentTitle = pathDemo?.meta['<title>'] ?? entry?.documentTitle ?? meta['<title>'];
    assert.deepEqual(await page.evaluate(() => ({ title: document.title,
      canonical: document.querySelector('link[rel=canonical]')?.href,
      og: ['url', 'title', 'image'].map((key) => document.querySelector(`meta[property="og:${key}"]`)?.content),
      webPage: JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)['@graph'].find((node) => node['@type'] === 'WebPage')?.url,
    })), { title: documentTitle, canonical: meta.canonical, og: [meta['og:url'], meta['og:title'], meta['og:image']], webPage: pathDemo?.canonical });
  }
  await step('nav-history', () => withPage(browser, origin, {}, async (page) => {
    await open(page, origin, demo(A)); await inspect(page, demo(A), A); const a = await marker(page);
    if (bfcache) await page.waitForLoadState('networkidle', { timeout: TIMEOUT });
    await page.locator('.back-link').click(); await inspect(page, '/'); const home = await marker(page);
    await clickArchiveCard(page, B, bfcache); await inspect(page, demo(B), B); const b = await marker(page);
    for (const [go, url, id, mark] of [['goBack', '/', null, home], ['goBack', demo(A), A, a], ['goForward', '/', null, home], ['goForward', demo(B), B, b]]) {
      if (bfcache) await page.waitForLoadState('networkidle', { timeout: TIMEOUT });
      await page[go]({ waitUntil: 'commit' }); await inspect(page, url, id); await lastPageshow(page, bfcache, mark);
    }
  }));
  for (const [address, url, id, exhibit] of [
    [`${demo(A)}index.html`, demo(A), A], [`${demo(A)}?quality=low`, `${demo(A)}?quality=low`, A],
    [`${demo(A)}#/faq`, '/#/faq'], [`${demo(A)}#/demo/${B}`, demo(B), B], [`${demo(A)}#/demo/nope`, '/'],
    [`${demo(A)}#/demo/${A}?capture=1`, `${demo(A)}#/demo/${A}?capture=1`, A],
    [`${demo(A)}?capture=1#/demo/${B}`, `/?capture=1#/demo/${B}`, B],
    ['/#/demo/nope', '/'], [`/#/x/${A}`, `/#/x/${A}`, null, A], ['/#/faq', '/#/faq'], ['/#pipeline', '/#pipeline'],
    [demo('coffee-house'), demo('coffee-house'), 'coffee-house'], [demo('eos-m6-lens-studio'), demo('eos-m6-lens-studio'), 'eos-m6-lens-studio'],
    ['/#/demo/coffee-house?capture=1', '/#/demo/coffee-house?capture=1', 'coffee-house'],
    ['/#/demo/eos-m6-lens-studio?capture=1', '/#/demo/eos-m6-lens-studio?capture=1', 'eos-m6-lens-studio'],
  ]) await step(`nav ${address}`, () => withPage(browser, origin, {}, async (page) => {
    await open(page, origin, address, url); await inspect(page, url, id, exhibit);
    await page.reload({ waitUntil: 'domcontentloaded' }); await inspect(page, url, id, exhibit);
  }));
}

async function countEvents(page, events, name, count) {
  await page.waitForFunction((key) => window.dataLayer?.some((entry) => entry[1] === key), name, { timeout: 10_000 });
  // A promise created in a previous document can stay suspended across a cache restore.
  // Wait for delivery on the Node side instead of evaluating the old binding promise.
  const deadline = Date.now() + 2_000;
  let matched = events.filter((entry) => entry.name === name);
  while (matched.length < count && Date.now() < deadline) {
    await delay(25);
    matched = events.filter((entry) => entry.name === name);
  }
  assert.equal(matched.length, count, 'count +1');
  return matched.at(-1);
}

async function liveSink(browser, origin, kind) {
  await withPage(browser, origin, { sink: true }, async (page, { events, requests }) => {
    const localScript = page.waitForResponse((response) => response.url().includes('www.googletagmanager.com/gtag/js') && response.ok(), { timeout: 10_000 });
    await open(page, origin, '/'); await workbench(page);
    const response = await localScript;
    await countEvents(page, events, 'page_view', 1);
    assert.ok(requests.answered > 0, 'gtag.js answered locally');
    assert.equal(await response.serverAddr(), null, 'no network peer for gtag.js');
  }).catch((error) => { throw new Error(`SETUP sink not live: ${error.message}`); });
  console.log(`PASS ${kind}-sink-live: home page_view = 1; gtag.js answered locally with no network peer`);
}

async function views(browser, origin, bfcache) {
  const view = (caseName, run) => step(`views-${caseName}`, () => withPage(browser, origin, { sink: true }, run));
  const location = `${origin}/demo/${A}`;
  const expectView = async (page, events, count, url, referrer) => {
    const { payload } = await countEvents(page, events, 'page_view', count);
    assert.equal(payload.page_location, url, 'page_location');
    assert.equal(payload.page_referrer, referrer, 'page_referrer');
    if (referrer === undefined) assert.equal(Object.hasOwn(payload, 'page_referrer'), false);
    return JSON.stringify(payload);
  };
  await liveSink(browser, origin, 'views');
  await view('back-home', async (page, { events }) => {
    await open(page, origin, '/'); await workbench(page); await expectView(page, events, 1, origin + '/');
    const mark = await marker(page);
    if (bfcache) await page.waitForLoadState('networkidle', { timeout: TIMEOUT });
    await page.locator('a.wb-support').click();
    await page.goBack({ waitUntil: 'commit' }); await workbench(page); await lastPageshow(page, bfcache, mark);
    await expectView(page, events, 2, origin + '/', bfcache ? undefined : events.filter(({ name }) => name === 'page_view').at(-1)?.payload.page_referrer);
  });
  await view('fresh', async (page, { events }) => {
    await open(page, origin, demo(A)); return expectView(page, events, 1, location);
  });
  await view('legacy', async (page, { events }) => {
    await open(page, origin, `/#/demo/${A}`, demo(A));
    const event = await countEvents(page, events, 'page_view', 1);
    assert.equal(event.documentUrl, origin + demo(A), 'leaving document count = 0');
    assert.equal(event.payload.page_location, location);
    return JSON.stringify(event.payload);
  });
  await withPage(browser, origin, { sink: true }, async (page, { events }) => {
    let originalHome;
    await step('views-click', async () => {
      await open(page, origin, '/'); await workbench(page); originalHome = await marker(page);
      await clickArchiveCard(page, A, bfcache);
      return expectView(page, events, 2, location, origin + '/');
    });
    const viewer = await marker(page);
    await step('views-back', async () => {
      if (bfcache) await page.waitForLoadState('networkidle', { timeout: TIMEOUT });
      await page.goBack({ waitUntil: 'commit' }); assert.equal(page.url(), origin + '/'); await workbench(page);
      await lastPageshow(page, bfcache, originalHome);
      const payload = (await countEvents(page, events, 'page_view', 3)).payload;
      assert.equal(payload.page_location, origin + '/');
      if (bfcache) assert.equal(Object.hasOwn(payload, 'page_referrer'), false);
    });
    const home = await marker(page);
    await step('views-forward', async () => {
      if (bfcache) await page.waitForLoadState('networkidle', { timeout: TIMEOUT });
      await page.goForward({ waitUntil: 'commit' }); await page.waitForURL(origin + demo(A), { waitUntil: 'commit' }); await lastPageshow(page, bfcache, viewer);
      return expectView(page, events, 4, location, bfcache ? undefined : origin + '/');
    });
    if (bfcache) await step('views-after-restore', async () => {
      await page.waitForLoadState('networkidle', { timeout: TIMEOUT });
      await page.goBack({ waitUntil: 'commit' }); await workbench(page); await lastPageshow(page, true, home);
      await expectView(page, events, 5, origin + '/');
      await page.evaluate(() => { location.hash = '#/faq'; });
      return expectView(page, events, 6, origin + '/faq', origin + '/');
    });
  });
  if (bfcache) await view('consent-on-restore', async (page, { events }) => {
    await open(page, origin, demo(A));
    await expectView(page, events, 1, location);
    const mark = await marker(page);
    await page.waitForLoadState('networkidle', { timeout: TIMEOUT });
    await open(page, origin, '/?analytics=off'); await workbench(page);
    await page.goBack({ waitUntil: 'commit' }); await lastPageshow(page, true, mark);
    assert.equal(await page.evaluate(() => window.dataLayer.filter((entry) => entry[1] === 'page_view').length), 1);
    await open(page, origin, '/?analytics=on'); await workbench(page);
    assert.equal((await countEvents(page, events, 'page_view', 2)).payload.page_location, origin + '/?analytics=on');
    await page.waitForLoadState('networkidle', { timeout: TIMEOUT });
    await page.goBack({ waitUntil: 'commit' }); await lastPageshow(page, true, mark);
    return expectView(page, events, 3, location);
  });
  await view('reload', async (page, { events }) => {
    await open(page, origin, demo(A)); await expectView(page, events, 1, location);
    for (const i of [2, 3]) {
      const mark = await marker(page);
      await page.reload(); await lastPageshow(page, false, mark);
      await expectView(page, events, i, location);
    }
  });
}

async function links(browser, origin, ids, onlyStandalone) {
  await liveSink(browser, origin, 'links');
  await withPage(browser, origin, { sink: true }, async (page, { context, events }) => {
    await open(page, origin, '/'); await workbench(page);
    async function cards(selector, attr, verifySet) {
      const rows = await page.locator(selector).evaluateAll((nodes, key) => nodes.map((node) => [node.dataset[key], node.href]), attr);
      const viewers = [], others = [];
      for (const [id, href] of rows) {
        assert.ok(id, `every card has ${attr}`);
        if (ids.has(id)) {
          if (!onlyStandalone) assert.equal(href, origin + demo(id), `${id} viewer href`);
          viewers.push(id);
        } else {
          assert.ok(standalone.has(id), `${id} is a standalone destination`);
          assert.equal(href, origin + standalone.get(id));
          // The hostname alias only exists in Chromium; a Node fetch here would use real DNS.
          assert.equal(await page.evaluate(async (url) => (await fetch(url)).status, href), 200);
          others.push(id);
        }
      }
      if (verifySet) {
        assert.deepEqual(sorted(viewers), sorted(ids));
        assert.deepEqual(sorted(others), sorted(standalone.keys()));
      }
    }
    await step('links-archive', () => cards('.archive-card', 'archiveId', true));
    await step('links-latest', () => cards('.hero-latest-item', 'showcaseId', false));
    if (onlyStandalone) return;
    const cta = page.locator('#wb-open-full');
    await step('links-cta', async () => {
      for (const id of [A, B]) {
        await page.evaluate((id) => { location.hash = `#/x/${id}`; }, id);
        await page.waitForFunction((id) => document.querySelector('#wb-title')?.textContent.includes(id === 'warhauler' ? 'War-Hauler' : 'BMX'), id);
        assert.equal(await cta.evaluate((node) => node.href), origin + demo(id));
      }
    });
    await step('links-modifier', async () => {
      const start = page.url();
      const [opened] = await Promise.all([context.waitForEvent('page', { timeout: 5000 }), cta.click({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] })]);
      try { await opened.waitForURL(origin + demo(B)); assert.equal(page.url(), start); }
      finally { await opened.close(); }
    });
    await step('links-drawer', async () => {
      await open(page, origin, '/#/attribution');
      assert.equal(await page.getByRole('link', { name: 'Lens Studio', exact: true }).evaluate((node) => node.href), origin + demo('eos-m6-lens-studio'));
    });
    await step('links-outbound-positive', async () => {
      await open(page, origin, '/'); await workbench(page);
      const [outbound] = await Promise.all([context.waitForEvent('page', { timeout: 8000 }), page.locator('a.wb-star').click()]);
      try {
        const { payload } = await countEvents(page, events, 'outbound_click', 1);
        assert.equal(payload.link_url, 'https://github.com/img2threejs/img2threejs');
      } finally { await outbound.close(); }
    });
    await step('links-internal-negative', async () => {
      await open(page, origin, '/'); await workbench(page);
      const before = events.filter(({ name }) => name === 'outbound_click').length;
      await clickArchiveCard(page, A); await page.waitForURL(origin + demo(A), { waitUntil: 'commit' });
      await page.waitForFunction(() => window.dataLayer?.some((entry) => entry[1] === 'page_view'));
      await countEvents(page, events, 'page_view', events.filter(({ name, documentUrl }) => name === 'page_view' && documentUrl !== origin + demo(A)).length + 1);
      assert.equal(events.filter(({ name }) => name === 'outbound_click').length, before);
      assert.equal(events.filter(({ name, documentUrl }) => name === 'page_view' && documentUrl === origin + demo(A)).length, 1);
    });
  });
}

async function copy(browser, origin) {
  await withPage(browser, origin, {}, async (page, { context }) => {
    try {
      await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
      await open(page, origin, '/');
      assert.ok(await page.evaluate(() => isSecureContext), 'isSecureContext');
      console.log('PASS copy-context: secure loopback, clipboard granted');
    } catch (error) { throw new Error(`SETUP clipboard: ${error.message}`); }
    for (const [name, id] of [['copy-cta', A], ['copy-after-switch', B]]) await step(name, async () => {
      await page.bringToFront();
      await page.evaluate(async (id) => { await navigator.clipboard.writeText('sentinel'); location.hash = `#/x/${id}`; }, id);
      await page.waitForFunction((id) => document.querySelector('#wb-title')?.textContent.includes(id === 'warhauler' ? 'War-Hauler' : 'BMX'), id);
      const button = page.locator('#wb-copy-link');
      assert.equal(await button.count(), 1, '#wb-copy-link is present');
      await button.click();
      await page.waitForFunction(async (expected) => (await navigator.clipboard.readText()) === expected, origin + demo(id), { timeout: 5000 });
      const href = await page.locator('#wb-open-full').evaluate((node) => node.href);
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), href);
      return href;
    });
  });
}

async function all(browser, origin, dir, ids) {
  await step('catalog-archive-pages', () => withPage(browser, origin, {}, async (page) => {
    await open(page, origin, '/'); await workbench(page);
    const archive = await page.locator('.archive-card').evaluateAll((nodes) => nodes.filter((node) => new URL(node.href).pathname.startsWith('/demo/')).map((node) => node.dataset.archiveId));
    assert.deepEqual(sorted(archive), sorted(ids));
    assert.deepEqual(sorted(await readdir(path.join(dir, 'demo'))), sorted(ids));
  }));
  for (const id of ids) await step(`all-${id}`, () => withPage(browser, origin, {}, async (page) => {
    const verify = monitor(page, origin);
    await open(page, origin, demo(id));
    try { await waitForDemoReady(page, id); } finally { await verify(); }
  }));
}

async function gateControls(browser, origin) {
  await withPage(browser, origin, {}, async (page) => {
    await step('gate-positive-parts', async () => {
      await open(page, origin, demo('crown-chest')); await waitForDemoReady(page, 'crown-chest');
      assert.ok(await page.evaluate(() => window.__IMG2THREEJS_PARTS__.parts.length > 0));
    });
    await step('gate-wrong-model', async () => assert.rejects(waitForDemoReady(page, A), { message: 'model mismatch (crown-chest)' }));
    await step('gate-empty-subject', async () => {
      await page.evaluate(() => { window.__IMG2THREEJS_VIEWER__.explodeRoot.visible = false; });
      const image = await page.locator('#demo-canvas-mount canvas').screenshot();
      assert.ok((await bitmapInfo(page, image, 'image/png', true)).nonFlat);
      await assert.rejects(waitForDemoReady(page, 'crown-chest'), { message: 'no subject geometry' });
    });
    await step('gate-no-frame', async () => {
      await page.evaluate(() => { const v = window.__IMG2THREEJS_VIEWER__; v.explodeRoot.visible = true; v.pause(); });
      await assert.rejects(waitForDemoReady(page, 'crown-chest'), { message: 'no frame drawn' });
    });
  });
  await step('gate-positive-unnamed', () => withPage(browser, origin, {}, async (page) => {
    await open(page, origin, demo('doraemon-house')); await waitForDemoReady(page, 'doraemon-house');
    assert.equal(await page.evaluate(() => window.__IMG2THREEJS_PARTS__.parts.reduce((sum, part) => sum + part.triangles, 0)), 0);
  }));
  let intercepted = 0;
  await step('gate-prewarm-failed', () => withPage(browser, origin, { route: async (route, url) => {
    if (!/^\/assets\/skin-[^/]+\.jpg$/.test(url.pathname)) return false;
    intercepted++; await route.fulfill({ status: 200, body: '', contentType: 'image/jpeg' }); return true;
  } }, async (page) => {
    await open(page, origin, demo('sora'));
    await assert.rejects(waitForDemoReady(page, 'sora'), { message: 'prewarm failed' });
    assert.ok(intercepted > 0, 'intercepted at least one real skin image');
    return `${intercepted} skin requests intercepted`;
  }));
}

async function groot(browser, origin, mode) {
  const id = 'monster-tree';
  async function game(page) {
    await waitForDemoReady(page, id);
    await page.locator('.groot-hud').waitFor({ timeout: TIMEOUT });
    const read = () => page.evaluate(() => {
      const diagnostic = window.__IMG2THREEJS_VIEWER__.scene.getObjectByName('monster-tree').userData.sculptRuntime.diagnostics;
      return { game: Boolean(diagnostic.game), position: diagnostic.actor.position.toArray() };
    });
    const before = await read(); assert.ok(before.game, 'diagnostics.game');
    await page.keyboard.down('KeyW');
    try { await page.waitForFunction((before) => {
      const actor = window.__IMG2THREEJS_VIEWER__.scene.getObjectByName('monster-tree').userData.sculptRuntime.diagnostics.actor;
      return Math.hypot(actor.position.x - before[0], actor.position.z - before[2]) > 0.001;
    }, before.position, { timeout: 20_000 }); } finally { await page.keyboard.up('KeyW'); }
    return `${before.position} → ${(await read()).position}`;
  }
  async function preview(page) {
    await page.waitForFunction(() => window.__IMG2THREEJS_WORKBENCH__?.model === 'monster-tree' && window.__IMG2THREEJS_WORKBENCH__.subject.triangles > 0, null, { timeout: TIMEOUT });
    assert.ok(await page.evaluate(async () => {
      const data = window.__IMG2THREEJS_WORKBENCH__, start = data.frame;
      await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
      return data.frame > start;
    }), 'workbench frame advances');
    assert.equal(await page.locator('.groot-hud, body.groot-playing').count(), 0);
  }
  if (!['cold-path', 'legacy', 'live'].includes(mode)) throw new Error('SETUP choose --groot cold-path, legacy, or live');
  await withPage(browser, origin, {}, async (page) => {
    if (mode !== 'live') return step(`groot-${mode}`, async () => {
      await open(page, origin, mode === 'legacy' ? `/#/demo/${id}` : demo(id), demo(id));
      return game(page);
    });
    const workbench = `/#/x/${id}`;
    await step('groot-preview', async () => { await open(page, origin, workbench); await preview(page); });
    const mark = await marker(page);
    await step('groot-live-game', async () => {
      await page.evaluate((id) => { location.hash = `#/demo/${id}`; }, id);
      const motion = await game(page); assert.equal(await marker(page), mark); return motion;
    });
    await step('groot-live-back', async () => {
      await page.evaluate((id) => { location.hash = `#/x/${id}`; }, id);
      await preview(page); assert.equal(await marker(page), mark);
    });
  });
}

async function images(browser, origin, dir, metadata) {
  const inputs = await loadShareInputs(dir, metadata);
  const base = JSON.parse(await readFile(new URL('../../scripts/share-home-baseline.json', import.meta.url), 'utf8'));
  const files = new Map([[base.image.file, base.image]]);
  for (const entry of metadata.catalog) {
    const { image } = expectedDemo(entry, inputs);
    files.set(image.file, image);
  }
  const { checkImage } = await import('../../scripts/check-share-pages.mjs');
  await withPage(browser, origin, {}, async (page) => {
    await open(page, origin, '/sitemap.xml');
    for (const [file, expected] of files) await step(`image ${file}`, async () => {
      const response = await fetch(`${origin}/${file}`);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), expected.type);
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.deepEqual(checkImage(bytes, expected), []);
      assert.deepEqual(await bitmapInfo(page, bytes, expected.type), { width: expected.width, height: expected.height });
      return `${bytes.length} bytes, ${sha256(bytes)}`;
    });
    const jpeg = await readFile(path.join(dir, inputs.cards.fallback.file));
    const sos = jpeg.indexOf(Buffer.from([0xff, 0xda]));
    const headerJpeg = jpeg.subarray(0, sos + 2 + jpeg.readUInt16BE(sos + 2));
    const png = await readFile(path.join(dir, 'og-cover.png'));
    const fixture = await mkdtemp(path.join(tmpdir(), 'og-image-negative-'));
    try {
      for (const [bytes, type, ext] of [[headerJpeg, 'image/jpeg', 'jpg'], [png.subarray(0, 33), 'image/png', 'png']]) {
        await step(`image-header-only-${ext}`, async () => {
          const hash = sha256(bytes), id = `header-only-${ext}`;
          const file = `${id}.${hash.slice(0, 10)}.${ext}`;
          await writeFile(path.join(fixture, file), bytes);
          const strict = await startPagesServer(fixture);
          try {
            const response = await fetch(`${strict.origin}/${file}`);
            assert.equal(response.headers.get('content-type'), type);
            const served = Buffer.from(await response.arrayBuffer());
            const dims = ext === 'jpg' ? [1200, 630] : [2400, 1260];
            assert.match(checkImage(served, { id, file, sha256: hash, type, width: dims[0], height: dims[1] })[0], /^V7a /);
            await assert.rejects(bitmapInfo(page, served, type), /decode|source image/i);
            return 'rejected';
          } finally { await strict.close(); }
        });
      }
    } finally { await rm(fixture, { recursive: true, force: true }); }
  });
}

async function cards(browser) {
  const tmp = await mkdtemp(path.join(tmpdir(), 'og-cards-fixture-'));
  const documentDir = path.join(tmp, 'demo', A);
  const output = path.join(tmp, 'output');
  const pageFile = path.join(documentDir, 'index.html');
  await mkdir(documentDir, { recursive: true });
  await mkdir(output);
  const server = await startPagesServer(tmp);
  try {
    const fixture = (state = {}) => `<!doctype html><canvas width="1200" height="630"></canvas>${state.external ?? ''}
<script>
const canvas = document.querySelector('canvas'), g = canvas.getContext('2d');
g.fillStyle = '#32bdd1'; g.fillRect(0,0,1200,630);
g.fillStyle = '#883454'; g.fillRect(300,120,250,350);
canvas.parentElement.id = 'demo-canvas-mount';
const view = window.__IMG2THREEJS_PARTS__ = {
  model: ${JSON.stringify(state.id ?? A)},
  prewarm: ${JSON.stringify(state.prewarm ?? 'none')},
  subject: { triangles: ${state.triangles ?? 1} }, frame: 1,
};
if (${!state.paused}) requestAnimationFrame(function next() { view.frame++; requestAnimationFrame(next); });
</script>`;
    await writeFile(pageFile, fixture());
    await step('cards-render-positive', async () => {
      const info = await writeRenderCard(browser, server.origin, A, output);
      assert.ok(info.bytes <= 120_000);
      assert.equal(await bitmapFile(info.file), info.sha256);
    });
    async function bitmapFile(file) {
      return withPage(browser, server.origin, {}, async (page) => {
        const bytes = await readFile(path.join(output, file));
        assert.deepEqual(await bitmapInfo(page, bytes, 'image/jpeg'), { width: 1200, height: 630 });
        await rm(path.join(output, file));
        return sha256(bytes);
      });
    }
    for (const [name, change, message] of [
      ['off-origin', { external: '<img src="https://example.invalid/x.png">' }, /off-origin request/],
      ['wrong-model', { id: 'crown-chest' }, /^model mismatch \(crown-chest\)$/],
      ['prewarm', { prewarm: 'failed' }, /^prewarm failed$/],
      ['empty-subject', { triangles: 0 }, /^no subject geometry$/],
      ['no-frame', { paused: true }, /^no frame drawn$/],
    ]) await step(`cards-${name}`, async () => {
      await writeFile(pageFile, fixture(change));
      await assert.rejects(writeRenderCard(browser, server.origin, A, output), { message });
      assert.deepEqual(await readdir(output), [], 'no JPEG written');
    });
    await step('cards-compose-off-origin', async () => {
      const template = path.join(tmp, 'bad-compose.html');
      await writeFile(template, '<img src="render.png"><link rel="stylesheet" href="https://example.invalid/css">');
      await writeFile(pageFile, fixture());
      await assert.rejects(writeRenderCard(browser, server.origin, A, output, { template }), /off-origin request/);
      assert.deepEqual(await readdir(output), []);
    });
    for (const input of FALLBACK_INPUTS) {
      const file = path.join(tmp, input);
      await mkdir(path.dirname(file), { recursive: true });
      await copyFile(new URL(`../../${input}`, import.meta.url), file);
    }
    const template = path.join(tmp, FALLBACK_TEMPLATE);
    const fallback = await readFile(template, 'utf8');
    const options = { template, directory: tmp, output };
    await step('cards-fallback-positive', async () => {
      const { record, bytes } = await writeFallback(browser, options);
      assert.ok(bytes <= 120_000);
      assert.equal(await bitmapFile(record.file), record.sha256);
    });
    await writeFile(path.join(tmp, 'extra.css'), 'body { color: red; }');
    for (const [name, source, error] of [
      ['network', fallback.replace('</head>', '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro"></head>'), /off-origin request/],
      ['extra-file', fallback.replace('</head>', '<link rel="stylesheet" href="../extra.css"></head>'), /unexpected local input/],
      ['missing-face', fallback.replace(/^\s*@font-face[^\n]+font-weight: 600[^\n]+\n/m, '\n'), /font not loaded/],
    ]) await step(`cards-fallback-${name}`, async () => {
      assert.notEqual(source, fallback);
      await writeFile(template, source);
      await assert.rejects(writeFallback(browser, options), error);
      assert.deepEqual(await readdir(output), [], 'no JPEG written');
    });
  } finally {
    await server.close();
    await rm(tmp, { recursive: true, force: true });
  }
}

async function main() {
  const [, , flag, directory, mode, ...args] = process.argv;
  if (flag !== '--dist' || !directory || !mode) throw new Error('SETUP usage: e2e.mjs --dist <dir> <mode>');
  const dir = path.resolve(directory);
  const bfcache = args.includes('--bfcache');
  const alias = ['--views', '--links'].includes(mode);
  const shellAt = args.indexOf('--shell');
  const shell = shellAt < 0 ? undefined : path.resolve(args[shellAt + 1]);
  const server = await startPagesServer(dir, { shell });
  let browser;
  try {
    browser = await launchChrome({ bfcache, alias });
    const origin = alias ? server.origin.replace('127.0.0.1', 'img2threejs.io') : server.origin;
    console.log(`mode: bfcache ${bfcache ? 'on' : 'off'}; Chromium ${browser.version()}`);
    const metadata = await loadShareCatalog();
    const ids = new Set(metadata.catalog.map(({ id }) => id));
    switch (mode) {
      case '--boot': await boot(browser, origin, Boolean(shell)); break;
      case '--invariants': await invariants(browser, origin); break;
      case '--nav': await nav(browser, origin, bfcache, dir, metadata); break;
      case '--views': await views(browser, origin, bfcache); break;
      case '--links': await links(browser, origin, ids, args.includes('--standalone')); break;
      case '--copy': await copy(browser, origin); break;
      case '--all': await all(browser, origin, dir, ids); break;
      case '--gate-controls': await gateControls(browser, origin); break;
      case '--groot': await groot(browser, origin, args[0]); break;
      case '--images': await images(browser, origin, dir, metadata); break;
      case '--cards': await cards(browser); break;
      default: throw new Error(`SETUP unknown mode ${mode}`);
    }
    if (failures) process.exitCode = 1;
  } finally { await browser?.close(); await server.close(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  void main().catch((error) => { console.error(error.message.startsWith('SETUP') ? error.message : `SETUP ${error.stack}`); process.exitCode = 2; });
}
