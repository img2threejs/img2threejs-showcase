import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer as httpServer } from 'node:http';
import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { createServer as viteServer } from 'vite';
import { Group } from 'three';
import { unzipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { startPagesServer } from '../share/pages-server.mjs';
import { launchChrome } from '../../scripts/make-og-demo.mjs';
import { parseHead } from '../../scripts/share-html.mjs';
import { radioReviewCamera } from '../../src/demos/pocket-radio/interaction.ts';

const evidence = process.env.EVIDENCE;
assert.ok(evidence && isAbsolute(evidence), 'absolute EVIDENCE directory required');
const id = 'pocket-radio';
const canonical = `/demo/${id}/`;
const model = 'Seaward P-56 pocket radio';
const ready = async (page) => {
  try {
    await page.waitForFunction(() => window.__IMG2THREEJS_READY__ && window.__IMG2THREEJS_VIEWER__, null, { polling: 100, timeout: 90000 });
  } catch (error) {
    console.log('viewer not ready', await page.evaluate(() => ({
      path: location.pathname, title: document.title, canvas: !!document.querySelector('#demo-canvas-mount canvas'),
      viewer: !!window.__IMG2THREEJS_VIEWER__, ready: window.__IMG2THREEJS_READY__,
    })));
    throw error;
  }
};
const screenshot = (page, name) => page.screenshot({ path: join(evidence, `${name}.png`), animations: 'disabled' });
const mutation = (await readFile(join(evidence, 'browser-mutation'), 'utf8').catch(e => {
  if (e.code !== 'ENOENT') throw e;
  return '';
})).trim();
const dist = resolve(process.env.RADIO_DIST ?? 'dist');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function phonePerformance(browser) {
  const upstream = process.env.RADIO_UPSTREAM;
  assert.ok(upstream && isAbsolute(upstream), 'absolute RADIO_UPSTREAM directory required for the pinned comparison');
  const files = new Map(await Promise.all(
    ['radio.mjs', 'geometry.mjs', 'radio-parts-40.mjs'].map(async name => [name, await readFile(join(upstream, name), 'utf8')]),
  ));
  assert.equal(hash(files.get('radio.mjs')), '797880f7121d40869b13bc7bbb54869162c51454440f0e881d6a61b9bda596bf');
  assert.equal(hash(files.get('geometry.mjs')), '303008068f8fa48ccdf590eb34dc499019c956e4f63b23882aa68a77585f6c2a');
  assert.equal(hash(files.get('radio-parts-40.mjs')), '0905bf032d6eafcfe547f8c416784386f12d2ef1bc4797ea49f8123fc6c96451');
  const probePlugin = {
    name: 'pocket-radio-perf-probe',
    enforce: 'pre',
    resolveId(id, parent) {
      if (id === 'radio-perf-upstream') return '\0radio-original/radio.mjs';
      if (parent === '\0radio-original/radio.mjs' && id === './geometry.mjs') return '\0radio-original/geometry.mjs';
      if (parent === '\0radio-original/radio.mjs' && id === './radio-parts.mjs') return '\0radio-original/radio-parts-40.mjs';
    },
    load(id) {
      if (id.startsWith('\0radio-original/')) return files.get(id.slice('\0radio-original/'.length));
    },
    transform(code, path) {
      if (!path.endsWith('/src/pages/demo.ts')) return;
      const anchor = 'const model = demo.build(viewer.scene);';
      assert.ok(code.includes(anchor), 'viewer build anchor for paired measurements');
      return code.replace(anchor, `
        const radioProbe = new URL(location.href).searchParams.get('radio-probe');
        let measuredBuild = demo.build;
        if (demo.id === 'pocket-radio' && radioProbe === 'original') {
          const { createRadioModel } = await import('radio-perf-upstream');
          const { placePocketRadio } = await import('../demos/pocket-radio/createPocketRadioModel');
          const { mountRadioInteraction } = await import('../demos/pocket-radio/interaction');
          measuredBuild = (scene) => {
            const root = createRadioModel();
            placePocketRadio(root);
            const knob = root.getObjectByName('Tuning-knob-pivot');
            const pointer = root.getObjectByName('Dial-pointer-pivot');
            root.userData.mountViewerInteraction = (viewer) => mountRadioInteraction(viewer, {
              root, knob, pointer, get detail() { return (51 - THREE.MathUtils.radToDeg(knob.rotation.z)) / 104; },
              setDetail: root.userData.setDetail,
            });
            scene.add(root);
            return root;
          };
        }
        const buildStart = performance.now();
        const model = measuredBuild(viewer.scene);
        const buildMs = performance.now() - buildStart;
        if (demo.id === 'pocket-radio' && radioProbe) {
          if (radioProbe === 'unbatched') {
            const grille = model.getObjectByName('Champagne sheet with round through-bores');
            const indexCount = grille.geometry.index.count;
            const material = grille.material;
            grille.material = [];
            for (let start = 0; start < indexCount; start += 3000) {
              grille.geometry.addGroup(start, Math.min(3000, indexCount - start), grille.material.length);
              grille.material.push(material);
            }
          }
          const renderer = viewer.renderer;
          const render = renderer.render;
          renderer.render = function (scene, camera) {
            renderer.render = render;
            render.call(renderer, scene, camera);
            const gl = renderer.getContext();
            gl.finish();
            const firstFrameMs = performance.now() - buildStart;
            const withRadio = { ...renderer.info.render };
            const textures = new Set();
            model.traverse(o => {
              if (o.isMesh) for (const material of (Array.isArray(o.material) ? o.material : [o.material])) {
                for (const key of ['map', 'bumpMap', 'roughnessMap', 'normalMap']) {
                  const texture = material[key];
                  if (texture?.isCanvasTexture) textures.add(texture);
                }
              }
            });
            let textureBytes = 0;
            for (const texture of textures) {
              let { width, height } = texture.image;
              if (texture.format !== THREE.RGBAFormat || texture.type !== THREE.UnsignedByteType) {
                throw new Error('Unexpected canvas texture storage format');
              }
              for (;;) {
                textureBytes += width * height * 4;
                if (!texture.generateMipmaps || (width === 1 && height === 1)) break;
                width = Math.max(1, width >> 1);
                height = Math.max(1, height >> 1);
              }
            }
            const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
            const pixels = () => {
              const bytes = new Uint8Array(12 * 12 * 4);
              gl.readPixels(Math.floor(w / 2) - 6, Math.floor(h / 2) - 6, 12, 12, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
              return bytes;
            };
            const subjectPixels = pixels();
            model.visible = false;
            try {
              render.call(renderer, scene, camera);
              const empty = { ...renderer.info.render };
              const different = pixels().some((byte, i) => byte !== subjectPixels[i]);
              window.__RADIO_PERF__ = {
                triangles: withRadio.triangles - empty.triangles, drawCalls: withRadio.calls - empty.calls,
                textureBytes, buildMs, firstFrameMs, different, viewport: [innerWidth, innerHeight],
                dpr: renderer.getPixelRatio(), camera: [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.fov],
                gpu: gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
              };
            } finally { model.visible = true; }
          };
        }`);
    },
  };
  const site = await sourceServer([probePlugin]);
  try {
    const samples = { original: [], candidate: [] };
    for (let i = 0; i < 5; i++) for (const role of i % 2 ? ['candidate', 'original'] : ['original', 'candidate']) {
      const probe = role === 'candidate' && mutation === 'unbatched' ? 'unbatched' : role;
      const { context, page } = await makePage(browser, site.origin, {
        viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
      });
      try {
        await page.goto(site.origin + canonical + '?radio-probe=' + probe);
        const handle = await page.waitForFunction(() => window.__RADIO_PERF__);
        samples[role].push(await handle.jsonValue());
      } finally { await context.close(); }
    }
    const { original, candidate } = samples;
    const median = (rows, key) => rows.map(row => row[key]).sort((a, b) => a - b)[2];
    const limits = {};
    for (const row of [...original, ...candidate]) {
      assert.ok(row.different, 'first rendered radio frame must differ from empty host');
      assert.deepEqual(row.viewport, [390, 844]);
      assert.equal(row.dpr, 1);
      assert.deepEqual(row.camera, original[0].camera, 'paired fixed frame camera');
      assert.equal(row.gpu, original[0].gpu);
    }
    for (const metric of ['triangles', 'drawCalls', 'textureBytes', 'buildMs', 'firstFrameMs']) {
      const base = median(original, metric), result = median(candidate, metric);
      assert.ok(base > 0 && result > 0, `positive paired measurement for ${metric}`);
      limits[metric] = { base, result, ceiling: base * 1.1 };
    }
    await writeFile(join(evidence, `phone-performance${mutation === 'unbatched' ? '-unbatched' : ''}.json`),
      JSON.stringify({ browser: browser.version(), samples, limits }, null, 2));
    for (const [metric, { result, ceiling }] of Object.entries(limits)) {
      assert.ok(result <= ceiling, `phone workload ${metric}: ${result} > ${ceiling} (110% of pinned baseline)`);
    }
  } finally { await site.close(); }
}

async function runBrowser(run, { shell, useDev = false } = {}) {
  const site = useDev ? await sourceServer() : await startPagesServer(dist, { shell });
  let browser;
  try {
    const launcher = process.env.RADIO_CLOAK_MODULE;
    if (launcher) {
      assert.ok(isAbsolute(launcher));
      const { launch } = await import(pathToFileURL(launcher).href);
      assert.equal(typeof launch, 'function');
      browser = await launch({ headless: true, args: ['--enable-gpu', '--enable-webgl', '--ignore-gpu-blocklist',
        ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
      ] });
    } else browser = await launchChrome();
    console.log({ browser: browser.version(), launcher: launcher ? basename(launcher) : 'launchChrome' });
    await run(browser, site.origin);
  } finally {
    try { await browser?.close(); } finally { await site.close(); }
  }
}

async function makePage(browser, origin, opts = {}) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    acceptDownloads: true, serviceWorkers: 'block', reducedMotion: 'reduce', deviceScaleFactor: 1, ...opts,
  });
  // Allow only servers created by this test, including on loopback. Dev catalog
  // entries may otherwise try to open an unrelated Vite or artwork server.
  const localOrigins = new Set([origin]);
  await context.route(/^https?:\/\//, route => {
    const url = new URL(route.request().url());
    if (localOrigins.has(url.origin)) return route.continue();
    if (url.hostname === 'www.googletagmanager.com') return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(90000);
  return { context, page, allow: origin => localOrigins.add(origin) };
}

