import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import test, { after } from 'node:test';
import { pathToFileURL } from 'node:url';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { unzipSync } from 'three/addons/libs/fflate.module.js';
import { startPagesServer } from '../share/pages-server.mjs';

const id = 'eos-m6-mark-ii';
const root = path.resolve(import.meta.dirname, '../..');
const dist = process.env.EOS_DIST ?? path.join(root, 'dist');
const negative = process.env.EOS_NEGATIVE_CONTROL;
const label = 'Authored model study';
const capture = (page, dir, name) => page.screenshot({ path: path.join(dir, `${name}.png`), timeout: 15_000 });
const profiles = [
  ['desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }],
  ['touch', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
];

let browser;
after(() => browser?.close());

async function setup(t, profile, options) {
  assert.ok(process.env.EOS_BROWSER_TOOLS, 'set EOS_BROWSER_TOOLS to the existing Node20 browser tooling node_modules');
  assert.ok(process.env.EOS_EVIDENCE_DIR, 'set EOS_EVIDENCE_DIR to a fresh directory outside the repository');
  const dir = path.resolve(process.env.EOS_EVIDENCE_DIR, profile);
  await mkdir(dir, { recursive: true });
  if (!browser) {
    const require = createRequire(path.join(process.env.EOS_BROWSER_TOOLS, '..', 'package.json'));
    const { launch } = await import(pathToFileURL(require.resolve('cloakbrowser')).href);
    browser = await launch({ headless: true, args: ['--enable-gpu', '--enable-webgl',
      '--ignore-gpu-blocklist', '--use-angle=metal', '--disable-background-networking', '--disable-sync',
      '--metrics-recording-only'] });
  }
  const server = await startPagesServer(dist);
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const errors = [], requests = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().startsWith('Lens Studio could not start')) errors.push(message.text());
  });
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  // Measure only local dependencies and keep the entire browser run offline outside loopback.
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue() : route.abort());
  page.on('response', (response) => {
    if (new URL(response.url()).hostname === '127.0.0.1' && response.status() >= 400) {
      errors.push(`${response.status()} ${response.url()}`);
    }
  });
  const activate = (locator) => options.hasTouch ? locator.tap() : locator.click();
  t.after(async () => {
    await writeFile(path.join(dir, 'browser.json'), JSON.stringify({ browser: browser.version(), options, errors, requests }, null, 2));
    await context.close();
    await server.close();
  });
  return { page, activate, server, dir, requests, errors };
}

async function home(page, origin) {
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  // Gate the visible Archive and intro release together. The cold shell shares the first-render
  // budget: the initial WebGL frame can delay the driver's DOM observation past the action timeout.
  await page.locator('html:not([data-intro="pending"]) #archive-grid').waitFor({ timeout: 30_000 });
}

async function readyPreview(page, subject) {
  await page.waitForFunction((id) => {
    const state = window.__IMG2THREEJS_WORKBENCH__;
    return state?.model === id && state.frame > 0;
  }, subject, { timeout: 30_000 });
}

async function galleryLayout(page) {
  return page.evaluate(() => ({
    viewport: innerWidth, content: document.documentElement.scrollWidth,
    bodyOverflow: getComputedStyle(document.body).overflowX,
  }));
}

async function ready(page, subject) {
  await page.waitForFunction((name) => {
    if (window.__IMG2THREEJS_RUNTIME__?.model !== name) return false;
    if (name !== 'monster-tree') return window.__IMG2THREEJS_READY__;
    // The forest minigame owns the generic viewer's ready flag. Measure in the normal pose inspector.
    const hud = document.querySelector('.groot-hud');
    return hud?.dataset.playing === 'false' && window.__IMG2THREEJS_VIEWER__?.renderer.info.render.calls > 0;
  }, subject, { timeout: 30_000 });
  const surface = await page.evaluate(() => {
    const viewer = window.__IMG2THREEJS_VIEWER__;
    const renderer = viewer.renderer;
    const canvas = renderer.domElement;
    const gl = renderer.getContext();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, renderDpr: renderer.getPixelRatio(),
      viewport: [innerWidth, innerHeight], dpr: devicePixelRatio, touch: navigator.maxTouchPoints,
      framebuffer: [canvas.width, canvas.height], canvasCss: [canvas.clientWidth, canvas.clientHeight],
      gpu: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
      lost: gl.isContextLost(), overflow: document.documentElement.scrollWidth - innerWidth };
  });
  assert.ok(surface.calls > 0 && surface.triangles > 0 && !surface.lost, 'nonblank WebGL frame');
  assert.ok(surface.framebuffer.every((px) => px > 0));
  assert.ok(surface.overflow <= 1, 'the viewer has no horizontal overflow');
  return surface;
}

