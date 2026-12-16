import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { register } from 'tsx/esm/api';
import * as THREE from 'three';
import { unzipSync, zipSync, strFromU8 } from 'three/examples/jsm/libs/fflate.module.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { createSourceArchive, filesBelow, sourceCatalog } from '../../scripts/source-archives.mjs';
import { startPagesServer } from '../share/pages-server.mjs';

// The existing readiness helper imports TypeScript through the share-catalog verifier.
register();
const { bitmapInfo, waitForDemoReady } = await import('../share/e2e.mjs');

const id = 'silver-teapot';
const route = `/demo/${id}/`;
const sourcePath = `src/demos/${id}`;
const stage = `/${sourcePath}/createSilverTeapotModel.ts`;
const evidence = process.env.TEAPOT_EVIDENCE_DIR;
const control = process.env.TEAPOT_NEGATIVE_CONTROL;
const dist = process.env.TEAPOT_DIST ?? 'dist';
const timeout = 40_000;
const mode = process.argv[2];
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fixture = JSON.parse(await readFile(new URL('fixtures/source-r169.json', import.meta.url), 'utf8'));

function approx(actual, expected, tolerance, label) {
  assert.equal(actual.length, expected.length, label);
  assert(actual.every((number, i) => Math.abs(number - expected[i]) <= tolerance), `${label}: ${actual} vs ${expected}`);
}

async function devServer(options = {}) {
  // Vite treats port 0 as its default port; let the kernel assign the listener instead.
  const server = createHttpServer();
  const vite = await createServer({
    ...options,
    server: { middlewareMode: { server }, hmr: { server }, watch: null },
    logLevel: 'error',
  });
  server.on('request', vite.middlewares);
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return {
      origin: `http://127.0.0.1:${server.address().port}`,
      async close() {
        await Promise.all([vite.close(), new Promise((resolve, reject) => {
          server.close(error => error ? reject(error) : resolve());
        })]);
      },
    };
  } catch (error) {
    await vite.close();
    throw error;
  }
}

const types = [
  ['desktop', { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' }],
  ['touch', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' }],
];
const viewports = [...types, ['touch-320', { ...types[1][1], viewport: { width: 320, height: 844 } }]];

async function withPage(browser, options, run) {
  const context = await browser.newContext({ ...options, acceptDownloads: true });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(timeout);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error' && !/^Failed to load resource:/.test(message.text())) errors.push(message.text()); });
    try {
      const result = await run(page, context);
      assert.deepEqual(errors, [], 'viewer errors');
      assert.equal(context.pages().length, 1, 'same tab');
      return result;
    } catch (error) {
      if (errors.length) console.error('Viewer errors at failure:', errors);
      throw error;
    }
  } finally {
    await context.close();
  }
}

async function screen(page, name) {
  await page.screenshot({ path: path.join(evidence, `${name}.png`), animations: 'disabled' });
}

async function archiveCard(page, subject, device = 'desktop') {
  const card = page.locator(`[data-archive-id=${subject}]`);
  await card.waitFor({ state: 'attached' });
  if (!await card.isVisible()) await activate(page.locator('#archive-more'), device);
  await card.scrollIntoViewIfNeeded();
  return card;
}

async function workbench(page, model = id) {
  const canvas = page.locator('#wb-canvas canvas');
  await canvas.waitFor();
  await canvas.scrollIntoViewIfNeeded();
  await page.waitForFunction(expected => window.__IMG2THREEJS_WORKBENCH__?.model === expected
    && window.__IMG2THREEJS_WORKBENCH__.subject.triangles > 0
    && !document.querySelector('#wb-canvas .ldr'), model);
  assert(await page.evaluate(async () => {
    const live = window.__IMG2THREEJS_WORKBENCH__;
    const frame = live.frame;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return live.frame > frame;
  }), 'advancing workbench frames');
  const pixels = await bitmapInfo(page, await canvas.screenshot(), 'image/png', true);
  assert(pixels.nonFlat, 'workbench canvas has geometry');
}

const pose = (page) => page.evaluate(() => {
  const viewer = window.__IMG2THREEJS_VIEWER__;
  const root = viewer.explodeRoot;
  let visibleMeshes = 0;
  root.traverseVisible((node) => { if (node.isMesh && !node.userData.isHighlight) visibleMeshes++; });
  return {
    target: viewer.controls.target.toArray(), camera: viewer.camera.position.toArray(),
    angle: viewer.controls.getAzimuthalAngle(), distance: viewer.controls.getDistance(),
    visibleMeshes, isolated: viewer.isolated, triangles: viewer.subjectStats().triangles,
    selected: document.querySelector('.part-item.is-active')?.dataset.part ?? null,
    exploded: document.querySelector('#demo-explode')?.getAttribute('aria-pressed') === 'true',
  };
});

async function stageGesture(page, canvas, mobile) {
  const box = await canvas.boundingBox();
  assert(box && box.width >= 300 && box.height >= 350, 'operable viewer viewport');
  const x = Math.round(box.x + box.width * .48), y = Math.round(box.y + box.height * .42);
  if (!mobile) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + Math.min(box.width * .32, 250), y + 15, { steps: 12 });
    await page.mouse.up();
    return async () => { await page.mouse.wheel(0, -550); };
  }
  const cdp = await page.context().newCDPSession(page);
  const gesture = async (from, to) => {
    const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await send('touchStart', from);
    for (let step = 1; step <= 12; step++) {
      await send('touchMove', from.map((p, i) => ({ ...p, x: p.x + (to[i].x - p.x) * step / 12, y: p.y + (to[i].y - p.y) * step / 12 })));
    }
    await send('touchEnd', []);
  };
  await gesture([{ x, y, id: 1 }], [{ x: x + 128, y: y + 14 }]);
  return async () => {
    try {
      await gesture([{ x: x-26, y, id: 1 }, { x: x+26, y, id: 2 }], [{ x: x-76, y }, { x: x+76, y }]);
    } finally { await cdp.detach(); }
  };
}

function activate(locator, device) {
  return device === 'touch' ? locator.tap() : locator.click();
}

async function openInspector(page, device = 'desktop') {
  const open = page.getByRole('button', { name: 'Open Model Inspector' });
  if (await open.isVisible()) await activate(open, device);
}