async function sourceServer(plugins = []) {
  const server = httpServer();
  const vite = await viteServer({
    plugins,
    // Keep both protocols on the test's own ephemeral server. Disabling the
    // WebSocket leaves Vite's client in a reconnect/reload loop.
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: { server }, host: '127.0.0.1' },
    logLevel: 'error',
  });
  server.on('request', vite.middlewares);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { origin: `http://127.0.0.1:${server.address().port}`, close: async () => {
    server.closeAllConnections();
    await Promise.all([vite.close(), new Promise((done, fail) => server.close(e => e ? fail(e) : done()))]);
  } };
}

function watchErrors(page, origin) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => {
    if (msg.type() !== 'error') return;
    const url = msg.location().url;
    if (url && !url.startsWith(origin + '/') && msg.text() === 'Failed to load resource: net::ERR_FAILED') return;
    errors.push(`${msg.text()} ${url}`.trim());
  });
  page.on('response', res => { if (res.status() >= 400 && res.url().startsWith(origin)) errors.push(`${res.status()} ${res.url()}`); });
  page.on('requestfailed', req => {
    if (req.url().startsWith(origin + '/') && req.failure()?.errorText !== 'net::ERR_ABORTED') {
      errors.push(`${req.failure()?.errorText} ${req.url()}`);
    }
  });
  return () => assert.deepEqual(errors, [], 'no resource, console or page errors');
}

function coordinate(page, part, x, y, z) {
  return page.evaluate(({ model, part, x, y, z }) => {
    const v = window.__IMG2THREEJS_VIEWER__;
    const obj = v.scene.getObjectByName(model).getObjectByName(part);
    const p = obj.localToWorld(obj.position.clone().set(x, y, z)).project(v.camera);
    const r = v.renderer.domElement.getBoundingClientRect();
    return { x: r.left + (p.x + 1) * r.width / 2, y: r.top + (1 - p.y) * r.height / 2 };
  }, { model, part, x, y, z });
}