async function inspector(page, activate, tab) {
  const toggle = page.locator('#panel-toggle');
  if (await toggle.getAttribute('aria-expanded') === 'false') {
    await activate(page.locator('.demo-panel-bar'));
    await page.locator('#panel-toggle[aria-expanded="true"]').waitFor({ state: 'attached' });
  }
  await activate(page.locator(`#demo-tab-${tab}`));
}

async function selectPreview(page, activate, subject) {
  const palette = page.locator('#wb-open-palette');
  if (await palette.isVisible()) {
    await activate(palette);
    const input = page.locator('#pal-input');
    await input.waitFor();
    await input.fill(subject);
    await activate(page.locator(`#pal-option-${subject}`));
  } else {
    // Compact workbench hides the palette launcher; use the existing shareable Preview URL.
    await page.goto(new URL(`/#/x/${subject}`, page.url()).href);
  }
  await page.waitForURL((url) => url.hash === `#/x/${subject}`);
  await page.locator(`#wb-open-full[href="/demo/${subject}/"]`).waitFor();
}

async function motionSnapshot(page) {
  return page.evaluate(() => {
    const model = window.__IMG2THREEJS_VIEWER__.scene.getObjectByName('Silver EOS M6 Mark II study');
    const pivot = model.getObjectByName('Tilting LCD');
    const matrices = [];
    model.traverse((object) => matrices.push([...object.matrixWorld.elements]));
    return { angle: pivot.rotation.x, active: model.userData.sculptRuntime.animationController.active, matrices };
  });
}

async function waitForPose(page, kind) {
  await page.waitForFunction((wanted) => {
    const model = window.__IMG2THREEJS_VIEWER__?.scene.getObjectByName('Silver EOS M6 Mark II study');
    const angle = model?.getObjectByName('Tilting LCD').rotation.x;
    return wanted === 'peak' ? Math.abs(angle * 180 / Math.PI - 35) <= 1 : angle === 0;
  }, kind);
}

async function frameIntervals(page, duration) {
  return page.evaluate((ms) => new Promise((resolve) => {
    const data = [];
    requestAnimationFrame(function first(start) {
      let previous = start;
      requestAnimationFrame(function next(time) {
        data.push(time - previous);
        previous = time;
        if (time - start < ms) return requestAnimationFrame(next);
        data.sort((a, b) => a - b);
        resolve({ samples: data.length, medianMs: data[Math.ceil(data.length * .5) - 1], p95Ms: data[Math.ceil(data.length * .95) - 1] });
      });
    });
  }), duration);
}

async function dragOrbit(page, touch, selector = '.demo-canvas-mount canvas') {
  const rect = await page.locator(selector).boundingBox();
  const x = Math.round(rect.x + rect.width * .68), y = Math.round(rect.y + rect.height * .42);
  const distance = Math.round(rect.width * .35);
  if (!touch) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - distance, y + 18, { steps: 16 });
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let step = 1; step <= 16; step++) await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [{ x: x - distance * step / 16, y: y + 18 * step / 16 }],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally { await cdp.detach(); }
}

async function archiveCard(page) {
  const card = page.locator(`[data-archive-id="${id}"]`);
  assert.equal(await card.count(), 1, 'Archive lists one independent Mark II study');
  assert.match(await card.locator('figcaption').innerText(), /Authored model study/i);
  assert.match(await card.locator('img').getAttribute('alt'), /Authored render of.*EOS M6 Mark II/i);
  assert.match(await card.locator('.archive-meta').innerText(), /Authored model study/i);
  return card;
}