async function journeyScreen(page, name, width) {
  // Capture settle finishes finite drawer entrances before reading control bounds.
  await screen(page, name);
  const viewport = await page.evaluate(() => {
    const root = document.documentElement;
    const gallery = document.body.classList.contains('workbench-active');
    const controls = [...document.querySelectorAll(gallery
      ? '#wb-open-full, #wb-ref, .archive-grid, #wb-drawer:not([hidden]) [data-jump="#archive"], .pal-box, .pal-input, .pal-list'
      : '.demo-page > .back-link, #demo-canvas-mount, .demo-panel')];
    const reset = controls.find(node => node.matches('.back-link') && node.textContent === 'Reset study');
    const stageLabel = document.querySelector('.demo-stage-label');
    const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    return {
      width: root.clientWidth,
      content: root.scrollWidth,
      scrollX: window.scrollX,
      coveredStageLabel: Boolean(reset && stageLabel && overlaps(reset.getBoundingClientRect(), stageLabel.getBoundingClientRect())),
      galleryClips: gallery && ['hidden', 'clip'].includes(getComputedStyle(document.body).overflowX),
      clippedControls: controls.filter(node => {
        if (!node.getClientRects().length) return false;
        const box = node.getBoundingClientRect();
        return box.left < -1 || box.right > root.clientWidth + 1;
      }).map(node => node.id || node.className),
    };
  });
  assert.equal(viewport.width, width, 'the responsive viewport is effective');
  assert.equal(viewport.scrollX, 0, `${name}: viewport is horizontally displaced`);
  assert.deepEqual(viewport.clippedControls, [], `${name}: a study control crosses the viewport`);
  assert(!viewport.coveredStageLabel, `${name}: Reset study covers the stage label`);
  // The unmodified workbench clips its decorative overflow on the body. The study
  // viewer has no such allowance and must fit the layout viewport itself.
  assert(viewport.galleryClips || viewport.content <= viewport.width + 1,
    `${name}: horizontal overflow ${viewport.content - viewport.width}px`);
}

async function viewportPosition(page) {
  return page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const visual = window.visualViewport;
    return {
      layoutWidth: document.documentElement.clientWidth,
      layoutHeight: document.documentElement.clientHeight,
      rootScrollWidth: document.documentElement.scrollWidth,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      visualWidth: visual.width,
      visualHeight: visual.height,
      offsetLeft: visual.offsetLeft,
      offsetTop: visual.offsetTop,
      pageLeft: visual.pageLeft,
      pageTop: visual.pageTop,
      scale: visual.scale,
    };
  });
}

function assertViewportPosition(viewport, { width, height }, label, maxVisualPan = 0) {
  assert.equal(viewport.layoutWidth, width, `${label}: layout width`);
  assert.equal(viewport.layoutHeight, height, `${label}: layout height`);
  assert(Math.abs(viewport.visualWidth - width) <= 1 && Math.abs(viewport.visualHeight - height) <= 1,
    `${label}: visual viewport does not fit: ${JSON.stringify(viewport)}`);
  assert.equal(viewport.scale, 1, `${label}: visual viewport scale`);
  assert.equal(viewport.scrollX, 0, `${label}: displaced layout viewport`);
  assert(viewport.offsetLeft >= 0 && viewport.offsetLeft <= maxVisualPan, `${label}: visual viewport panned ${viewport.offsetLeft}px (baseline limit ${maxVisualPan}px)`);
  assert.equal(viewport.pageLeft, viewport.offsetLeft, `${label}: unexpected visual viewport page position`);
}

async function horizontalPanProbe(page, device, viewport, view) {
  const { width } = viewport;
  const before = await viewportPosition(page);
  assertViewportPosition(before, viewport, `${width}px landing before gesture`);
  let after;
  if (device === 'touch') {
    const cdp = await page.context().newCDPSession(page);
    try {
      const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
      const swipe = async (from, to) => {
        await send('touchStart', [{ x: from, y: 110 }]);
        for (let step = 1; step <= 12; step++) {
          await send('touchMove', [{ x: from + (to - from) * step / 12, y: 110 }]);
        }
        await send('touchEnd', []);
      };
      await swipe(width - 80, 80);
      after = await viewportPosition(page);
      // The unmodified landing pans visually despite scrollX === 0. Do not let this
      // change grow that pan or conflate it with a displaced control in the journey.
      const baseline = { 320: 10, 390: 15 }[width];
      assert(Number.isFinite(baseline), `no baseline visual pan measurement for ${width}px`);
      console.log(JSON.stringify({ probe: 'landing horizontal gesture', view, viewport, before, after, baseline }));
      assertViewportPosition(after, viewport, `${width}px landing after gesture`, baseline);
      assert(after.rootScrollWidth <= width + baseline, `${width}px landing gained horizontal overflow`);
      await screen(page, `${view}-landing-after-swipe`);
      await swipe(80, width - 80);
    } finally { await cdp.detach(); }
  } else {
    await page.mouse.move(24, 110);
    await page.mouse.wheel(800, 0);
    after = await viewportPosition(page);
    console.log(JSON.stringify({ probe: 'landing horizontal gesture', view, viewport, before, after }));
    assertViewportPosition(after, viewport, `${width}px landing after gesture`);
  }
  const settled = await viewportPosition(page);
  assertViewportPosition(settled, viewport, `${width}px landing after pan probe`);
  assert.equal(after.pageTop, before.pageTop, `${width}px: the horizontal swipe did not scroll vertically`);
  assert.equal(settled.pageTop, before.pageTop, `${width}px: the reverse swipe did not scroll vertically`);
}

function findStudyButton(page) {
  return page.getByRole('button', { name: 'Find a Study', exact: true });
}