async function tuneState(page) {
  return page.evaluate(model => {
    const v = window.__IMG2THREEJS_VIEWER__;
    const radio = v.scene.getObjectByName(model);
    return {
      knob: radio.getObjectByName('Tuning-knob-pivot').rotation.z,
      needle: radio.getObjectByName('Dial-pointer-pivot').rotation.z,
      plate: radio.getObjectByName('Enamel scale plate').matrixWorld.elements.slice(),
      camera: v.camera.position.toArray(), target: v.controls.target.toArray(),
      picks: window.radioTestPicks, capture: window.radioCapture, orbit: v.controls.enabled,
    };
  }, model);
}

async function capturedPixels(page) {
  return page.evaluate(() => {
    const { renderer, scene, camera } = window.__IMG2THREEJS_VIEWER__;
    const gl = renderer.getContext();
    if (gl.isContextLost()) throw new Error('cannot compare pixels on a lost WebGL context');
    renderer.render(scene, camera);
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const pixels = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer), w, h), 0, 0);
    return canvas.toDataURL();
  });
}

async function pixelDelta(page, left, right) {
  return page.evaluate(async ([a, b]) => {
    const load = async src => {
      const image = new Image(); image.src = src; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    };
    const [x, y] = await Promise.all([load(a), load(b)]);
    if (x.length !== y.length) return 1;
    let changed = 0;
    for (let i = 0; i < x.length; i += 4) if (Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])) > 1) changed++;
    return changed / (x.length / 4);
  }, [left, right]);
}

async function drag(page, points, touch, end = 'up') {
  if (touch || end === 'cancel') {
    // CDP sends real browser touch input including pointercancel and pointer capture release.
    const session = await page.context().newCDPSession(page);
    try {
      const send = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
      await send('touchStart', [{ ...points[0], id: 0 }]);
      for (const point of points.slice(1)) await send('touchMove', [{ ...point, id: 0 }]);
      await send(end === 'cancel' ? 'touchCancel' : 'touchEnd', []);
    } finally { await session.detach(); }
  } else {
    await page.mouse.move(points[0].x, points[0].y);
    await page.mouse.down();
    for (const point of points.slice(1)) await page.mouse.move(point.x, point.y);
    await page.mouse.up();
  }
}

async function crownGestures(browser, origin, touch) {
  const { context, page } = await makePage(browser, origin, {
    viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    hasTouch: touch, isMobile: touch,
  });
  try {
    await page.goto(origin + canonical);
    await ready(page);
    await page.locator('#demo-canvas-mount .ldr').waitFor({ state: 'hidden', timeout: 45000 });
    const title = page.locator('#part-card strong');
    const click = ({ x, y }) => touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
    const crown = await coordinate(page, 'Tuning-knob-pivot', 0, 0, 4.45);
    const off = await coordinate(page, model, -45, -4, 19.4);
    const arc = [];
    for (const angle of [70, 50, 30, 10, -10, -30]) {
      const a = angle * Math.PI / 180;
      arc.push(await coordinate(page, 'Tuning-knob-pivot', 11.5 * Math.cos(a), 11.5 * Math.sin(a), 4.45));
    }

    await click(off);
    assert.doesNotMatch(await title.textContent({ timeout: 5000 }), /tuner/i,
      'the generic canvas pick selects a non-tuner part');
    const rest = await tuneState(page);
    await click(crown);
    assert.equal(await title.textContent(), 'Tuner crown face', 'stationary crown input replaces the inspector selection');
    assert.deepEqual(await tuneState(page), rest, 'stationary selection neither tunes nor orbits');

    await click(off);
    await drag(page, [crown, { x: crown.x + 1, y: crown.y + 1 }], touch);
    assert.equal(await title.textContent(), 'Tuner crown face', 'sub-threshold movement still selects');
    assert.deepEqual(await tuneState(page), rest, 'sub-threshold movement does not tune');

    await click(off);
    const offPart = await title.textContent();
    await drag(page, [...arc, ...arc.slice(0, -1).reverse()], touch);
    assert.equal(await title.textContent(), offPart, 'a drag that returns to its start never becomes a selection');
    assert.deepEqual((await tuneState(page)).camera, rest.camera, 'the return drag does not orbit');

    await drag(page, arc, touch);
    const tuned = await tuneState(page);
    assert.ok(rest.needle - tuned.needle > 0.5, 'the drag moves the actual needle');
    assert.equal(tuned.knob, tuned.needle);
    assert.equal(await title.textContent(), offPart, 'tuning preserves the selected part');
    assert.deepEqual(tuned.camera, rest.camera, 'tuning does not orbit');
    assert.equal(tuned.orbit, true, 'finish restores orbit controls');

    await drag(page, [crown], true, 'cancel');
    assert.equal(await title.textContent(), offPart, 'cancelled tap does not select');
    assert.deepEqual(await tuneState(page), tuned, 'cancel restores orbit without changing tuning');

    if (touch) {
      const session = await context.newCDPSession(page);
      try {
        const send = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
        const primary = { ...crown, id: 0 };
        const secondary = { ...off, id: 1 };
        await send('touchStart', [primary]);
        assert.equal((await tuneState(page)).orbit, false, 'primary press owns the tuner');
        await send('touchStart', [primary, secondary]);
        await send('touchMove', [primary, { ...secondary, x: secondary.x + 40 }]);
        const held = await tuneState(page);
        assert.equal(held.needle, tuned.needle, 'secondary contact does not tune');
        assert.deepEqual(held.camera, tuned.camera, 'secondary contact does not orbit');
        assert.equal(held.orbit, false, 'secondary contact does not release the primary');
        await send('touchCancel', []);
      } finally { await session.detach(); }
      assert.equal(await title.textContent(), offPart, 'multi-touch cancel does not select');
      assert.deepEqual(await tuneState(page), tuned, 'multi-touch cancel restores orbit');
    }

    const range = page.getByRole('slider', { name: 'Tune' });
    await range.focus();
    await range.press('Home');
    await range.press('ArrowRight');
    assert.equal(await range.getAttribute('aria-valuetext'), '1% of travel');
    await page.getByRole('button', { name: 'Reset tuning', exact: true }).click();
    assert.equal((await tuneState(page)).needle, rest.needle, 'native reset still moves the needle');
    await drag(page, [off, { x: off.x + 45, y: off.y + 10 }], touch);
    assert.notDeepEqual((await tuneState(page)).camera, rest.camera, 'non-crown orbit still works');
  } finally { await context.close(); }
}