async function pointOnArchiveCard(page, card) {
  // Locator scrolling waits for two stable layout frames before scrolling. Do the actual scroll,
  // then wait for the decoded image, visible reveal, and a genuine hit on the settled card.
  await card.evaluate((link) => link.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const point = await page.waitForFunction((exhibit) => {
    const link = document.querySelector(`[data-archive-id="${exhibit}"]`);
    const image = link?.querySelector('img');
    if (!image?.complete || image.naturalWidth === 0 || Number(getComputedStyle(link).opacity) < .99) return false;
    const { left, right, top, bottom } = link.getBoundingClientRect();
    const x = (left + right) / 2;
    const y = (Math.max(top, 0) + Math.min(bottom, innerHeight)) / 2;
    return link.contains(document.elementFromPoint(x, y)) && { x, y, left, right };
  }, id);
  return point.jsonValue();
}

for (const [profile, options] of profiles) {
  test(`Browser: journey (${profile})`, { timeout: 120_000 }, async (t) => {
    const { page, activate, server, dir, requests, errors } = await setup(t, `journey-${profile}`, options);
    const start = performance.now();
    await home(page, server.origin);
    assert.equal(new URL(page.url()).hash, '', 'initial loading leaves the bare address alone');
    const card = await archiveCard(page);
    await readyPreview(page, 'zoom-lens');
    const homeReady = performance.now();
    const velun = page.locator('[data-archive-id="zoom-lens"]');
    assert.equal(await velun.getAttribute('data-updated-at'), '2026-12-16');
    assert.equal(await velun.locator('.archive-live').textContent(), 'Rendered study');
    assert.match(await velun.locator('.archive-meta').textContent(), /Authored geometry/);
    assert.ok(!requests.some((request) => /\/assets\/createEosM6MarkIIModel-.*\.js$/.test(request)), 'camera runtime is not requested by landing page');
    const layout = await galleryLayout(page);
    assert.equal(layout.bodyOverflow, 'hidden', 'gallery clips decorative overflow');
    const latest = page.locator(`[data-showcase-id="${id}"]`);
    assert.equal(await latest.count(), 1, 'the Mark II appears in Latest after the same-day public VELUN study');
    assert.equal(await page.locator('.hero-latest-item').first().getAttribute('data-showcase-id'), 'zoom-lens');
    assert.equal(await latest.locator('figcaption').textContent(), label);
    assert.match(await latest.locator('img').getAttribute('alt'), /Authored render of.*EOS M6 Mark II/i);
    const { left, right } = await pointOnArchiveCard(page, card);
    assert.ok(left >= -1 && right <= options.viewport.width + 1, 'authored card fits inside the viewport horizontally');
    await capture(page, dir, 'gallery');
    const { x, y } = await pointOnArchiveCard(page, card);
    const archiveReady = performance.now();
    if (options.hasTouch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await page.waitForURL((url) => url.pathname === `/demo/${id}/`);
    const measured = await ready(page, id);
    const inspectorReady = performance.now();
    assert.deepEqual(measured.viewport, [options.viewport.width, options.viewport.height]);
    if (options.hasTouch) assert.ok(measured.touch > 0 && measured.dpr >= 2);
    assert.ok(requests.some((request) => /\/assets\/createEosM6MarkIIModel-.*\.js$/.test(request)), 'camera runtime loads on selection');
    await inspector(page, activate, 'details');
    assert.equal(await page.locator('.demo-ref figcaption').textContent(), label);
    assert.match(await page.locator('.demo-ref img').getAttribute('alt'), /Authored render of.*EOS M6 Mark II/i);
    const badge = page.locator('.badge-ref');
    assert.equal(await badge.textContent(), label);
    assert.match(await badge.getAttribute('title'), /render of this model, not its input/i);
    await capture(page, dir, 'inspector');
    await inspector(page, activate, 'animation');
    assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), false);
    const tilt = page.getByRole('button', { name: /Tilt Rear Screen/ });
    const stop = page.getByRole('button', { name: /Stop and Return to Idle/i });
    await activate(tilt);
    await waitForPose(page, 'peak');
    assert.equal((await motionSnapshot(page)).active, 'tilt-screen');
    await activate(stop);
    assert.equal((await motionSnapshot(page)).angle, 0);
    assert.equal((await motionSnapshot(page)).active, 'idle');
    await capture(page, dir, 'reset');

    const back = page.getByRole('link', { name: 'Back to Showcase' });
    const backPoint = await back.boundingBox();
    assert.ok(backPoint);
    const backX = backPoint.x + backPoint.width / 2, backY = backPoint.y + backPoint.height / 2;
    assert.ok(await back.evaluate((link, [x, y]) => link.contains(document.elementFromPoint(x, y)), [backX, backY]));
    const backActions = [];
    await page.exposeFunction('recordEosNavigation', (trusted, active) => backActions.push({ trusted, active }));
    await back.evaluate((link) => link.addEventListener('click', (event) => {
      const model = window.__IMG2THREEJS_VIEWER__.scene.getObjectByName('Silver EOS M6 Mark II study');
      void window.recordEosNavigation(event.isTrusted, model.userData.sculptRuntime.animationController.active);
    }, { capture: true, once: true }));
    await activate(tilt);
    await waitForPose(page, 'peak');
    if (options.hasTouch) await page.touchscreen.tap(backX, backY);
    else await page.mouse.click(backX, backY);
    await page.waitForURL((url) => url.pathname === '/');
    await page.locator('#archive-grid').waitFor();
    assert.deepEqual(backActions, [{ trusted: true, active: 'tilt-screen' }], 'Back is used while the real motion is active');
    await capture(page, dir, 'return');

    const reopen = await pointOnArchiveCard(page, card);
    if (options.hasTouch) {
      await page.touchscreen.tap(reopen.x, reopen.y);
    } else {
      await card.focus();
      assert.equal(await card.evaluate((link) => document.activeElement === link), true);
      await page.keyboard.press('Enter');
    }
    await page.waitForURL((url) => url.pathname === `/demo/${id}/`);
    await ready(page, id);
    const reopened = await motionSnapshot(page);
    assert.equal(reopened.active, 'idle');
    assert.equal(reopened.angle, 0);
    await capture(page, dir, 'reopened');
    await activate(page.getByRole('link', { name: 'Back to Showcase' }));
    await page.locator('#archive-grid').waitFor();
    await selectPreview(page, activate, id);
    await readyPreview(page, id);
    assert.match(await page.locator('#wb-ref figcaption').innerText(), /Authored model study/i);
    assert.match(await page.locator('#wb-ref-img').getAttribute('alt'), /Authored render of/);
    assert.match(await page.locator('#wb-ref-origin').textContent(), /^public specs$/);
    await activate(page.locator('#wb-open-full'));
    await ready(page, id);
    const rest = await motionSnapshot(page);
    assert.equal(rest.active, 'idle');
    assert.equal(rest.angle, 0);
    await activate(page.getByRole('link', { name: 'Back to Showcase' }));
    await page.locator('#archive-grid').waitFor();
    await selectPreview(page, activate, id);
    await selectPreview(page, activate, 'tropical-island');
    assert.match(await page.locator('#wb-ref figcaption').innerText(), /SOURCE IMAGE/);
    assert.match(await page.locator('#wb-ref-img').getAttribute('alt'), /Reference image used to reconstruct Tropical Island/);
    assert.match(await page.locator('#wb-ref-origin').textContent(), /^reference$/);
    if (!options.hasTouch) {
      await page.goto(`${server.origin}/?eos-route-probe=1#/x/not-a-catalog-exhibit`);
      await page.waitForURL((url) => url.hash === '#/x/zoom-lens');
      await readyPreview(page, 'zoom-lens');
      assert.equal(await page.locator('#wb-ref figcaption').textContent(), 'Rendered study / Authored geometry');
      await activate(page.locator('#wb-open-full'));
      await ready(page, 'zoom-lens');
      await inspector(page, activate, 'details');
      assert.equal(await page.locator('.demo-ref figcaption').textContent(), 'Rendered study');
      assert.equal(await page.locator('.badge-ref').textContent(), 'Authored geometry');
      await page.getByRole('link', { name: /Pinned authored source/ }).waitFor();
    }
    assert.deepEqual(errors, []);
    assert.ok(process.env.EOS_BASELINE_DIST, 'set EOS_BASELINE_DIST to the measured clean Pages output');
    const baseline = await startPagesServer(process.env.EOS_BASELINE_DIST);
    try {
      await home(page, baseline.origin);
      const before = await galleryLayout(page);
      assert.ok(layout.content - layout.viewport <= before.content - before.viewport,
        'authored entry adds no gallery overflow over the clean baseline');
      assert.equal(layout.viewport, before.viewport, 'authored entry does not change layout viewport width');
      t.diagnostic(JSON.stringify({ ...measured, galleryLayout: layout, baselineGalleryLayout: before,
        homeReadyMs: Math.round(homeReady - start), archiveReadyMs: Math.round(archiveReady - homeReady),
        inspectorReadyMs: Math.round(inspectorReady - archiveReady) }));
    } finally {
      await baseline.close();
    }
  });

  test(`Browser: hinge and reset (${profile})`, { timeout: 90_000 }, async (t) => {
    const { page, activate, server, dir, errors } = await setup(t, `motion-${profile}`, options);
    await page.goto(`${server.origin}/demo/${id}/`);
    const measured = await ready(page, id);
    assert.ok(measured.calls <= 160 && measured.triangles <= 100_000, 'neutral renderer budget');
    await dragOrbit(page, options.hasTouch);
    await inspector(page, activate, 'animation');
    const tilt = page.getByRole('button', { name: /Tilt Rear Screen/ });
    const stop = page.getByRole('button', { name: /Stop and Return to Idle/i });
    const explode = page.locator('#demo-explode');
    const rest = await motionSnapshot(page);
    assert.equal(rest.active, 'idle');
    assert.equal(rest.angle, 0);
    await activate(tilt);
    await waitForPose(page, 'peak');
    const peak = await motionSnapshot(page);
    assert.ok(Math.abs(peak.angle * 180 / Math.PI - 35) <= 1, 'peak tilt visible in the running inspector');
    await capture(page, dir, 'peak');
    if (negative !== 'stop') await activate(stop);
    const reset = await motionSnapshot(page);
    assert.equal(reset.angle, 0, 'Stop restores the angle immediately');
    assert.equal(reset.active, 'idle');
    await capture(page, dir, 'reset');
    await activate(tilt);
    await waitForPose(page, 'peak');
    await activate(explode);
    await activate(stop);
    assert.equal(await explode.getAttribute('aria-pressed'), 'true');
    const expanded = await motionSnapshot(page);
    assert.ok(expanded.matrices.some((row, i) => row.some((value, j) => Math.abs(value - rest.matrices[i][j]) > .0001)), 'parts really exploded');
    await activate(explode);
    assert.equal(await explode.getAttribute('aria-pressed'), 'false');
    await page.waitForFunction((expected) => {
      const model = window.__IMG2THREEJS_VIEWER__.scene.getObjectByName('Silver EOS M6 Mark II study');
      let i = 0, equal = true;
      model.traverse((object) => {
        equal &&= object.matrixWorld.elements.every((value, j) => Math.abs(value - expected[i][j]) <= 1e-6);
        i++;
      });
      return equal;
    }, rest.matrices);
    await activate(tilt);
    await waitForPose(page, 'peak');
    await waitForPose(page, 'rest');
    assert.equal((await motionSnapshot(page)).active, 'idle');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await activate(tilt);
    assert.ok(Math.abs((await motionSnapshot(page)).angle * 180 / Math.PI - 35) <= 1, 'reduced motion starts at the settled pose');
    await activate(stop);
    assert.equal((await motionSnapshot(page)).angle, 0);
    await page.goto(`${server.origin}/demo/${id}/?capture=1`);
    await ready(page, id);
    assert.equal((await motionSnapshot(page)).angle, 0, 'fixed-view capture starts neutral');
    assert.equal(await page.getByRole('button', { name: /Tilt Rear Screen/ }).count(), 0, 'capture does not autoplay or expose motion controls');
    assert.deepEqual(errors, []);
    t.diagnostic(JSON.stringify({ ...measured, peakDeg: peak.angle * 180 / Math.PI, parts: rest.matrices.length, maxMatrixDelta: 1e-6 }));
  });

  test(`Browser: views and performance (${profile})`, { timeout: 90_000 }, async (t) => {
    const { page, activate, server, dir } = await setup(t, `performance-${profile}`, options);
    const results = {};
    const original = 'eos-m6-lens-studio';
    for (const subject of [original, id]) {
      await page.goto(`${server.origin}/demo/${subject}/`);
      const isOriginal = subject === original;
      let measured;
      if (isOriginal) {
        await readyLensStudio(page);
        measured = await page.evaluate(() => {
          const canvas = document.querySelector('#eos-m6-lens-studio').shadowRoot.getElementById('scene');
          const gl = canvas.getContext('webgl2');
          const gpu = gl.getExtension('WEBGL_debug_renderer_info');
          return { viewport: [innerWidth, innerHeight], dpr: devicePixelRatio, touch: navigator.maxTouchPoints,
            framebuffer: [canvas.width, canvas.height], canvasCss: [canvas.clientWidth, canvas.clientHeight],
            renderDpr: canvas.width / canvas.clientWidth, gpu: gl.getParameter(gpu?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) };
        });
      } else {
        await inspector(page, activate, 'animation');
        measured = await ready(page, subject);
      }
      await frameIntervals(page, 500);
      const idle = await frameIntervals(page, 1400);
      const orbitMeasurement = frameIntervals(page, 1400);
      await dragOrbit(page, options.hasTouch, isOriginal ? '#room #scene' : undefined);
      const orbit = await orbitMeasurement;
      assert.ok(idle.samples >= 3 && orbit.samples >= 3, 'visible frames measured after warm-up');
      results[subject] = { ...measured, idle, orbit };
      if (subject === id) {
        const tiltMeasurement = frameIntervals(page, 1400);
        await activate(page.getByRole('button', { name: /Tilt Rear Screen/ }));
        await dragOrbit(page, options.hasTouch);
        results[subject].orbitAndTilt = await tiltMeasurement;
        assert.ok(results[subject].orbitAndTilt.samples >= 3, 'visible frames measured during the camera action');
      }
    }
    const neutralDrawCalls = negative === 'performance' ? results[id].calls + 160 : results[id].calls;
    assert.ok(neutralDrawCalls <= 160, 'camera draw call budget');
    await writeFile(path.join(dir, 'timings.json'), JSON.stringify(results, null, 2));
    t.diagnostic(JSON.stringify(results));
  });
}