async function assertFindStudyHeader(page, compact, viewport) {
  const { width } = viewport;
  const trigger = findStudyButton(page);
  const header = await page.locator('.wb-top').evaluate(el => {
    const info = node => {
      const { left, right, top, bottom, width, height } = node.getBoundingClientRect();
      const target = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      return { left, right, top, bottom, width, height, hit: node.contains(target) };
    };
    const box = el.querySelector('.wb-search');
    const labels = [...el.querySelectorAll('.wb-brand span, .wb-top-right a, .wb-top-right button span, .wb-search kbd')]
      .filter(node => node.textContent.trim() && node.getClientRects().length)
      .map(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const { left, right } = range.getBoundingClientRect();
        return { text: node.textContent, left, right };
      });
    return {
      search: info(box),
      searchDisplay: getComputedStyle(box).display,
      menu: info(el.querySelector('.wb-menu')),
      brand: info(el.querySelector('.wb-brand')),
      labels,
    };
  });
  console.log(JSON.stringify({ probe: 'Find a Study header', viewport, compact, ...header }));
  assert(await trigger.isVisible(), `${width}px landing: Find a Study must be a visible, reachable button`);
  assert(header.search.hit, `${width}px: the search button is unobscured`);
  assert.deepEqual(header.labels.filter(label => label.left < -1 || label.right > width + 1), [],
    `${width}px: header labels are clipped`);
  assert.equal(await trigger.locator('kbd').isVisible(), !compact, `${width}px: keyboard hint follows the layout`);
  assert.equal(await trigger.getByText('Find a Study', { exact: true }).isVisible(), !compact);
  assert.equal(await page.getByRole('button', { name: 'Open menu' }).isVisible(), compact);
  if (compact) {
    assert(await trigger.locator('svg').isVisible(), `${width}px: compact search has a visible icon`);
    assert(header.search.width >= 44 && header.search.height >= 44, `${width}px: search touch target is at least 44×44`);
    assert(header.menu.hit, `${width}px: Menu is still tappable`);
    assert(header.brand.right <= header.search.left && header.search.right <= header.menu.left,
      `${width}px: brand, search and Menu do not overlap`);
    for (const box of [header.brand, header.search, header.menu]) {
      assert(box.left >= -1 && box.right <= width + 1 && box.top >= 0 && box.bottom <= viewport.height,
        `${width}px: a header control crosses the viewport`);
    }
  }
  const rail = page.locator('.wb-rail');
  assert.equal(await rail.count(), 1, 'there is one legacy rail');
  assert.equal(await rail.isVisible(), false, 'legacy rail stays hidden');
}

async function assertPaletteClosed(page, trigger, dialog) {
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.id === 'wb-open-palette');
  assert(await trigger.isVisible(), 'closing the palette restores the trigger');
}

async function keyboardPalette(page, compact) {
  const trigger = findStudyButton(page);
  const dialog = page.getByRole('dialog', { name: 'Jump to exhibit' });
  const search = dialog.getByRole('combobox', { name: 'Search exhibits' });
  if (compact) {
    await page.locator('.wb-brand').focus();
    await page.keyboard.press('Tab');
    assert(await trigger.evaluate(button => button === document.activeElement
      && button.matches(':focus-visible') && getComputedStyle(button).outlineStyle !== 'none'),
    'compact search is in the tab order with a visible focus ring');
    await page.keyboard.press('Enter');
  } else {
    await trigger.focus();
    await page.keyboard.press('Control+k');
  }
  await dialog.waitFor();
  assert(await search.evaluate(input => input === document.activeElement), 'palette puts focus in search');
  await page.keyboard.press('Escape');
  await assertPaletteClosed(page, trigger, dialog);
}

async function preview(page, device, options, view = device) {
  await workbench(page);
  assert.equal(await page.getByRole('link', { name: 'Reset study' }).count(), 0, 'no reset in workbench');
  assert.match(await page.locator('#wb-blurb').textContent(), /An authored silverware study/);
  assert.match(await page.locator('#wb-blurb').textContent(), /The Metropolitan Museum of Art/);
  await page.waitForFunction(() => {
    const image = document.querySelector('#wb-ref-img');
    return image?.complete && image.naturalWidth === 600 && image.naturalHeight === 600;
  });
  await journeyScreen(page, `${view}-preview`, options.viewport.width);
  const cta = page.getByRole('link', { name: 'Explore the Live Model' });
  assert(await cta.isVisible(), 'preview presents the full-viewer CTA');
  assert.equal(await cta.getAttribute('href'), route, 'canonical preview CTA');
  await activate(cta, device);
}