async function walk(browser, origin, touch) {
  const mode = touch ? 'mobile' : 'desktop';
  const { context, page } = await makePage(browser, origin, {
    viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: touch, isMobile: touch,
  });
  try {
    const clean = watchErrors(page, origin);
    await page.goto(origin + '/');
    await page.locator('[data-archive-filter="object"]').click();
    const card = page.locator('[data-archive-id="pocket-radio"]');
    await card.first().waitFor({ state: 'visible' });
    assert.equal(await card.count(), 1, 'radio catalog card is discoverable');
    await card.scrollIntoViewIfNeeded();
    await screenshot(page, `${mode}-gallery`);
    await card.click();
    await ready(page);
    const range = page.getByRole('slider', { name: 'Tune' });
    assert.equal(await range.count(), 1, 'one mounted radio tuner');
    assert.equal(await range.getAttribute('aria-valuetext'), '0% of travel');
    const credit = page.getByRole('link', { name: /ブルーノ・プラス.*CC0/, includeHidden: true });
    assert.match(await credit.getAttribute('href'), /^https:\/\/commons\.wikimedia\.org\/w\/index\.php/);
    await screenshot(page, `${mode}-opened`);
    await page.evaluate(() => {
      const v = window.__IMG2THREEJS_VIEWER__;
      const canvas = v.renderer.domElement;
      window.radioTestPicks = 0;
      window.radioCapture = null;
      const select = v.onSelectCb;
      v.onSelectCb = part => { window.radioTestPicks++; select?.(part); };
      canvas.addEventListener('gotpointercapture', e => { window.radioCapture = e.pointerId; });
      canvas.addEventListener('lostpointercapture', () => { window.radioCapture = null; });
    });
    const rest = await tuneState(page);
    const initial = await capturedPixels(page);
    const arc = [];
    for (const angle of [70, 50, 30, 10, -10, -30]) {
      const a = angle * Math.PI / 180;
      arc.push(await coordinate(page, 'Tuning-knob-pivot', 11.5 * Math.cos(a), 11.5 * Math.sin(a), 4.45));
    }
    await drag(page, arc, touch);
    const tuned = await tuneState(page);
    assert.ok(rest.knob - tuned.knob > 0.5, `crown drag tuned ${rest.knob - tuned.knob} radians`);
    assert.equal(tuned.knob, tuned.needle);
    assert.deepEqual(tuned.plate, rest.plate);
    assert.deepEqual(tuned.camera, rest.camera, 'crown does not orbit');
    assert.ok(await pixelDelta(page, initial, await capturedPixels(page)) > 0.00001, 'render changes at tuned pose');
    await screenshot(page, `${mode}-tuned`);
    if (mutation === 'duplicate pick') await page.evaluate(() => {
      // Negative control: retain the real drag but let its trusted down/up reach
      // the viewer's canvas listeners as they would without capture suppression.
      const canvas = window.__IMG2THREEJS_VIEWER__.renderer.domElement;
      const stop = PointerEvent.prototype.stopPropagation;
      PointerEvent.prototype.stopPropagation = function () {
        if (this.target !== canvas || (this.type !== 'pointerdown' && this.type !== 'pointerup')) stop.call(this);
      };
    });
    await drag(page, [...arc, ...arc.slice(0, -1).reverse()], touch);
    assert.equal((await tuneState(page)).picks, 0, 'near-return drag must emit no part pick');
    await drag(page, arc.slice(0, 3), touch, 'cancel');
    // CDP completion can precede dispatch of lostpointercapture on touch.
    await page.waitForFunction(() => window.radioCapture === null && window.__IMG2THREEJS_VIEWER__.controls.enabled,
      null, { polling: 'raf', timeout: 5000 });
    const cancelled = await tuneState(page);
    assert.equal(cancelled.picks, 0, 'cancel must emit no part pick');
    assert.equal(cancelled.capture, null);
    assert.equal(cancelled.orbit, true);

    await range.focus();
    await range.press('Home');
    assert.equal(await range.getAttribute('aria-valuetext'), '0% of travel');
    await range.press('ArrowRight');
    assert.equal(await range.getAttribute('aria-valuetext'), '1% of travel');
    assert.equal(await range.evaluate(el => getComputedStyle(el).outlineStyle), 'solid');
    await range.press('End');
    assert.equal(await range.getAttribute('aria-valuetext'), '100% of travel');
    const last = await tuneState(page);
    const inspect = page.getByRole('button', { name: 'Inspect grille', exact: true });
    await inspect.click();
    const close = await tuneState(page);
    assert.equal(close.knob, last.knob);
    assert.notDeepEqual(close.target, last.target, 'reduced-motion inspect is immediate');
    await screenshot(page, `${mode}-inspected`);
    await page.getByRole('button', { name: 'Whole radio', exact: true }).click();
    await page.getByRole('button', { name: 'Reset tuning', exact: true }).click();
    assert.equal((await tuneState(page)).knob, rest.knob);
    const resetDelta = await pixelDelta(page, initial, await capturedPixels(page));
    assert.ok(resetDelta <= 0.001, `reset changed ${resetDelta * 100}% of pixels`);
    await screenshot(page, `${mode}-reset`);
    const stage = await page.locator('.pocket-radio-panel').boundingBox();
    const viewport = page.viewportSize();
    assert.ok(stage.x >= 0 && stage.x + stage.width <= viewport.width && stage.y + stage.height <= viewport.height, 'controls fit viewport');
    const off = await coordinate(page, model, -45, -4, 19.4);
    if (touch) await page.touchscreen.tap(off.x, off.y); else await page.mouse.click(off.x, off.y);
    assert.equal((await tuneState(page)).picks, 1, 'normal off-crown pick');
    await drag(page, [off, { x: off.x + 45, y: off.y + 10 }], touch);
    assert.notDeepEqual((await tuneState(page)).camera, rest.camera, 'normal orbit works');
    await page.getByRole('link', { name: 'Back to Showcase' }).click();
    await page.locator('[data-archive-id="pocket-radio"]').waitFor({ state: 'attached' });
    await screenshot(page, `${mode}-returned`);
    // Exercise the cold deep link, without inheriting the archive scroll position.
    await page.goto('about:blank');
    await page.goto(origin + `/#/x/${id}`);
    const stageCanvas = page.locator('#wb-canvas canvas');
    await stageCanvas.scrollIntoViewIfNeeded();
    await page.waitForFunction(id => window.__IMG2THREEJS_WORKBENCH__?.model === id && window.__IMG2THREEJS_WORKBENCH__.frame > 1, id);
    // The loader covers the interactive canvas until the seventh rendered
    // frame and its fade-out; the workbench frame counter starts earlier.
    await page.locator('#wb-canvas .ldr').waitFor({ state: 'hidden', timeout: 45000 });
    assert.ok(await page.evaluate(() => window.__IMG2THREEJS_WORKBENCH__.subject.triangles > 200000));
    assert.equal(await range.count(), 0, 'workbench does not mount radio controls');
    const visibleStage = () => stageCanvas.evaluate(canvas => {
      const rect = canvas.getBoundingClientRect();
      const clip = { x: Math.ceil(Math.max(0, rect.left)), y: Math.ceil(Math.max(0, rect.top)), width: 0, height: 0 };
      clip.width = Math.floor(Math.min(innerWidth, rect.right)) - clip.x;
      clip.height = Math.floor(Math.min(innerHeight, rect.bottom)) - clip.y;
      for (const fy of [.5, .4, .6]) for (const fx of [.4, .3, .5]) {
        const x = rect.left + rect.width * fx, y = rect.top + rect.height * fy;
        const clear = (px, py) => px >= clip.x && py >= clip.y
          && px < clip.x + clip.width && py < clip.y + clip.height
          && document.elementFromPoint(px, py) === canvas;
        if (clear(x, y) && clear(x + 60, y + 6)) {
          return { point: { x, y }, clip, scroll: [scrollX, scrollY] };
        }
      }
      const hit = document.elementFromPoint(rect.left + rect.width * .4, rect.top + rect.height * .5);
      throw new Error(`Workbench clip has no visible, unobscured orbit path (${hit?.tagName ?? 'offscreen'} ${hit?.className ?? ''})`);
    });
    const stageBefore = await visibleStage();
    const captureOrbit = async phase => {
      assert.deepEqual(await visibleStage(), stageBefore, 'orbit screenshots use the same unobscured viewport clip');
      // Element screenshots can scroll or resize the capture viewport and pause workbench drawing.
      const bytes = await page.screenshot({ clip: stageBefore.clip, path: join(evidence, `${mode}-workbench-${phase}.png`) });
      assert.deepEqual(await visibleStage(), stageBefore, 'capturing orbit must not scroll the workbench');
      return bytes;
    };
    const before = await captureOrbit('before');
    const wbPoint = stageBefore.point;
    await drag(page, Array.from({ length: 7 }, (_, i) => ({ x: wbPoint.x + i * 10, y: wbPoint.y + i })), touch);
    const releaseFrame = await page.evaluate(() => window.__IMG2THREEJS_WORKBENCH__.frame);
    try {
      await page.waitForFunction(frame => window.__IMG2THREEJS_WORKBENCH__?.frame >= frame + 2,
        releaseFrame, { polling: 100, timeout: 20000 });
    } catch (error) {
      console.log('workbench presentation', mode, releaseFrame, await stageCanvas.evaluate(canvas => ({
        frame: window.__IMG2THREEJS_WORKBENCH__?.frame, visibility: document.visibilityState,
        scrollY, top: canvas.getBoundingClientRect().top, bottom: canvas.getBoundingClientRect().bottom,
      })));
      throw error;
    }
    const after = await captureOrbit('after');
    assert.ok(!before.equals(after), 'workbench orbit produces a different frame');
    await page.goto(origin + canonical);
    await ready(page);
    assert.equal(await range.count(), 1, 'one control set after remount');
    clean();
    console.log({ mode, resetDelta, angleChange: rest.knob - tuned.knob, controls: stage });
  } finally { await context.close(); }
}