async function download(page, activate, button, pathname) {
  const pending = page.waitForEvent('download', { timeout: 20_000 });
  await activate(button);
  const file = await pending;
  assert.equal(await file.failure(), null, 'browser finished the download');
  await file.saveAs(pathname);
  return file.suggestedFilename();
}

async function verifyGlb(file) {
  const bytes = await readFile(file);
  assert.equal(bytes.subarray(0, 4).toString(), 'glTF');
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  // The model contains no image resources; only ProgressEvent is missing in the Node GLTFLoader path.
  globalThis.ProgressEvent ??= class extends Event { constructor(type, detail) { super(type); Object.assign(this, detail); } };
  const parsed = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const scene = parsed.scene;
  assert.ok(scene.getObjectByName('Camera_body'));
  assert.ok(scene.getObjectByName('Tilting_LCD'));
  assert.ok(scene.getObjectByName('EVF-DC2_finder'));
  assert.ok(scene.getObjectByName('Filter_seat'));
  const bounds = new Box3().setFromObject(scene, true).getSize(new Vector3()).toArray();
  assert.ok(bounds.every(Number.isFinite));
  const expected = [2.392, 1.82, 1.676];
  bounds.forEach((size, i) => assert.ok(Math.abs(size - expected[i]) < .08, `exported axis ${i} extents: ${bounds}`));
  scene.traverse((node) => {
    const positions = node.geometry?.getAttribute('position');
    if (positions) assert.ok(positions.array.every(Number.isFinite));
  });
  return { bytes: bytes.length, bounds };
}