async function journey(browser, origin) {
  const selected = process.env.TEAPOT_DEVICE;
  const selectedViewports = viewports.filter(([view]) => !selected || selected === view);
  assert(selectedViewports.length, 'TEAPOT_DEVICE must be desktop, touch or touch-320');
  for (const [view, options] of selectedViewports) await withPage(browser, options, async (page) => {
    const compact = view !== 'desktop';
    const device = compact ? 'touch' : 'desktop';
    const { viewport } = options;
    const shot = (name) => journeyScreen(page, `${view}-${name}`, viewport.width);
    await page.goto(origin);
    await page.locator('.archive-card').first().waitFor();
    assert.equal(page.url(), `${origin}/`, 'discovery starts on the landing');
    await shot('gallery');
    await assertFindStudyHeader(page, compact, viewport);
    await horizontalPanProbe(page, device, viewport, view);
    if (!compact) await keyboardPalette(page, false);

    const trigger = findStudyButton(page);
    const dialog = page.getByRole('dialog', { name: 'Jump to exhibit' });
    const search = dialog.getByRole('combobox', { name: 'Search exhibits' });
    if (compact) {
      await trigger.tap();
      await dialog.waitFor();
      assert(await search.evaluate(input => input === document.activeElement), 'tap focuses the search field');
      await page.touchscreen.tap(viewport.width / 2, viewport.height - 20);
      await assertPaletteClosed(page, trigger, dialog);
      assert.equal(page.url(), `${origin}/`, 'dismissing the picker does not navigate');
    }
    await activate(trigger, device);
    await search.waitFor();
    assert(await search.evaluate(input => input === document.activeElement), 'picker focuses search');
    await page.keyboard.type('Silver Teapot');
    const option = dialog.getByRole('option', { name: /^Silver Teapot\b/ });
    await option.waitFor();
    await shot('picker');
    const pickerViewport = await viewportPosition(page);
    console.log(JSON.stringify({ probe: 'filtered picker', view, viewport: pickerViewport, option: await option.boundingBox() }));
    assertViewportPosition(pickerViewport, viewport, `${view} picker`);
    assert(await option.evaluate(node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const text = range.getBoundingClientRect();
      const box = node.getBoundingClientRect();
      return text.left >= box.left && text.right <= box.right && text.right <= document.documentElement.clientWidth;
    }), `${view}: the filtered result label is not clipped`);
    if (compact) await option.tap(); else await search.press('Enter');
    const expectedPreview = `${origin}/#/x/${id}`;
    await page.waitForURL(expectedPreview);
    await dialog.waitFor({ state: 'hidden' });
    await preview(page, device, options, view);
    let canvas = await waitForDemoReady(page, id, { timeout });
    assert.equal(page.url(), origin + route, 'preview CTA opens the dedicated inspector');
    const initial = await pose(page);
    const initialStageViewport = await viewportPosition(page);
    assert.equal(initial.visibleMeshes, fixture.meshes);
    assert.equal(initial.triangles, fixture.triangles);
    await shot('demo');
    if (device === 'desktop') {
      await canvas.press('ArrowRight');
      await canvas.press('ArrowRight');
      await canvas.press('Equal');
      const keyboard = await pose(page);
      assert(Math.abs(keyboard.angle - initial.angle) >= Math.PI/9 && keyboard.distance <= initial.distance * .9, 'keyboard orbit and zoom');
      await canvas.press('ArrowLeft');
      await canvas.press('ArrowLeft');
      await canvas.press('Minus');
    }
    const zoom = await stageGesture(page, canvas, device === 'touch');
    await page.waitForFunction(before => {
      const difference = window.__IMG2THREEJS_VIEWER__.controls.getAzimuthalAngle() - before;
      return Math.abs(Math.atan2(Math.sin(difference), Math.cos(difference))) >= Math.PI/9;
    }, initial.angle);
    const orbit = await pose(page);
    await zoom();
    await page.waitForFunction(distance => Math.abs(window.__IMG2THREEJS_VIEWER__.controls.getDistance() / distance - 1) >= .1, orbit.distance);
    const zoomed = await pose(page);
    const stageViewport = await viewportPosition(page);
    console.log(JSON.stringify({ probe: 'inspector after orbit and zoom', view, viewport: stageViewport }));
    assertViewportPosition(stageViewport, viewport, `${view} inspector after orbit and zoom`);
    assert.equal(stageViewport.pageTop, initialStageViewport.pageTop, 'orbit and zoom do not scroll the document');
    await openInspector(page, device);
    await activate(page.getByRole('tab', { name: 'Overview' }), device);
    const overview = page.getByRole('tabpanel', { name: 'Overview' });
    assert.match(await overview.textContent(), /Paul Revere Jr\., Teapot, ca\. 1782, silver\. The Metropolitan Museum of Art, Gift of Frances Arnold, 1969; 69\.147\./);
    assert.equal(await overview.getByRole('link', { name: /The Met · Open Access/ }).getAttribute('href'), 'https://www.metmuseum.org/art/collection/search/8381');
    assert.match(await overview.textContent(), /An authored silverware study/);
    assert.match(await overview.locator('.demo-ref img').getAttribute('src'), /\/references\/silver-teapot\.jpg$/);
    assert.equal(await page.locator('.demo-author a').textContent(), 'hoainho');
    await activate(page.getByRole('tab', { name: 'Parts' }), device);
    const isolated = [];
    for (const seat of ['Upper', 'Lower']) {
      const name = `${seat} flared metal shoe`;
      await activate(page.getByRole('button', { name: new RegExp(`^${name}`) }), device);
      await activate(page.getByRole('button', { name: 'Isolate', exact: true }), device);
      const detail = await pose(page);
      assert(detail.isolated && detail.visibleMeshes < initial.visibleMeshes, `${seat} ferrule is isolated`);
      assert.equal(detail.selected, name);
      isolated.push(detail);
      await activate(page.getByRole('button', { name: 'Show all', exact: true }), device);
      assert.equal((await pose(page)).visibleMeshes, initial.visibleMeshes);
    }
    await activate(page.getByRole('tab', { name: 'Motion' }), device);
    await activate(page.getByRole('button', { name: 'Explode Parts' }), device);
    assert((await pose(page)).exploded, 'exploded state');
    await shot('interaction');
    const reset = page.getByRole('link', { name: 'Reset study' });
    assert.equal(await reset.getAttribute('href'), route, 'reset is an ordinary canonical document link');
    if (control === 'inert-reset') await page.route(`**${route}`, request => request.fulfill({ status: 204 }), { times: 1 });
    const navigation = control === 'inert-reset'
      ? page.waitForResponse(response => response.url() === origin + route && response.status() === 204)
      : page.waitForNavigation({ waitUntil: 'domcontentloaded' });
    if (device === 'touch') await reset.tap(); else {
      await page.getByRole('link', { name: 'Back to Showcase' }).focus();
      // The reset link is inserted directly after Back, as the second study navigation item.
      await page.keyboard.press('Tab');
      assert(await reset.evaluate(link => document.activeElement === link), 'reset is in the keyboard tab order');
      await page.keyboard.press('Enter');
    }
    await navigation;
    if (!control) canvas = await waitForDemoReady(page, id, { timeout });
    const restored = await pose(page);
    approx(restored.target, initial.target, .001, 'reset target');
    approx(restored.camera, initial.camera, .001, 'reset camera');
    assert.deepEqual({ ...restored, target: [], camera: [], angle: 0, distance: 0 }, { ...initial, target: [], camera: [], angle: 0, distance: 0 });
    assert(await canvas.isVisible());
    await shot('reset');
    await page.goBack({ waitUntil: 'domcontentloaded' });
    assert.equal(page.url(), expectedPreview, 'browser Back returns to the same preview');
    await workbench(page);
    await shot('back');
    const returnViewport = await viewportPosition(page);
    console.log(JSON.stringify({ probe: 'returned preview', view, viewport: returnViewport }));
    assertViewportPosition(returnViewport, viewport, `${view} after browser Back`);

    await page.goForward({ waitUntil: 'domcontentloaded' });
    await waitForDemoReady(page, id, { timeout });
    await activate(page.getByRole('link', { name: 'Back to Showcase' }), device);
    await page.waitForURL(`${origin}/`);
    if (compact) {
      await page.getByRole('button', { name: 'Open menu' }).tap();
      await shot('menu');
      await page.getByRole('button', { name: /^Archive\b/ }).tap();
    }
    const archive = await archiveCard(page, id, device);
    assert.equal(await archive.getAttribute('href'), route);
    assert.match(await archive.locator('.archive-live').textContent(), /Reference image/i);
    await shot('archive');
    await activate(archive, device);
    await waitForDemoReady(page, id, { timeout });
    assert.equal(page.url(), origin + route, 'Archive still opens the canonical inspector');
    console.log(JSON.stringify({ view, entry: 'Find a Study → preview → inspector', initial, orbit, zoomed, isolated, restored }));
  });

  if (!selected || selected === 'desktop') {
    for (const width of [860, 861]) {
      const viewport = { width, height: 844 };
      await withPage(browser, { ...types[0][1], viewport }, async page => {
        await page.goto(origin);
        await page.locator('.archive-card').first().waitFor();
        await assertFindStudyHeader(page, width === 860, viewport);
        await keyboardPalette(page, width === 860);
        await screen(page, `breakpoint-${width}`);
      });
    }
  }
}