async function views(browser, origin) {
  const { context, page } = await makePage(browser, origin, { viewport: { width: 830, height: 565 } });
  try {
    page.on('pageerror', error => console.log('capture page error', error.message));
    await page.goto(origin + canonical + '?capture=1&mask=1', { waitUntil: 'domcontentloaded' });
    // The diagnostic camera renders its own real frames. The radio has synchronous canvas
    // textures, so this surface can stop the viewer's default loop after its first draw.
    await page.waitForFunction(model => {
      const viewer = window.__IMG2THREEJS_VIEWER__;
      return viewer?.scene.getObjectByName(model) && viewer.renderer.info.render.triangles > 0;
    }, model, { polling: 100, timeout: 90000 });
    const reference = JSON.parse(await readFile(new URL('./landmarks.json', import.meta.url)));
    const placement = await page.evaluate(model => {
      const viewer = window.__IMG2THREEJS_VIEWER__;
      viewer.pause();
      const root = viewer.scene.getObjectByName(model);
      return { position: root.position.toArray(), scale: root.scale.toArray() };
    }, model);
    const root = new Group();
    root.position.fromArray(placement.position);
    root.scale.fromArray(placement.scale);
    root.updateMatrixWorld(true);
    const shot = Object.fromEntries(['fixed', 'grille', 'tuner'].map(name => {
      const { camera } = radioReviewCamera(root, name);
      return [name, { pos: camera.position.toArray(), q: camera.quaternion.toArray(), fov: camera.fov, offset: camera.view }];
    }));
    for (const name of ['fixed', 'front', 'quarter', 'side', 'rear', 'grille', 'tuner']) {
      const result = await page.evaluate(({ name, cameraPose, reference, mutation, model }) => {
        const viewer = window.__IMG2THREEJS_VIEWER__;
        const { renderer, scene } = viewer;
        const radio = scene.getObjectByName(model);
        const camera = viewer.camera.clone();
        const [w, h] = reference.size;
        renderer.setSize(w, h, false); renderer.setPixelRatio(1);
        camera.aspect = w / h;
        camera.near = 0.1;
        camera.far = 64;
        camera.clearViewOffset();
        if (cameraPose) {
          camera.position.fromArray(cameraPose.pos); camera.quaternion.fromArray(cameraPose.q);
          camera.fov = cameraPose.fov;
          if (cameraPose.offset) camera.setViewOffset(w, h, cameraPose.offset.offsetX, cameraPose.offset.offsetY, w, h);
        } else {
          const yaw = { front: 0, quarter: -45, side: 90, rear: 180 }[name] * Math.PI / 180;
          const radius = 8.4;
          camera.position.set(radius * Math.sin(yaw), 2.74, radius * Math.cos(yaw)); camera.lookAt(0, 0.96, 0);
          camera.fov = 21;
        }
        camera.updateProjectionMatrix(); camera.updateMatrixWorld();
        const visible = scene.children.map(o => [o, o.visible]);
        const lighting = scene.environmentIntensity;
        const background = scene.background;
        try {
          for (const o of scene.children) if (!o.isLight && o !== radio) o.visible = false;
          const gl = renderer.getContext();
          if (gl.isContextLost()) throw new Error('WebGL context lost before calibrated view');
          const bytes = new Uint8Array(w * h * 4), stride = w * 4;
          const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext('2d');
          const image = ctx.createImageData(w, h);
          const render = () => {
            renderer.render(scene, camera);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
            for (let y = 0; y < h; y++) image.data.set(bytes.subarray(y * stride, (y + 1) * stride), (h - 1 - y) * stride);
            ctx.putImageData(image, 0, 0);
            return canvas.toDataURL().split(',')[1];
          };
          if (mutation === 'mirror' && name === 'fixed') radio.scale.x *= -1;
          const lit = render();
          scene.background = null;
          renderer.setClearAlpha(0);
          const silhouette = render();
          const a = image.data;
          if (['front', 'quarter', 'side', 'rear'].includes(name)) {
            const opaque = (x, y) => a[4 * (y * w + x) + 3] > 127;
            for (let x = 0; x < w; x++) if (opaque(x, 0) || opaque(x, h - 1)) throw new Error(`${name} view clips vertically`);
            for (let y = 0; y < h; y++) if (opaque(0, y) || opaque(w - 1, y)) throw new Error(`${name} view clips horizontally`);
          }
          ctx.clearRect(0, 0, w, h); ctx.beginPath();
          for (const [x, y] of reference.silhouette) ctx.lineTo(x, y);
          ctx.closePath(); ctx.fill();
          const b = ctx.getImageData(0, 0, w, h).data;
          let overlap = 0, union = 0;
          for (let i = 3; i < a.length; i += 4) {
            const x = a[i] > 127, y = b[i] > 127;
            overlap += Number(x && y); union += Number(x || y);
          }
          const points = {
            'scale top left': [26, 31, 20.96], 'scale top right': [65, 30.8, 20.96],
            'scale bottom right': [65, 2.6, 20.96], 'scale bottom left': [26, 2.5, 20.96],
            'crown center': [43, -13.7, 24.9], 'crown right': [57.2, -13.7, 24.9],
          };
          const residuals = Object.fromEntries(Object.entries(points).map(([key, p]) => {
            const n = radio.localToWorld(radio.position.clone().fromArray(p)).project(camera);
            const x = (1 + n.x) * w / 2, y = (1 - n.y) * h / 2;
            const [u, v] = reference.landmarks[key];
            return [key, { projected: [x, y], error: Math.hypot(x - u, y - v) }];
          }));
          if (name === 'fixed') {
            // The photo mark is on a horizontal edge, not a physical centre dot.
            // Sample the corresponding real upper boundary at its fixed image column.
            const fascia = radio.getObjectByName('Crowned upper fascia').getObjectByName('Face');
            const { position } = fascia.geometry.attributes;
            const index = fascia.geometry.index;
            const edges = new Map();
            for (let i = 0; i < index.count; i += 3) for (let j = 0; j < 3; j++) {
              const a = index.getX(i + j), b = index.getX(i + (j + 1) % 3);
              const key = Math.min(a, b) * position.count + Math.max(a, b);
              if (edges.has(key)) edges.delete(key);
              else edges.set(key, [a, b]);
            }
            const [left, right] = [...edges.values()].filter(([a, b]) => position.getX(a) * position.getX(b) < 0)
              .sort(([a, b], [c, d]) => position.getY(c) + position.getY(d) - position.getY(a) - position.getY(b))[0]
              .map(i => {
                const p = fascia.localToWorld(radio.position.clone().fromBufferAttribute(position, i)).project(camera);
                return [(1 + p.x) * w / 2, (1 - p.y) * h / 2];
              });
            const [x, y] = reference.landmarks['brow top center'];
            const t = (x - left[0]) / (right[0] - left[0]);
            if (!(t >= 0 && t <= 1)) throw new Error('photo brow column does not intersect the model edge');
            const sample = left[1] + t * (right[1] - left[1]);
            residuals['brow top center'] = { projected: [x, sample], error: Math.abs(sample - y) };
          }
          scene.background = background;
          const materials = [];
          scene.environmentIntensity = .3;
          radio.traverse(o => {
            if (!o.isMesh) return;
            if (o.material.map) { materials.push([o, o.visible]); o.visible = false; return; }
            const mat = o.material.clone(); mat.color.set(0xa7a29a); mat.metalness = 0; mat.roughness = .66;
            mat.bumpMap = null; mat.vertexColors = false;
            materials.push([o, o.material]); o.material = mat;
          });
          const clay = render();
          for (const [o, value] of materials) {
            if (typeof value === 'boolean') o.visible = value;
            else { o.material.dispose(); o.material = value; }
          }
          return { lit, clay, silhouette, iou: overlap / union, residuals };
        } finally {
          for (const [o, was] of visible) o.visible = was;
          if (mutation === 'mirror' && name === 'fixed') radio.scale.x *= -1;
          scene.background = background;
          scene.environmentIntensity = lighting;
          renderer.setClearAlpha(1);
          renderer.setSize(w, h, false);
        }
      }, { name, cameraPose: shot[name], reference, mutation, model });
      for (const kind of ['lit', 'clay', 'silhouette']) await writeFile(join(evidence, `view-${name}-${kind}.png`), Buffer.from(result[kind], 'base64'));
      if (name === 'fixed') {
        console.log(JSON.stringify({ iou: result.iou, residuals: result.residuals }));
        assert.ok(result.iou >= 0.9, `frozen photo silhouette IoU ${result.iou} < 0.90`);
        for (const [key, { error }] of Object.entries(result.residuals)) assert.ok(error <= 746 * .03, `${key}: ${error} px > 3% of 746 px`);
      }
    }
  } finally { await context.close(); }
}