test('Browser: downloads and regression', { timeout: 180_000 }, async (t) => {
  const { page, activate, server, dir, errors } = await setup(t, 'downloads', profiles[0][1]);
  const devOrigin = process.env.EOS_DEV_ORIGIN;
  assert.ok(devOrigin, 'set EOS_DEV_ORIGIN to the local ephemeral Vite origin');
  await page.goto(`${server.origin}/demo/${id}/`);
  await ready(page, id);
  await inspector(page, activate, 'export');
  const glb = path.join(dir, 'downloaded.glb');
  assert.match(await download(page, activate, page.locator('[data-export-format="glb"]'), glb), /\.glb$/);
  const measured = await verifyGlb(glb);
  await page.goto(`${devOrigin}/#/demo/${id}`);
  await ready(page, id);
  await inspector(page, activate, 'export');
  const zip = path.join(dir, 'downloaded-source.zip');
  assert.equal(await download(page, activate, page.locator('#demo-export-source'), zip), `${id}-source.zip`);
  const bytes = await readFile(zip);
  const archive = unzipSync(bytes);
  const manifest = JSON.parse(Buffer.from(archive['manifest.json']).toString('utf8'));
  if (negative === 'download') manifest.showcase = 'other-exhibit';
  assert.equal(manifest.showcase, id, 'download must belong to the selected exhibit');
  assert.ok(archive[`assets/references/${id}.webp`]);
  assert.ok(!manifest.files.some((name) => name.endsWith('.glb')));
  const index = await (await fetch(`${server.origin}/source/index.json`)).json();
  assert.equal(createHash('sha256').update(bytes).digest('hex'), index.archives[id].sha256);
  await regressions(page, activate, server.origin, dir);
  assert.deepEqual(errors, []);
  t.diagnostic(JSON.stringify({ glb: measured, zipBytes: bytes.length, zipFiles: manifest.files }));
});