async function routes(browser, origin) {
  await withPage(browser, { ...types[0][1], javaScriptEnabled: false }, async (page) => {
    if (control === 'wrong-canonical') await page.route(`**${route}`, async intercepted => {
      const response = await intercepted.fetch();
      await intercepted.fulfill({ response, body: (await response.text()).replace(`rel="canonical" href="https://img2threejs.io${route}"`, 'rel="canonical" href="https://img2threejs.io/"') });
    });
    const response = await page.goto(origin + route);
    assert.equal(response.status(), 200, 'strict static 200');
    const html = await response.text();
    assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), `https://img2threejs.io${route}`, 'static canonical');
    assert.match(await page.title(), /^Silver Teapot/);
    const description = await page.locator('meta[name=description]').getAttribute('content');
    assert(description.length >= 50 && description.length <= 200);
    assert.match(await page.locator('meta[property="og:image"]').getAttribute('content'), /\/og-fallback\.[\da-f]+\.jpg$/);
    assert(Buffer.byteLength(html.slice(0, html.indexOf('</head>'))) < 16384, 'static metadata in the first 16 KiB');
    const home = await (await page.request.get(origin)).text();
    assert(!home.includes(`<meta name="description" content="${description}"`));
    assert((await (await page.request.get(`${origin}/sitemap.xml`)).text()).includes(`<loc>https://img2threejs.io${route}</loc>`));
  });
  await withPage(browser, types[0][1], async (page) => {
    await page.goto(origin + `/#/demo/${id}`);
    await page.waitForURL(origin + route);
    await waitForDemoReady(page, id, { timeout });
    await page.reload();
    await waitForDemoReady(page, id, { timeout });
    await page.goto(`${origin}${route}?capture=1`);
    await waitForDemoReady(page, id, { timeout });
    assert.equal(await page.getByRole('link', { name: 'Reset study' }).count(), 0, 'capture has no reset');
  });
  for (const [view, options] of viewports) await withPage(browser, options, async (page) => {
    const device = view === 'desktop' ? 'desktop' : 'touch';
    await page.goto(origin + `/#/x/${id}`);
    await preview(page, device, options, view);
    await waitForDemoReady(page, id, { timeout });
    await page.goBack();
    assert.equal(page.url(), `${origin}/#/x/${id}`);
    await workbench(page);
    const viewport = await viewportPosition(page);
    console.log(JSON.stringify({ probe: 'direct route after browser Back', view, viewport }));
    assertViewportPosition(viewport, options.viewport, `${view} direct route after browser Back`);
  });
}

async function regression(browser, origin) {
  for (const [device, options] of types) await withPage(browser, options, async (page) => {
    const loads = [];
    page.on('request', request => loads.push(new URL(request.url()).pathname));
    for (const other of ['bmx-endurance', 'eos-m6-lens-studio']) {
      if (control === 'wrong-archive') await page.route(`**/demo/${other}/`, intercepted => intercepted.fulfill({ status: 302, headers: { location: route } }), { times: 1 });
      // Start with a non-teapot preview so requests from the newest home exhibit cannot hide an eager import.
      await page.goto(`${origin}/#/x/bmx-endurance`);
      const card = await archiveCard(page, other);
      const navigation = page.waitForNavigation({ waitUntil: 'domcontentloaded' });
      await card.click();
      await navigation;
      const expected = `${origin}/demo/${other}/`;
      assert.equal(page.url(), expected, `${other} archive navigation`);
      loads.length = 0;
      await page.reload();
      const canvas = await waitForDemoReady(page, other, { timeout });
      assert(!loads.some(url => /\/assets\/createSilverTeapotModel-|\/demo\/silver-teapot\/|\/references\/silver-teapot\.jpg/.test(url)), `${other} must not fetch the teapot runtime or photograph`);
      assert.equal(await page.getByRole('link', { name: 'Reset study' }).count(), 0);
      const before = digest(await canvas.screenshot());
      const zoom = await stageGesture(page, canvas, device === 'touch');
      if (device === 'touch') await zoom();
      await page.waitForFunction(() => !document.querySelector('.ldr'));
      const after = digest(await canvas.screenshot());
      assert.notEqual(after, before, `${other} responds to input`);
      const back = page.getByRole('link', { name: /Back to (Showcase|Gallery)/i }).first();
      if (await back.count()) await back.click(); else await page.goBack();
      assert.equal(new URL(page.url()).pathname, '/');
      await screen(page, `${device}-regression-${other}`);
    }
  });
}