async function links(browser, origin) {
  const response = await fetch(origin + canonical);
  assert.equal(response.status, 200);
  const bytes = await response.text();
  const { entries } = parseHead(bytes);
  const head = key => {
    const values = entries.get(key) ?? [];
    assert.equal(values.length, 1, `one ${key} in radio head`);
    assert.ok(Buffer.byteLength(bytes.slice(0, values[0].end)) <= 16384, `${key} in the first 16384 bytes`);
    return values[0].value;
  };
  assert.match(head('<title>'), /Pocket Radio.*Seaward P-56/, 'unique document title without JavaScript');
  assert.match(head('description'), /tuner.*bores/i);
  assert.match(head('og:image'), /^https:\/\/img2threejs\.io\/og-fallback\.899f6df25e\.jpg$/);
  assert.match(head('canonical'), /\/demo\/pocket-radio\/$/);
  for (const key of ['og:title', 'og:description', 'og:url', 'og:image:alt', 'twitter:card']) head(key);
  assert.ok(!bytes.slice(0, 16384).split('</head>')[0].includes('og-cover.png'));
  const stableHead = html => [...parseHead(html).entries].map(([key, values]) => [key, values.map(value => value.value)]);
  for (const [slug, fixture] of [['/', 'parent-home.html'], ['/demo/eos-m6-lens-studio/', 'parent-lens.html']]) {
    const actual = await (await fetch(origin + slug)).text();
    assert.deepEqual(stableHead(actual), stableHead(await readFile(join(evidence, fixture), 'utf8')), `preserved head ${slug}`);
  }
  const slashless = await fetch(origin + canonical.slice(0, -1), { redirect: 'manual' });
  assert.equal(slashless.status, 301);
  assert.equal(slashless.headers.get('location'), canonical);
  const list = await (await fetch(origin + '/demos.json')).json();
  assert.equal(list.demos.filter(entry => entry.id === id).length, 1);
  const xml = await (await fetch(origin + '/sitemap.xml')).text();
  assert.equal(xml.split(`https://img2threejs.io${canonical}</loc>`).length, 2);
  const { context, page } = await makePage(browser, origin);
  try {
    await page.goto(origin + `/#/demo/${id}`);
    await page.waitForURL(origin + canonical);
    await ready(page);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto(origin + `/#/x/${id}`);
    await page.waitForFunction(id => window.__IMG2THREEJS_WORKBENCH__?.model === id, id);
    await page.locator('#wb-copy-link').click();
    await page.getByRole('button', { name: 'Link copied', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), origin + canonical);
  } finally { await context.close(); }
}