async function reviewMonsterPoses(page, activate) {
  const button = page.locator('.groot-mode');
  await button.waitFor({ timeout: 50_000 });
  assert.equal(await button.textContent(), 'Review poses');
  await activate(button);
  await page.locator('.groot-hud[data-playing="false"] .groot-mode').waitFor();
  assert.equal(await button.textContent(), 'Enter forest');
}

async function readyLensStudio(page) {
  await page.waitForFunction(() => {
    const host = document.querySelector('#eos-m6-lens-studio');
    return host?.dataset.ready === 'yes' || host?.shadowRoot?.querySelector('#wait.error');
  }, null, { timeout: 35_000 });
  assert.ok(!(await page.locator('#room #wait.error').count()), 'the original Lens Studio loaded');
}

async function regressions(page, activate, origin, dir) {
  await page.goto(`${origin}/demo/eos-m6-lens-studio/`);
  await readyLensStudio(page);
  await activate(page.getByRole('button', { name: 'EF-M 22mm f/2 STM' }));
  await page.locator('#room [data-lens="prime"][aria-pressed="true"]').waitFor();
  await capture(page, dir, 'original-camera');
  await activate(page.getByRole('link', { name: /Back to img2threejs/ }));
  await page.locator('#archive-grid').waitFor();
  await page.goto(`${origin}/demo/monster-tree/`);
  await reviewMonsterPoses(page, activate);
  await ready(page, 'monster-tree');
  await capture(page, dir, 'monster-tree');
  await activate(page.getByRole('link', { name: 'Back to Showcase' }));
  await page.locator('#archive-grid').waitFor();
}

for (const [profile, options] of profiles) {
  test(`Browser: preserved exhibits (${profile})`, { timeout: 90_000 }, async (t) => {
    const { page, activate, server, dir, errors } = await setup(t, `regression-${profile}`, options);
    await regressions(page, activate, server.origin, dir);
    assert.deepEqual(errors, []);
  });
}