const fidelityModule = String.raw`
import * as T from 'three';
import { Viewer } from '/src/scene.ts';
import { createSilverTeapotModel } from '${stage}';
import { createModel } from 'virtual:teapot-original';

const w = 960, h = 720;
const container = document.getElementById('frame');
const viewer = new Viewer(container, { capture: true, cameraFov: 29, exposure: 1, environmentIntensity: 1 });
const subject = { original: createModel(), candidate: createSilverTeapotModel() };
const camera = viewer.camera;
const pixels = new OffscreenCanvas(w,h).getContext('2d', { willReadFrequently: true });
const shellName = 'Turned shell with recessed underside';
const xyz = (x,y,z) => new T.Vector3(x,y,z);
const index = (x,y) => (Math.min(Math.max(0,y),h-1)*w+Math.min(Math.max(0,x),w-1))*4;
const screen = p => {
  const q = p.clone().project(camera);
  return [(q.x*.5+.5)*w,(.5-q.y*.5)*h];
};
const spout = subject.original.getObjectByName('Spout taper, lip and returning bore');
subject.original.updateMatrixWorld(true);
const lip = spout.localToWorld(xyz(0,2.117,0));
const axis = xyz(0,1,0).transformDirection(spout.matrixWorld);
const views = [
  ['front', [0,3.7,10],[0,1.58,0]], ['quarter', [7.07,3.7,7.07],[0,1.58,0]],
  ['side', [10,3.7,0],[0,1.58,0]], ['rear', [0,3.7,-10],[0,1.58,0]],
  ['orbit30', [5,3.7,8.66],[0,1.58,0]],
  ['bore', lip.clone().addScaledVector(axis,2).add(xyz(0,0,.40)).toArray(),lip.toArray()],
  ['upper', [3.0,2.5,2.6],[1.16,1.61,.04]], ['lower', [3,.75,2.46],[1.20,.24,.04]],
  ['lid', [2.2,3.25,2.5],[0,2.21,0]], ['engraving', [-.12,1.05,3.2],[0,.85,.92]],
];
function shapeLandmarks(model) {
  model.updateMatrixWorld(true);
  const mesh = name => model.getObjectByName(name);
  const box = target => new T.Box3().setFromObject(target,true);
  const base = box(mesh('Foot • diagonal gadroon border'));
  const finial = box(mesh('Finial turned core'));
  return [mesh(spout.name).localToWorld(xyz(0,2.117,0)), xyz(0,finial.max.y,0),
    xyz(base.min.x,base.min.y,0),xyz(base.max.x,base.min.y,0),
    ...['Upper','Lower'].map(name => mesh(name+' ferrule assembly').getWorldPosition(xyz(0,0,0)))];
}
const shell = subject.original.getObjectByName(shellName);
const ray = new T.Raycaster();
// The off-axis satin panel changes by up to 0.138 between the original's pinned views.
const sample = [1.03,1.13,1.18,1.23].flatMap(a => [.96,1.44].map(y => {
  ray.set(xyz(Math.sin(a)*2,y,Math.cos(a)*2),xyz(-Math.sin(a),0,-Math.cos(a)));
  return ray.intersectObject(shell)[0].point;
}));
window.compareTeapot = (mutant) => {
  if (mutant === 'diffuse') {
    const shell = subject.candidate.getObjectByName(shellName);
    shell.material = new T.MeshStandardMaterial({ color: 0x929292, roughness: .88, metalness: 0 });
  }
  if (mutant === 'missing-reed') subject.candidate.getObjectByName('Shoulder • diagonal gadroon border').visible = false;
  const land = Object.fromEntries(Object.entries(subject).map(([key, model]) => [key,shapeLandmarks(model)]));
  const proof = [];
  for (const [name,eye,target] of views) {
    camera.position.fromArray(eye); camera.lookAt(...target); camera.updateMatrixWorld(true);
    const image = {}, rgba = {}, landmarks = {}, luminance = {};
    for (const [key, model] of Object.entries(subject)) {
      viewer.scene.add(model);
      viewer.renderer.render(viewer.scene,camera);
      image[key] = viewer.renderer.domElement.toDataURL('image/png').split(',')[1];
      pixels.clearRect(0,0,w,h); pixels.drawImage(viewer.renderer.domElement,0,0);
      rgba[key] = pixels.getImageData(0,0,w,h).data;
      landmarks[key] = land[key].map(screen);
      if (name === 'front' || name === 'orbit30') luminance[key] = sample.map(p => {
        const [x,y] = screen(p).map(Math.round); let sum = 0;
        for(let u=-2;u<=2;u++) for(let v=-2;v<=2;v++) {
          ray.setFromCamera({x:2*(x+u+.5)/w-1,y:1-2*(y+v+.5)/h},camera);
          if (ray.intersectObject(model)[0]?.object.name !== shellName) throw Error('luminance point is occluded');
          const i = index(x+u,y+v), d = rgba[key];
          sum += (.2126*d[i]+.7152*d[i+1]+.0722*d[i+2])/(255*25);
        }
        return sum;
      });
      model.removeFromParent();
    }
    let union=0, intersection=0, top=h, bottom=0;
    for(let i=3;i<rgba.original.length;i+=4) {
      const a=rgba.original[i]>127,b=rgba.candidate[i]>127;
      if(a||b) union++;
      if(a&&b) intersection++;
      if(a) { const y=Math.floor(i/(w*4)); top=Math.min(top,y); bottom=Math.max(bottom,y); }
    }
    const landmarkFraction = Math.max(...landmarks.original.map((a,i) => Math.hypot(a[0]-landmarks.candidate[i][0],a[1]-landmarks.candidate[i][1])))/(bottom-top);
    proof.push({ name, image, luminance, iou:intersection/union, landmarkFraction, occupied:union });
  }
  viewer.dispose();
  return { revision:T.REVISION, proof };
};
`;

async function fidelity(browser) {
  const source = process.env.TEAPOT_STUDY_DIR;
  assert(source, 'TEAPOT_STUDY_DIR is required');
  const modules = new Map([['virtual:teapot-instrument', fidelityModule]]);
  for (const [file, alias, sha] of [
    ['model.mjs', 'virtual:teapot-original', 'cf875b1fea39070e1c390decfd098fc83a4f0c02a795413d4343047aaa41d36a'],
    ['engraving.mjs', 'virtual:teapot-engraving', 'b1c419150c53aeaf66ddc8f9827511baae7f22cb451007a57a528d3886a9951f'],
  ]) {
    const bytes = await readFile(path.join(source, file));
    assert.equal(digest(bytes), sha, file);
    modules.set(alias, bytes.toString().replace('./engraving.mjs', 'virtual:teapot-engraving'));
  }
  const server = await devServer({ configFile: false, publicDir: false, optimizeDeps: { noDiscovery: true }, plugins: [{
    name: 'silver-teapot-proof',
    resolveId(id) { if (modules.has(id)) return '\0' + id; },
    load(id) { if (id.startsWith('\0')) return modules.get(id.slice(1)); },
    configureServer(server) {
      server.middlewares.use('/inspect-teapot', (_req, res) => {
        res.setHeader('Content-Type', 'text/html');
        res.end('<!doctype html><div id="frame" style="width:960px;height:720px"></div><script type="module" src="/@id/__x00__virtual:teapot-instrument"></script>');
      });
    },
  }] });
  try {
    await withPage(browser, { viewport: { width: 980, height: 740 }, deviceScaleFactor: 1 }, async (page) => {
      await page.goto(`${server.origin}/inspect-teapot?mask=1`);
      await page.waitForFunction(() => typeof window.compareTeapot === 'function');
      const { revision, proof } = await page.evaluate(mutant => window.compareTeapot(mutant), control);
      assert.equal(revision, '169');
      const measurements = [];
      for (const { name, image, ...sample } of proof) {
        assert(sample.occupied > 3000, `${name} did not render the object`);
        if (['front','quarter','side','rear'].includes(name)) {
          assert(sample.iou >= .98, `${name} silhouette IoU ${sample.iou}`);
          assert(sample.landmarkFraction <= .02, `${name} projected landmark error ${sample.landmarkFraction}`);
        }
        for (const [kind, png] of Object.entries(image)) {
          await writeFile(path.join(evidence, `${control ?? 'green'}-${kind}-${name}.png`), Buffer.from(png, 'base64'));
        }
        measurements.push({ name, ...sample });
      }
      const front = measurements.find(m => m.name === 'front').luminance;
      const orbit = measurements.find(m => m.name === 'orbit30').luminance;
      const original = orbit.original.map((next, i) => next - front.original[i]);
      const candidate = orbit.candidate.map((next, i) => next - front.candidate[i]);
      await writeFile(path.join(evidence, `${control ?? 'green'}-fidelity.json`), JSON.stringify({ revision, measurements, original, candidate },null,2));
      assert(original.length >= 8 && original.some(value => Math.abs(value) > .05), 'original shell has measurable view-dependent reflection');
      approx(candidate, original, .05, 'view-dependent luminance at 8 world samples');
      console.log(JSON.stringify({ revision, measurements, original, candidate }));
    });
  } finally { await server.close(); }
}