function parseAsset(format, bytes) {
  if (format === 'glb' || format === 'gltf') {
    let json;
    if (format === 'glb') {
      assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
      assert.equal(bytes.readUInt32LE(4), 2);
      assert.equal(bytes.readUInt32LE(8), bytes.length);
      json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
    } else json = JSON.parse(bytes);
    const primitives = json.meshes.flatMap(m => m.primitives);
    assert.ok(primitives.every(p => json.accessors[p.attributes.POSITION].max.some((n, i) => n > json.accessors[p.attributes.POSITION].min[i])));
    for (const key of ['Tuning', 'Enamel', 'perforated']) assert.ok(json.nodes.some(n => n.name?.toLowerCase().includes(key.toLowerCase())), key);
    return primitives.reduce((sum, p) => sum + json.accessors[p.indices ?? p.attributes.POSITION].count / 3, 0);
  }
  if (format === 'obj') {
    const text = bytes.toString();
    const extrema = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    let vertices = 0, faces = 0;
    for (const [, x, y, z] of text.matchAll(/^v (\S+) (\S+) (\S+)$/gm)) {
      const a = +x, b = +y, c = +z;
      extrema[0] = Math.min(extrema[0], a); extrema[3] = Math.max(extrema[3], a);
      extrema[1] = Math.min(extrema[1], b); extrema[4] = Math.max(extrema[4], b);
      extrema[2] = Math.min(extrema[2], c); extrema[5] = Math.max(extrema[5], c);
      vertices++;
    }
    assert.ok(vertices > 1000 && extrema.slice(0, 3).every((value, i) => extrema[i + 3] > value), 'OBJ has non-flat bounds');
    // OBJ flattens the scene groups to named meshes.
    for (const name of ['Champagne sheet with round through-bores', 'Scalloped tuner wall and face roll',
      'Tapered gold traveling needle', 'Warm molded tuning index', 'Tuner-flutes_040']) {
      assert.ok(text.includes(`\no ${name}\n`), `OBJ includes ${name}`);
    }
    for (const _face of text.matchAll(/^f .+$/gm)) faces++;
    return faces;
  }
  if (format === 'stl') {
    const n = bytes.readUInt32LE(80);
    assert.equal(bytes.length, 84 + n * 50);
    assert.ok(new Set(Array.from({ length: 200 }, (_, i) => bytes.readFloatLE(96 + i * 50))).size > 1);
    return n;
  }
  if (format === 'ply') {
    const text = bytes.toString('ascii', 0, Math.min(bytes.length, 500));
    assert.match(text, /^ply\nformat binary_little_endian/);
    assert.ok(Number(text.match(/element vertex (\d+)/)[1]) > 1000);
    return Number(text.match(/element face (\d+)/)[1]);
  }
  const zip = unzipSync(bytes);
  assert.ok(zip['model.usda']);
  const geom = Object.entries(zip).filter(([key]) => key.startsWith('geometries/') && key.endsWith('.usda'));
  return geom.reduce((sum, [, data]) => {
    const text = Buffer.from(data).toString();
    assert.match(text, /point3f\[\] points/);
    return sum + (text.match(/faceVertexCounts = \[([^\]]+)\]/)?.[1].match(/\b3\b/g)?.length ?? 0);
  }, 0);
}

async function openExport(page, origin) {
  await page.goto(origin + canonical);
  await ready(page);
  if (!(await page.getByRole('tab', { name: /Export/ }).isVisible())) await page.getByRole('button', { name: 'Open Model Inspector' }).click();
  await page.getByRole('tab', { name: /Export/ }).click();
}