function assetSummary(model) {
  const box = new THREE.Box3(), point = new THREE.Vector3();
  let triangles = 0;
  model.updateMatrixWorld(true);
  model.traverse(object => {
    if (!object.isMesh) return;
    const { index, attributes } = object.geometry;
    triangles += (index?.count ?? attributes.position.count) / 3;
    for (let i = 0; i < attributes.position.count; i++) {
      box.expandByPoint(point.fromBufferAttribute(attributes.position, i).applyMatrix4(object.matrixWorld));
    }
  });
  return { triangles, min: box.min.toArray(), max: box.max.toArray() };
}

function gltfSummary(bytes, binary) {
  let gltf, bin;
  if (binary) {
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
    assert.equal(bytes.readUInt32LE(8), bytes.length, 'GLB header byte count');
    const jsonLength = bytes.readUInt32LE(12);
    gltf = JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength));
    bin = bytes.subarray(28 + jsonLength);
  } else {
    gltf = JSON.parse(bytes.toString());
    bin = Buffer.from(gltf.buffers[0].uri.split(',')[1], 'base64');
  }
  const names = gltf.nodes.map(node => node.name ?? '');
  for (const expected of [/Silver Teapot by hoainho/, /Spout.*returning bore/, /Scrolled grip/]) {
    assert(names.some(name => expected.test(name)), `glTF simulates a complete credited assembly: ${expected}`);
  }
  assert(gltf.materials.some(mat => mat.pbrMetallicRoughness.baseColorTexture && mat.pbrMetallicRoughness.metallicRoughnessTexture),
    'engraving albedo and PBR roughness survive glTF');
  const box = new THREE.Box3(), point = new THREE.Vector3();
  let triangles = 0;
  function visit(index, parent) {
    const node = gltf.nodes[index];
    const local = node.matrix ? new THREE.Matrix4().fromArray(node.matrix) : new THREE.Matrix4().compose(
      new THREE.Vector3().fromArray(node.translation ?? [0,0,0]),
      new THREE.Quaternion().fromArray(node.rotation ?? [0,0,0,1]),
      new THREE.Vector3().fromArray(node.scale ?? [1,1,1]));
    const world = new THREE.Matrix4().multiplyMatrices(parent, local);
    if (node.mesh !== undefined) for (const primitive of gltf.meshes[node.mesh].primitives) {
      assert.equal(primitive.mode ?? 4, 4);
      const accessor = gltf.accessors[primitive.attributes.POSITION];
      const view = gltf.bufferViews[accessor.bufferView];
      assert.equal(accessor.componentType, 5126);
      assert.equal(accessor.type, 'VEC3');
      triangles += (primitive.indices === undefined ? accessor.count : gltf.accessors[primitive.indices].count) / 3;
      const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
      for (let i = 0; i < accessor.count; i++) {
        const at = start + i * (view.byteStride ?? 12);
        box.expandByPoint(point.set(bin.readFloatLE(at), bin.readFloatLE(at + 4), bin.readFloatLE(at + 8)).applyMatrix4(world));
      }
    }
    for (const child of node.children ?? []) visit(child, world);
  }
  for (const node of gltf.scenes[gltf.scene ?? 0].nodes) visit(node, new THREE.Matrix4());
  return { triangles, min: box.min.toArray(), max: box.max.toArray(), textures: gltf.textures.length };
}

function usdzSummary(bytes) {
  const archive = unzipSync(bytes);
  assert(archive['model.usda']);
  const model = strFromU8(archive['model.usda']);
  const box = new THREE.Box3(), point = new THREE.Vector3(), matrix = new THREE.Matrix4();
  let triangles = 0;
  for (const [, filename, transform] of model.matchAll(/references = @\.\/(geometries\/[^@]+)@[^]*?xformOp:transform = ([^\n]+)/g)) {
    matrix.fromArray(transform.match(/[-\d.e+]+/g).map(Number));
    const mesh = strFromU8(archive[filename]);
    const faces = /\bfaceVertexCounts = \[([^\]]+)]/.exec(mesh)[1].split(',').map(Number);
    assert(faces.every(count => count === 3), 'USDZ triangle topology');
    triangles += faces.length;
    const points = /\bpoints = \[([^\]]+)]/.exec(mesh)[1].matchAll(/\(([^)]+)\)/g);
    for (const [, position] of points) box.expandByPoint(point.fromArray(position.split(',').map(Number)).applyMatrix4(matrix));
  }
  return { triangles, min: box.min.toArray(), max: box.max.toArray(), textures: Object.keys(archive).filter(name => /^textures\//.test(name)).length };
}

async function captureDownload(page, target) {
  const result = page.waitForEvent('download', { timeout });
  await target.click();
  const download = await result;
  const stash = await download.path();
  const bytes = await readFile(stash);
  return { bytes, filename: download.suggestedFilename() };
}

async function downloads(browser, origin) {
  const engraving = `${sourcePath}/engraving.ts`;
  const plugins = [];
  if (control === 'missing-engraving') {
    const root = process.cwd();
    const entry = (await sourceCatalog(root)).find(entry => entry.id === id);
    assert(entry, 'source catalog contains the teapot before mutation');
    const files = unzipSync(await createSourceArchive(root, entry, await filesBelow('public')));
    assert(files[engraving], 'the unmodified fixture must contain engraving');
    delete files[engraving];
    const mutant = Buffer.from(zipSync(files));
    // Browser-managed attachment requests can bypass Playwright routing. Serve the mutant
    // as an attachment from the fixture server; this never changes the staged or dev archive.
    plugins.push({
      name: 'silver-teapot-missing-engraving',
      enforce: 'pre',
      configureServer(vite) {
        vite.middlewares.use(`/source/${id}.zip`, (_req, res) => {
          res.setHeader('Content-Type', 'application/zip');
          res.setHeader('Content-Disposition', `attachment; filename="${id}-source.zip"`);
          res.end(mutant);
        });
      },
    });
  }
  const dev = await devServer({ optimizeDeps: { noDiscovery: true }, plugins });
  try {
    await withPage(browser, types[0][1], async page => {
      await page.goto(dev.origin + route);
      await waitForDemoReady(page, id, { timeout });
      await openInspector(page);
      await page.getByRole('tab', { name: 'Export' }).click();
      const { bytes, filename } = await captureDownload(page, page.getByRole('button', { name: /Download source code/i }));
      assert.equal(filename, `${id}-source.zip`);
      const archive = unzipSync(bytes);
      assert(archive[engraving], 'portable ZIP keeps the editable engraving');
      assert(archive[stage.slice(1)], 'portable ZIP keeps the editable model');
      const manifest = JSON.parse(strFromU8(archive['manifest.json']));
      assert.deepEqual(manifest.files, Object.keys(archive).sort());
      assert.equal(digest(archive[`assets/references/${id}.jpg`]), 'aad6498986cafa97dbd0aeeaac7e1623e3a20468cbbbfea1299f02fcac9ae43b');
      console.log(JSON.stringify({ download: filename, bytes: bytes.length, sha256: digest(bytes), files: manifest.files.length }));
    });
  } finally { await dev.close(); }

  const manifest = JSON.parse(await readFile(path.join(dist, 'source/index.json'), 'utf8'));
  const entry = manifest.archives[id];
  assert(entry, 'production manifest contains the teapot');
  assert.equal(entry.url, `https://github.com/img2threejs/img2threejs-showcase/releases/download/${manifest.tag}/${id}-source.zip`);
  const staged = await readFile(`.release/showcase-sources/${entry.filename}`);
  assert.equal(entry.bytes, staged.length);
  assert.equal(entry.sha256, digest(staged));
  await withPage(browser, types[0][1], async page => {
    await page.goto(origin + route);
    await waitForDemoReady(page, id, { timeout });
    await openInspector(page);
    await page.getByRole('tab', { name: 'Export' }).click();
    // Observe the actual native download link before any network request to the unpublished release.
    let resolveRelease;
    const release = new Promise(resolve => { resolveRelease = resolve; });
    await page.exposeFunction('observeTeapotReleaseLink', resolveRelease);
    await page.evaluate(() => {
      document.addEventListener('click', event => {
        const link = event.target;
        if (!(link instanceof HTMLAnchorElement) || !link.hasAttribute('download') || link.origin === location.origin) return;
        event.preventDefault();
        void window.observeTeapotReleaseLink({ url: link.href, filename: link.download });
      }, true);
    });
    await page.getByRole('button', { name: /Download source code/i }).click();
    assert.deepEqual(await Promise.race([release, page.waitForTimeout(timeout).then(() => 'no release link')]),
      { url: entry.url, filename: entry.filename });

    const formats = ['glb', 'gltf', 'obj', 'stl', 'ply', 'usdz'];
    assert.deepEqual(await page.locator('[data-export-format]').evaluateAll(nodes => nodes.map(node => node.dataset.exportFormat)), formats);
    for (const format of formats) {
      const { bytes, filename } = await captureDownload(page, page.locator(`[data-export-format=${format}]`));
      assert(filename.endsWith(`.${format}`), filename);
      let summary;
      if (format === 'glb' || format === 'gltf') summary = gltfSummary(bytes, format === 'glb');
      else if (format === 'usdz') summary = usdzSummary(bytes);
      else if (format === 'obj') summary = assetSummary(new OBJLoader().parse(bytes.toString()));
      else {
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        const geometry = format === 'stl' ? new STLLoader().parse(buffer) : new PLYLoader().parse(buffer);
        summary = assetSummary(new THREE.Mesh(geometry));
      }
      assert.equal(summary.triangles, fixture.triangles, `${format} triangle count`);
      approx(summary.min, fixture.bboxMin, .001, `${format} assembled minimum`);
      approx(summary.max, fixture.bboxMax, .001, `${format} assembled maximum`);
      console.log(JSON.stringify({ format, filename, bytes: bytes.length, sha256: digest(bytes), ...summary }));
    }
  });
}

const modes = { fidelity, journey, downloads, routes, regression };
assert(Object.hasOwn(modes, mode), `choose ${Object.keys(modes).join(', ')}`);
assert(evidence && path.isAbsolute(evidence), 'TEAPOT_EVIDENCE_DIR must be absolute');
assert(!`${path.resolve(evidence)}${path.sep}`.startsWith(path.resolve(dist) + path.sep), 'evidence must not ship in dist');
const tooling = process.env.TEAPOT_BROWSER_TOOLING;
assert(tooling && path.isAbsolute(tooling), 'TEAPOT_BROWSER_TOOLING must point to the approved external Node/CloakBrowser package directory');
// Resolve the external, approved install instead of copying it or changing the gallery lockfile.
const { launch } = await import(pathToFileURL(createRequire(path.join(tooling, 'package.json')).resolve('cloakbrowser')).href);
await mkdir(evidence, { recursive: true });
const server = mode === 'fidelity' ? undefined : await startPagesServer(dist);
let browser;
try {
  browser = await launch({ headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  console.log(`${mode} on CloakBrowser ${browser.version()} (Node ${process.version} ${process.arch})`);
  await modes[mode](browser, server?.origin);
} finally {
  await browser?.close();
  await server?.close();
}