async function downloads(browser, origin) {
  const { context, page, allow } = await makePage(browser, origin);
  let dev;
  try {
    await openExport(page, origin);
    const manifest = await (await fetch(origin + '/source/index.json')).json();
    const entry = manifest.archives[id];
    assert.ok(entry);
    await page.evaluate(() => {
      window.radioReleaseClick = null;
      document.body.addEventListener('click', e => {
        if (e.target instanceof HTMLAnchorElement && e.target.download.endsWith('-source.zip')) {
          window.radioReleaseClick = [e.target.href, e.target.download];
          e.preventDefault();
        }
      }, true);
    });
    await page.locator('#demo-export-source').click();
    await page.waitForFunction(() => window.radioReleaseClick !== null);
    assert.deepEqual(await page.evaluate(() => window.radioReleaseClick), [entry.url, entry.filename]);
    dev = await sourceServer();
    allow(dev.origin);
    await openExport(page, dev.origin);
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#demo-export-source').click()]);
    assert.equal(download.suggestedFilename(), 'pocket-radio-source.zip');
    const zipBytes = await readFile(await download.path());
    const zip = unzipSync(zipBytes);
    if (mutation === 'omit license') delete zip['src/demos/pocket-radio/LICENSE.txt'];
    assert.ok(zip['src/demos/pocket-radio/LICENSE.txt'], 'portable ZIP contains Apache notice and modification credit');
    assert.match(Buffer.from(zip['src/demos/pocket-radio/LICENSE.txt']).toString(), /Apache License/);
    assert.equal(hash(zipBytes), entry.sha256);
    assert.equal(hash(await readFile(join('.release/showcase-sources', entry.filename))), entry.sha256);
    const zipManifest = JSON.parse(Buffer.from(zip['manifest.json']));
    assert.equal(zipManifest.showcase, id);
    assert.deepEqual(Object.keys(zip).sort(), zipManifest.files);
    for (const f of ['createPocketRadioModel.ts', 'radioParts.ts', 'geometry.ts', 'interaction.ts']) assert.ok(zip[`src/demos/${id}/${f}`]);
    assert.equal(zip['assets/references/pocket-radio.webp'].length, 82972);
    assert.ok(!Object.keys(zip).some(key => /\.(?:glb|gltf)$/.test(key) || (/^src\/demos\//.test(key) && !key.startsWith(`src/demos/${id}/`) && key !== 'src/demos/registry.ts')));
    await download.delete();
    await openExport(page, origin);
    const assays = {};
    for (const format of ['glb', 'gltf', 'obj', 'stl', 'ply', 'usdz']) {
      const [artifact] = await Promise.all([
        page.waitForEvent('download', { timeout: 90000 }), page.locator(`[data-export-format="${format}"]`).click(),
      ]);
      assert.equal(artifact.suggestedFilename(), `${id}.${format}`);
      const bytes = await readFile(await artifact.path());
      const report = await page.evaluate(() => window.__IMG2THREEJS_LAST_EXPORT_REPORT__);
      const triangles = parseAsset(format, bytes);
      assert.ok(triangles > 200000, `${format}: ${triangles} actual triangles`);
      assert.ok(report.triangleCount > 200000 && report.namedPartCount > 20);
      assert.equal(report.bytes, bytes.length);
      assays[format] = { bytes: bytes.length, triangles, report };
      await artifact.delete();
    }
    await writeFile(join(evidence, 'exports.json'), JSON.stringify(assays, null, 2));
  } finally {
    try { await context.close(); } finally { await dev?.close(); }
  }
}

async function regressions(browser, origin) {
  for (const [slug, selector] of [['bmx-endurance', '#demo-canvas-mount canvas'],
    ['coffee-house', '.pixi-showcase[data-state="ready"]'], ['eos-m6-lens-studio', '#eos-m6-lens-studio[data-ready="yes"]']]) {
    const { context, page } = await makePage(browser, origin);
    try {
      const radio = new Set();
      page.on('request', req => { if (/pocket[ -]?radio/i.test(req.url()) && req.resourceType() === 'script') radio.add(req.url()); });
      if (mutation === 'radio on old routes') await page.route(origin + `/demo/${slug}/`, route => route.fulfill({ status: 302, headers: { location: canonical } }), { times: 1 });
      await page.goto(origin + `/demo/${slug}/`);
      assert.equal(new URL(page.url()).pathname, `/demo/${slug}/`, 'existing route retains its own document');
      await page.locator(selector).waitFor({ state: 'visible', timeout: 60000 });
      assert.equal(await page.getByRole('slider', { name: 'Tune' }).count(), 0);
      if (slug === 'bmx-endurance') {
        await ready(page);
        assert.ok(await page.evaluate(() => {
          const v = window.__IMG2THREEJS_VIEWER__;
          return v.parts.length > 0 && v.renderer.info.render.frame > 0 && !v.scene.getObjectByName('Seaward P-56 pocket radio');
        }));
      }
      if (slug === 'eos-m6-lens-studio') {
        const button = page.locator('#eos-m6-lens-studio #mount');
        const label = (await button.textContent()).trim();
        await button.click();
        assert.notEqual((await button.textContent()).trim(), label, 'EOS lens mount toggles');
        assert.equal(await page.locator('#eos-m6-lens-studio #scene').count(), 1);
      }
      assert.deepEqual([...radio], [], `no radio runtime fetched on cold ${slug}`);
      await page.goto(origin + '/');
    } finally { await context.close(); }
  }
}

const cases = {
  gestures: t => runBrowser(async (browser, origin) => {
    await t.test('mouse', () => crownGestures(browser, origin, false));
    await t.test('touch', () => crownGestures(browser, origin, true));
  }, { useDev: true }),
  views: () => runBrowser(views, { useDev: process.env.RADIO_DEV === '1' }),
  journey: () => runBrowser(async (browser, origin) => {
    if (mutation !== 'unbatched') {
      await walk(browser, origin, false);
      await walk(browser, origin, true);
    }
    await phonePerformance(browser);
  }, { useDev: process.env.RADIO_DEV === '1' }),
  links: () => runBrowser(links, { shell: mutation === 'home fallback' ? join(dist, 'index.html') : undefined }),
  downloads: () => runBrowser(downloads),
  regressions: () => runBrowser(regressions),
};
const selected = process.env.RADIO_CASE;
assert.ok(selected && Object.hasOwn(cases, selected), `Unknown RADIO_CASE ${selected}`);
test(selected, { timeout: 600000 }, cases[selected]);
