import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer as createHttpServer } from 'node:http';
import { mkdtemp, mkdir, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { build as viteBuild, createServer as vite } from 'vite';
import { unzipSync, strFromU8 } from 'three/examples/jsm/libs/fflate.module.js';
import { startPagesServer } from '../share/pages-server.mjs';
import { reviewCases } from './review-cases.mjs';

const { values: opt } = parseArgs({ options: Object.fromEntries(['root', 'dist', 'out', 'case'].map(k => [k, { type: 'string' }])) });
assert(opt.root && opt.dist && opt.out && opt.case, 'Specify --root, --dist, --out and --case');
const root = resolve(opt.root), dist = resolve(opt.dist), out = resolve(opt.out);
assert(out !== root && !out.startsWith(`${root}/`), 'Keep browser evidence outside the repository');
assert.equal(process.version, 'v20.18.1');
assert.equal(process.arch, 'x64');
const reference = JSON.parse(await readFile(new URL('./reference.json', import.meta.url), 'utf8'));
const oracle = resolve(process.env.ZOOM_ORACLE_DIR ?? out);
assert(oracle !== root && !oracle.startsWith(`${root}/`), 'Keep the frozen oracle outside the repository');
const pin = process.env.ZOOM_PIN;
const negative = process.env.ZOOM_NEGATIVE ?? '';
const browserRequire = createRequire(join(resolve(process.env.ZOOM_BROWSER_MODULES), '..', 'package.json'));
const runner = browserRequire.resolve('cloakbrowser');
// This directory is supplied by the local operator, not a gallery/runtime dependency.
const { launch } = await import(pathToFileURL(runner).href);
const sha = buffer => createHash('sha256').update(buffer).digest('hex');
const title = 'VELUN Modular Zoom Lens';
const alt = 'Capped VELUN zoom lens, rendered from the authored model.';
const desktop = { viewport: { width: 1440, height: 900 }, label: 'desktop' };
const mobile = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, label: 'mobile' };
const showcase = '/demo/zoom-lens/';
let stage, dev, browser;

async function context(settings = desktop) {
  const { label, ...viewportOptions } = settings;
  const ctx = await browser.newContext({ ...viewportOptions, deviceScaleFactor: 1, reducedMotion: 'reduce',
    acceptDownloads: true, serviceWorkers: 'block' });
  await ctx.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort('blockedbyclient'));
  await ctx.addInitScript(() => {
    if (location.protocol === 'http:') localStorage.setItem('img2threejs:intro-seen', '1');
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(25000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  return { ctx, page, label, errors };
}

async function setupDev({ compilerRoot = root, configFile, pinRoute = false } = {}) {
  const server = await vite({ root: compilerRoot, configFile, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, ws: false },
    ...(pinRoute ? { plugins: [{ name: 'pinned-public-zoom-test-input', configureServer(v) {
      v.middlewares.use('/_lens_pin', async (req, res) => {
        try {
          const name = /^\/(lens\.mjs|lens-parts\.mjs|geometry\.mjs)$/.exec(req.url)?.[1];
          assert(name && pin, 'Only the named public source inputs are served');
          const source = await readFile(join(pin, name));
          assert.equal(sha(source), reference.sha256[name], `Pinned source ${name}`);
          res.setHeader('content-type', 'text/javascript');
          res.end(source.toString('utf8').replace("from 'three'", "from '/node_modules/three/build/three.module.js'"));
        } catch (error) { res.statusCode = 404; res.end(String(error)); }
      });
    } }] } : {}) });
  const http = createHttpServer(server.middlewares);
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const address = http.address();
  assert(address.address === '127.0.0.1' && address.port > 0, 'Loopback listener required');
  return { origin: `http://127.0.0.1:${address.port}`, async close() {
    await new Promise((resolve, reject) => http.close(error => error ? reject(error) : resolve()));
    await server.close();
  } };
}

function screenshot(page, name) {
  return page.screenshot({ path: join(out, `${negative ? `negative-${negative}-` : ''}${name}.png`), animations: 'disabled' });
}

async function ready(page) {
  await page.waitForFunction(() => window.__IMG2THREEJS_READY__ === true);
}

async function diagnostic(page) {
  await page.route(`${dev.origin}/_lens_diagnostic`, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Lens geometry diagnostic</title><body style="margin:0">' }));
  await page.goto(`${dev.origin}/_lens_diagnostic`);
}

async function measureModel(page, mode) {
  await diagnostic(page);
  return page.evaluate(async ({ mode, negative }) => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { createZoomLensModel } = await import('/src/demos/zoom-lens/createZoomLensModel.ts');
    const model = createZoomLensModel();
    model.updateMatrixWorld(true);
    const by = name => model.getObjectByName(name);
    const ray = new T.Raycaster();
    const origin = new T.Vector3();
    const down = new T.Vector3(0, 0, -1);
    const box = new T.Box3(), v = new T.Vector3(), w = new T.Vector3();
    const m = new T.Matrix4();
    const positions = mesh => mesh.geometry.attributes.position;
    const geometryPoints = (object, visit) => {
      const p = positions(object);
      for (let i = 0; i < p.count; ++i) visit(v.fromBufferAttribute(p, i).applyMatrix4(object.matrixWorld));
    };
    const axialTargets = ['Barrel', 'Optical-cell', 'Rear-bayonet-mount'];
    const matrixFor = (root, name) => root.getObjectByName(name).matrixWorld.toArray();
    if (mode === 'geometry') {
      const part = by('Continuous-hollow-housing');
      const stock = [part];
      if (negative === 'fill-bore') {
        const plug = new T.Mesh(new T.CylinderGeometry(25, 25, 60, 96), new T.MeshStandardMaterial());
        plug.rotation.x = Math.PI / 2;
        plug.updateMatrixWorld(true);
        stock.push(plug);
      }
      ray.set(origin.set(0, 0, 45), down);
      const boreOpen = ray.intersectObjects(stock, false).length === 0;
      const radii = [-36, 10, 30].map(z => {
        const localNormals = positions(part);
        const section = [];
        // Lathe vertices share fixed section stations; intersect indexed triangle edges with the plane.
        const idx = part.geometry.index;
        for (let i = 0; i < idx.count; i += 3) for (let j = 0; j < 3; j++) {
          v.fromBufferAttribute(localNormals, idx.getX(i + j)).applyMatrix4(part.matrixWorld);
          w.fromBufferAttribute(localNormals, idx.getX(i + (j + 1) % 3)).applyMatrix4(part.matrixWorld);
          if ((v.z < z) !== (w.z < z)) {
            v.lerp(w, (z - v.z) / (w.z - v.z));
            section.push(Math.hypot(v.x, v.y));
          }
        }
        return [Math.min(...section), Math.max(...section)];
      });
      let meshes = 0, triangles = 0;
      model.traverse(o => {
        if (!o.isMesh) return;
        meshes++;
        triangles += ((o.geometry.index ?? o.geometry.attributes.position).count / 3) * (o.isInstancedMesh ? o.count : 1);
      });
      box.setFromObject(model, true);
      const bounds = [...box.min, ...box.max];
      const stable = ['Convex-front-element', 'Recessed-rear-element', 'Rear-bayonet-mount', 'Iris-leaf-7'];
      const stacks = [48, 72, 108].map(count => {
        const other = count === 48 ? model : createZoomLensModel({ gripCount: count });
        other.updateMatrixWorld(true);
        const zoom = other.getObjectByName('Zoom-ribs');
        zoom.geometry.computeBoundingBox();
        const widthTool = zoom.geometry.boundingBox.getSize(new T.Vector3()).z;
        const samples = Array.from({ length: zoom.count }, (_, i) => {
          zoom.getMatrixAt(i, m);
          v.setFromMatrixPosition(m).applyMatrix4(zoom.matrixWorld);
          const angle = Math.atan2(v.y, v.x);
          return [Math.hypot(v.x, v.y), angle, widthTool * w.setFromMatrixScale(m).z];
        });
        return { count: zoom.count, samples, rear: other.getObjectByName('Rear-flutes').count,
          filter: other.getObjectByName('Filter-rim-knurl').count, stable: stable.map(n => matrixFor(other, n)) };
      });
      const rejects = [47, 109, 48.5, NaN, Infinity].map(gripCount => {
        try { createZoomLensModel({ gripCount }); return false; } catch (error) { return error instanceof RangeError; }
      });
      return { radii, boreOpen, meshes, triangles, bounds, stacks, rejects };
    }
    if (mode === 'reset') {
      const cap = by('Removable-front-cap'), pads = [by('Pinch-pad-1'), by('Pinch-pad-2')];
      const steps = [0, .22, .43, .56, .72, .929, .93, 1];
      return [...steps, ...steps.reverse()].map(t => {
        model.userData.setDetail(t);
        model.updateMatrixWorld(true);
        return { t, cap: cap.position.toArray(), pads: pads.map(pad => pad.position.toArray()), visible: cap.visible,
          stable: axialTargets.map(n => matrixFor(model, n)) };
      });
    }
    model.userData.setDetail(1);
    if (negative === 'opaque-disc') {
      const plug = new T.Mesh(new T.CircleGeometry(7, 48), new T.MeshStandardMaterial());
      plug.position.z = 2;
      plug.name = 'Opaque negative-control disc';
      by('Optical-cell').add(plug);
    }
    model.updateMatrixWorld(true);
    const elements = ['Convex-front-element', 'Inner-optical-element', 'Recessed-rear-element'].map(name => {
      const mesh = by(name);
      let radius = 0, z0 = Infinity, z1 = -Infinity, edge0 = Infinity, edge1 = -Infinity;
      geometryPoints(mesh, p => {
        const r = Math.hypot(p.x, p.y);
        radius = Math.max(radius, r);
        z0 = Math.min(z0, p.z);
        z1 = Math.max(z1, p.z);
        if (r >= boundsR(name) - .015) { edge0 = Math.min(edge0, p.z); edge1 = Math.max(edge1, p.z); }
      });
      return { name, radius, center: mesh.position.z, sag: [edge0 - z0, z1 - edge1], transmission: mesh.material.transmission };
    });
    function boundsR(name) { return ({ 'Convex-front-element': 23.65, 'Inner-optical-element': 21.85, 'Recessed-rear-element': 17.98 })[name]; }
    const leaves = by('Optical-cell').children.filter(o => o.name.startsWith('Iris-leaf-'));
    const leafData = leaves.map(leaf => {
      box.setFromObject(leaf, true);
      return [leaf.position.z, leaf.rotation.z, box.max.z - box.min.z];
    });
    const samples = [0, 3, 5, 8, 13, 17].map(r => Array.from({ length: 72 }, (_, i) => {
      const a = i * Math.PI * 2 / 72;
      ray.set(origin.set(Math.cos(a) * r, Math.sin(a) * r, 5), down);
      return new Set(ray.intersectObjects(leaves, false).map(hit => hit.object.name)).size;
    }));
    const opaque = [];
    for (const r of [0, 3, 5]) for (let i = 0; i < 72; i++) {
      const a = i * Math.PI * 2 / 72;
      ray.set(origin.set(Math.cos(a) * r, Math.sin(a) * r, 32), down);
      for (const { object } of ray.intersectObjects(axialTargets.map(by), true)) {
        if (!object.material.transparent && !object.material.transmission && !opaque.includes(object.name)) opaque.push(object.name);
      }
    }
    const hardware = ['Bayonet-catch-', 'Contact-', 'Mount-screw-'].map(prefix => by('Rear-bayonet-mount').children.filter(o => o.name.startsWith(prefix)).length);
    return { elements, leafData, samples, opaque, hardware };
  }, { mode, negative });
}

const near = (value, expected, epsilon, label) =>
  assert(Math.abs(value - expected) <= epsilon, `${label}: expected ${expected} ±${epsilon}; got ${value}`);

async function geometry(page) {
  const m = await measureModel(page, 'geometry');
  assert.equal(m.boreOpen, true, 'Continuous housing must have a hollow bore');
  for (const [i, [r, R]] of m.radii.entries()) {
    near(r, 25, .02, `section ${i} inner radius / hollow bore`);
    near(R, [28.6, 32.9, 28.7][i], .02, `section ${i} outer radius`);
  }
  m.bounds.forEach((b, i) => near(b, reference.bounds[i], .05, `bound ${i}`));
  assert(m.meshes <= 160 && m.triangles <= 120000);
  assert(m.rejects.every(Boolean), 'invalid grip counts rejected');
  for (const [j, { count, samples, rear, filter, stable }] of m.stacks.entries()) {
    assert.equal(count, [48, 72, 108][j]);
    assert.deepEqual([rear, filter], [62, 108]);
    assert.deepEqual(stable, m.stacks[0].stable);
    for (const [i, [r, angle, width]] of samples.entries()) {
      near(r, 33.94, 1e-5, 'actual rib pitch radius');
      near(Math.cos(angle - (5 * Math.PI / 180 + 2 * Math.PI * i / count)), 1, 1e-7, 'actual placement phase');
      near(width, .385 * Math.PI * 2 * (33.94 - 1.76 / 2) / count, 1e-5, 'transformed crown tangent width');
    }
  }
  console.log(JSON.stringify({ radii: m.radii, bounds: m.bounds, meshes: m.meshes, triangles: m.triangles,
    repeatSamples: m.stacks.map(s => ({ count: s.count, first: s.samples[0], second: s.samples[1] })) }));
}

async function opticsGeometry(page) {
  const m = await measureModel(page, 'optics');
  assert.deepEqual(m.opaque, [], 'No opaque obstruction within the axial clear bore');
  for (const [i, e] of m.elements.entries()) {
    near(e.radius, [23.65, 21.85, 17.98][i], .02, e.name);
    near(e.center, [18.18, 9.38, -33.95][i], .02, e.name);
    assert(e.sag.every(n => n > .5), `${e.name} is curved on both faces`);
  }
  assert.equal(m.elements[2].transmission, 1);
  assert.equal(m.leafData.length, 7);
  m.leafData.forEach(([z, a, depth], i) => {
    near(z, (i - 3) * .28, 1e-5, 'iris leaf axial spacing');
    near(a, i * Math.PI * 2 / 7, 1e-5, 'iris leaf rotation');
    near(depth, .23, 1e-5, 'iris leaf depth');
  });
  assert(m.samples.slice(0, 3).every(samples => samples.every(n => n === 0)), 'bore clear at all 72 azimuths at r=0/3/5');
  assert(m.samples.slice(3).every(samples => samples.every(n => n >= 1)), 'all azimuths intercept a leaf at r=8/13/17');
  assert(m.samples.slice(3).some(samples => samples.some(n => n >= 2)), 'swept leaves actually overlap');
  assert.deepEqual(m.hardware, [3, 8, 4]);
  console.log(JSON.stringify({ elements: m.elements, leaves: m.leafData, samplesPerRadius: m.samples.map(a => [a.length, Math.min(...a), Math.max(...a)]), hardware: m.hardware }));
}

async function uiState(page) {
  return page.evaluate(() => {
    const { scene, controls, camera } = window.__IMG2THREEJS_VIEWER__;
    const root = scene.getObjectByName('VELUN-capped-zoom-lens');
    const cap = root.getObjectByName('Removable-front-cap');
    return { cap: cap.position.toArray(), visible: cap.visible, position: camera.position.toArray(),
      quaternion: camera.quaternion.toArray(), target: controls.target.toArray(), fov: camera.fov,
      projection: camera.projectionMatrix.toArray() };
  });
}

async function renderedFrame(page) {
  return page.evaluate(() => new Promise(resolve => {
    const { renderer, scene, camera } = window.__IMG2THREEJS_VIEWER__;
    const render = renderer.render;
    renderer.render = function(root, view) {
      const result = render.call(this, root, view);
      if (root === scene && view === camera) {
        renderer.render = render;
        resolve(renderer.domElement.toDataURL());
      }
      return result;
    };
  }));
}

async function instrument(page) {
  const files = await readdir(join(dist, 'assets'));
  const hosts = files.filter(name => /^loader-.*\.js$/.test(name));
  assert.equal(hosts.length, 1, 'Resolve exactly one built Viewer module');
  // The diagnostic records the real Viewer and main renders. The candidate still runs its own route
  // and the visitor actions drive its controls. Negative fixtures explicitly inject one fault each.
  await page.route(url => url.origin === stage.origin && (url.pathname === '/' || url.pathname.endsWith('/')), async route => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const response = await route.fetch();
    const html = await response.text();
    const pattern = /<script type="module" crossorigin src="([^"]+)"><\/script>/;
    const entry = html.match(pattern)?.[1];
    assert(entry, 'Resolve main entry for isolated instrumentation');
    const code = `
      const modules = await import(${JSON.stringify(`/assets/${hosts[0]}`)});
      const Viewer = Object.values(modules).find(v => v?.prototype?.refreshTickers);
      if (!Viewer) throw new Error('Built Viewer constructor was not exported');
      const test = window.__lensTest = { current: null, serial: 0, disposals: [] };
      const start = Viewer.prototype.start;
      const fault = ${JSON.stringify(negative)};
      Viewer.prototype.start = function() {
        test.current = this;
        this.__testId = ++test.serial;
        if (fault === 'retained-geometry' && this.surface === 'viewer') {
          const lens = this.scene.getObjectByName('VELUN-capped-zoom-lens');
          const rib = lens?.getObjectByName('Rubber-substrate');
          if (rib) lens.userData.tick = () => { const next = rib.clone(); next.geometry = rib.geometry.clone(); lens.add(next); };
        }
        return start.call(this);
      };
      await import(${JSON.stringify(entry)});`;
    await route.fulfill({ response, body: html.replace(pattern, () => `<script type="module">${code}</script>`) });
  });
}

function controls(page) {
  const hud = page.getByRole('group', { name: 'Lens controls' });
  return { hud, slider: hud.getByRole('slider', { name: 'Lift the cap' }),
    fixed: hud.getByRole('button', { name: 'Fixed', exact: true }), grip: hud.getByRole('button', { name: 'Grip' }),
    optics: hud.getByRole('button', { name: 'Optics' }), reset: hud.getByRole('button', { name: 'Reset lens' }) };
}

async function resetCase(page) {
  const states = await measureModel(page, 'reset');
  const ramp = (t, lo, hi) => { const x = Math.min(1, Math.max(0, (t - lo) / (hi - lo))); return x * x * (3 - 2 * x); };
  for (const s of states) {
    const move = .86 * (ramp(s.t, 0, .22) - ramp(s.t, .43, .72));
    near(s.cap[0], 0, 1e-5, 'cap x');
    near(s.cap[1], 62 * ramp(s.t, .45, .9), 1e-5, 'cap lateral y');
    near(s.cap[2], 19 * ramp(s.t, .14, .56), 1e-5, 'cap axial z');
    for (const [i, a] of [76, 256].entries()) {
      near(s.pads[i][0], -Math.cos(a * Math.PI / 180) * move, 1e-5, 'pad x');
      near(s.pads[i][1], -Math.sin(a * Math.PI / 180) * move, 1e-5, 'pad y');
      near(s.pads[i][2], 0, 1e-5, 'pad stays on plane');
    }
    assert.equal(s.visible, s.t < .93, 'absolute visibility threshold');
    assert.deepEqual(s.stable, states[0].stable, 'barrel, glass and mount stationary');
  }
  let rewritten = false;
  if (negative === 'recapture-optics') {
    await page.route(url => url.origin === stage.origin && /^\/assets\/createZoomLensModel-.*\.js$/.test(url.pathname), async route => {
      const response = await route.fetch();
      const body = await response.text();
      // The production branch compiles `savedDetail ??= detail` to `a??(a=b)`.
      const assignment = /([\w$]+)\?\?\(\1=([\w$]+)\)(?=,[\w$]+\(1\),[\w$]+\.textContent="Cap lifted to show the glass and iris\.")/g;
      const matches = [...body.matchAll(assignment)];
      assert.equal(matches.length, 1, 'The fixture targets the unique saved-detail assignment');
      const mutated = body.replace(assignment, '($1=$2)');
      rewritten = true;
      await route.fulfill({ response, body: mutated });
    });
  }
  await page.goto(stage.origin + showcase);
  await ready(page);
  const ui = controls(page);
  if (negative) assert(rewritten, 'Rendered the disposable recapture fixture');
  const initial = await uiState(page);
  assert(initial.visible);
  await ui.slider.focus();
  for (let i = 0; i < 35; i++) await ui.slider.press('ArrowRight');
  assert.equal(await ui.slider.inputValue(), '0.35');
  await ui.optics.click();
  assert.equal(await ui.optics.getAttribute('aria-pressed'), 'true');
  assert.equal(await ui.slider.getAttribute('aria-valuetext'), 'Cap clear');
  assert.equal(await ui.hud.locator('[aria-live]').innerText(), 'Cap lifted to show the glass and iris.');
  await ui.optics.click();
  await orbit(page);
  assert.equal(await ui.slider.inputValue(), '1', 'orbit keeps the cap clear');
  await ui.grip.click();
  assert.equal(await ui.slider.inputValue(), '0.35', 'Optics twice restores the earlier manual detail');
  assert.equal((await uiState(page)).visible, true);
  await ui.optics.click();
  await ui.slider.press('Home');
  await ui.slider.press('ArrowRight');
  await ui.fixed.click();
  assert.equal(await ui.slider.inputValue(), '0.01', 'manual change in Optics overrides restoration');
  await ui.slider.press('PageUp');
  await ui.reset.focus();
  await ui.reset.press('Space');
  assert.equal(await ui.reset.evaluate(el => el === document.activeElement), true);
  assert.equal(await ui.slider.getAttribute('aria-valuetext'), 'Cap seated');
  assert.equal(await ui.fixed.getAttribute('aria-pressed'), 'true');
  for (let i = 0; i < 2; i++) {
    const actual = await uiState(page);
    for (const key of ['cap', 'position', 'quaternion', 'target', 'projection']) actual[key].forEach((n, j) => near(n, initial[key][j], 1e-5, key));
    near(actual.fov, initial.fov, 1e-5, 'fixed field of view');
    await ui.reset.click();
  }
  await page.getByRole('link', { name: 'Back to Showcase' }).click();
  await page.waitForURL(`${stage.origin}/`);
  assert.equal(await ui.hud.count(), 0);
  await page.goto(stage.origin + showcase);
  await ready(page);
  assert.equal(await ui.hud.count(), 1);
  assert.equal(await ui.slider.inputValue(), '0');
  console.log(`Observed ${states.length} absolute matrix samples; reset, orbit, manual override and route cleanup passed.`);
}

async function orbit(page, touch = false) {
  const box = await page.locator('#demo-canvas-mount canvas').boundingBox();
  assert(box);
  const x = box.x + box.width * .62, y = box.y + box.height * .51;
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove', touchPoints: [{ x: x + 46 * i / 8, y: y - 24 * i / 8 }],
      });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally { await cdp.detach(); }
    return;
  }
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 46, y - 24, { steps: 8 });
  await page.mouse.up();
}

async function click(locator, mobileMode) {
  if (mobileMode) await locator.tap();
  else await locator.click();
}

async function journey(page, label) {
  const touch = label === 'mobile';
  const errors = [];
  const modelRequests = [];
  const dedicatedAssets = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', req => {
    if (/createZoomLensModel|\/references\/zoom-lens.webp/.test(req.url())) modelRequests.push(req.url());
    const { pathname } = new URL(req.url());
    if (req.frame().url() === stage.origin + showcase
      && (req.resourceType() === 'image' || /\.(glb|gltf|bin|obj|stl|ply|usdz|ktx2|hdr|exr)$/i.test(pathname))) {
      dedicatedAssets.push(pathname);
    }
  });
  await page.goto(`${stage.origin}/demo/sony-wf1000xm3/`);
  await ready(page);
  assert(!modelRequests.some(url => url.includes('createZoomLensModel')), 'Explicit unrelated route must not load the VELUN factory');
  await page.goto(`${stage.origin}/#/x/zoom-lens`);
  await ready(page);
  await page.waitForFunction(() => window.__IMG2THREEJS_WORKBENCH__?.model === 'zoom-lens');
  const stats = await page.evaluate(() => window.__IMG2THREEJS_WORKBENCH__.subject);
  assert(stats.triangles >= reference.triangles, 'Live 3D workbench model, not a flat card');
  assert.equal(await controls(page).hud.count(), 0, 'Workbenches never mount lens controls');
  assert.equal(await page.locator('#wb-ref figcaption').textContent(), 'Rendered study / Authored geometry');
  assert.equal(await page.locator('#wb-ref-img').getAttribute('alt'), alt);
  await page.goto(`${stage.origin}/#/x/sony-wf1000xm3`);
  await ready(page);
  await page.waitForFunction(() => window.__IMG2THREEJS_WORKBENCH__?.model === 'sony-wf1000xm3');
  assert.equal(await page.locator('#wb-ref figcaption').textContent(), '01 / SOURCE IMAGE');
  assert.match(await page.locator('#wb-ref-img').getAttribute('alt'), /Reference image used to reconstruct Sony/);
  const galleryTitle = await page.title();
  await click(page.locator('[data-archive-filter="object"]'), touch);
  const card = page.locator('[data-archive-id="zoom-lens"]');
  assert.equal(await card.count(), 1);
  assert(await card.isVisible());
  await card.scrollIntoViewIfNeeded();
  await card.locator('img').evaluate(img => img.decode());
  const image = await card.locator('img').evaluate(img => [img.alt, img.naturalWidth, img.naturalHeight]);
  assert.deepEqual(image, [alt, 640, 560]);
  assert.equal(await card.locator('.archive-live').textContent(), 'Rendered study');
  assert.equal(await card.locator('.archive-meta').getByText('Authored geometry', { exact: true }).count(), 1);
  await screenshot(page, `journey-${label}-gallery`);
  // Narrow workbenches hide the header shortcut; the host still supports a hardware keyboard.
  if (touch) await page.keyboard.press('Control+k');
  else await page.locator('#wb-open-palette').click();
  await page.getByRole('combobox', { name: 'Search exhibits' }).fill('VELUN');
  const option = page.locator('#pal-list [data-id="zoom-lens"]');
  assert.equal(await option.count(), 1, 'Palette finds the unique VELUN study');
  await page.keyboard.press('Escape');
  await click(card, touch);
  await page.waitForURL(`${stage.origin}${showcase}`);
  await ready(page);
  const ui = controls(page);
  assert.equal(await ui.hud.count(), 1);
  assert(await ui.hud.getByText(/Physical scale is unknown/).isVisible());
  if (negative === 'hide-slider') await page.addStyleTag({ content: '.zoom-lens-controls input{display:none !important}' });
  assert(await ui.slider.isVisible(), 'Lift the cap slider is visible and reachable');
  if (touch) {
    const targets = await Promise.all([ui.slider, ui.fixed, ui.grip, ui.optics, ui.reset].map(async locator => {
      const bounds = await locator.boundingBox();
      assert(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 390 && bounds.y + bounds.height <= 844);
      assert(bounds.width >= 44 && bounds.height >= 44, `Mobile hit area expected at least 44×44: ${JSON.stringify(bounds)}`);
      assert(await locator.evaluate(el => {
        const b = el.getBoundingClientRect();
        return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === el;
      }), 'No overlapping chrome intercepts this touch target');
      return bounds;
    }));
    for (const [i, a] of targets.entries()) for (const b of targets.slice(i + 1)) {
      assert(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, 'Control hit areas do not overlap');
    }
  }
  assert.equal(await ui.slider.getAttribute('aria-valuetext'), 'Cap seated');
  assert.equal(await ui.fixed.getAttribute('aria-pressed'), 'true');
  const first = await renderedFrame(page);
  await screenshot(page, `journey-${label}-closed`);
  if (touch) {
    const b = await ui.slider.boundingBox();
    await page.touchscreen.tap(b.x + b.width * .65, b.y + b.height * .5);
    const value = Number(await ui.slider.inputValue());
    assert(value > .45 && value < .85, 'Touch makes an intermediate lift');
  } else {
    await ui.slider.press('PageUp');
    assert(+await ui.slider.inputValue() > 0, 'Native range reacts to keyboard');
  }
  await click(ui.grip, touch);
  await screenshot(page, `journey-${label}-grip`);
  await click(ui.optics, touch);
  assert.equal(await ui.optics.getAttribute('aria-pressed'), 'true');
  assert.equal(await ui.slider.getAttribute('aria-valuetext'), 'Cap clear');
  assert.match(await ui.hud.locator('[aria-live="polite"]').innerText(), /glass and iris/);
  assert.equal((await uiState(page)).visible, false, 'Optics clears the actual cap mesh');
  assert.notEqual(sha(await renderedFrame(page)), sha(first), 'The WebGL scene changed, not just its controls');
  await screenshot(page, `journey-${label}-optics`);
  await click(ui.reset, touch);
  assert.equal(await ui.slider.getAttribute('aria-valuetext'), 'Cap seated');
  await screenshot(page, `journey-${label}-reset`);
  const details = page.locator('#demo-pane-details');
  const toggle = page.locator('#panel-toggle');
  if (await toggle.getAttribute('aria-expanded') !== 'true') await click(toggle, touch);
  await click(page.locator('#demo-tab-details'), touch);
  await details.waitFor({ state: 'visible' });
  assert.equal(await details.locator('figcaption').textContent(), 'Rendered study');
  assert.equal(await details.locator('.badge-ref').textContent(), 'Authored geometry');
  assert.equal(await details.locator('.demo-ref-thumb').getAttribute('alt'), alt);
  assert(await details.getByRole('link', { name: /Pinned authored source/ }).isVisible());
  assert(dedicatedAssets.every(path => ['/references/zoom-lens.webp', '/favicon.svg'].includes(path)),
    `The lens is procedural; unexpected asset requests: ${dedicatedAssets.join(', ')}`);
  await click(page.getByRole('link', { name: 'Back to Showcase' }), touch);
  await page.waitForURL(`${stage.origin}/`);
  assert.equal(await ui.hud.count(), 0);
  assert.equal(await page.title(), galleryTitle);
  const latest = page.locator('.hero-latest-item[data-showcase-id="zoom-lens"]');
  assert.equal(await latest.locator('figcaption').textContent(), 'Rendered study');
  assert.equal(await latest.locator('img').getAttribute('alt'), alt);
  await screenshot(page, `journey-${label}-back`);
  await page.goto(`${stage.origin}/#/demo/zoom-lens`);
  await ready(page);
  assert.equal(await ui.hud.count(), 1, 'Legacy hash renders the same real viewer');
  assert.equal(await ui.slider.inputValue(), '0');
  assert.equal(await page.locator('#demo-panel h2').textContent(), title);
  assert.deepEqual(errors, []);
  console.log(`PASS ${label}: responsive archive, palette, live preview, accessible lift, named views, Back and legacy viewer`);
}

async function regression(page, label) {
  const touch = label === 'mobile';
  const requestedLens = [];
  page.on('request', req => { if (req.url().includes('createZoomLensModel')) requestedLens.push(req.url()); });
  await page.goto(stage.origin);
  const galleryTitle = await page.title();
  await click(page.locator('[data-archive-filter="object"]'), touch);
  const card = page.locator('[data-archive-id="eos-m6-lens-studio"]');
  assert(await card.isVisible());
  await card.locator('img').evaluate(img => img.decode());
  if (negative === 'wrong-eos-route') {
    await page.route(`${stage.origin}/demo/eos-m6-lens-studio/`, async route => {
      const response = await route.fetch({ url: stage.origin + showcase });
      const body = (await response.text()).replace('</head>', '<script>location.replace("/#/demo/zoom-lens")</script></head>');
      await route.fulfill({ response, body });
    });
  }
  await click(card, touch);
  const eos = page.locator('#eos-m6-lens-studio[data-ready="yes"]');
  await eos.or(controls(page).hud).first().waitFor();
  assert.equal(await eos.locator('#room[aria-label="EOS M6 lens studio"] canvas#scene:not([inert])').count(), 1,
    'EOS canonical DOM/model identity');
  assert.match(await page.title(), /Canon EOS M6/);
  assert.equal(await controls(page).hud.count(), 0);
  await screenshot(page, `regression-${label}-eos`);
  await click(eos.locator('#tools'), touch);
  await click(eos.locator('[data-do="list"]'), touch);
  await eos.locator('[data-inspect]').first().waitFor();
  await screenshot(page, `regression-${label}-eos-parts`);
  await page.goBack();
  await page.waitForURL(`${stage.origin}/`);
  await card.waitFor({ state: 'attached' });
  assert.equal(await eos.count(), 0);
  assert.equal(await page.title(), galleryTitle);
  await screenshot(page, `regression-${label}-back`);
  // The default gallery can render the newest workbench study; only explicit routes must be isolated.
  requestedLens.length = 0;
  await page.goto(`${stage.origin}/demo/sony-wf1000xm3/`);
  await ready(page);
  assert.match(await page.title(), /Sony WF-1000XM3/);
  assert.equal(await page.locator('.badge-ref-image').textContent(), 'image reference');
  assert.equal(await controls(page).hud.count(), 0);
  await page.goto(`${stage.origin}/demo/coffee-house/`);
  await page.locator('canvas').first().waitFor();
  assert.match(await page.title(), /Moonlight Cafe/i);
  assert.equal(await page.locator('#pixi-panel-toggle').count(), 1);
  assert.equal(await controls(page).hud.count(), 0);
  assert.deepEqual(requestedLens, [], 'Unrelated explicit demo routes never request VELUN runtime');
  console.log(`PASS ${label}: EOS camera and parts directory, Back, Sony Three.js object, Moonlight Cafe Pixi study`);
}

async function exposedWebGL(page, origin) {
  await page.route(`${origin}/_lens_webgl`, route => route.fulfill({ contentType: 'text/html', body: '<title>WebGL preflight</title>' }));
  await page.goto(`${origin}/_lens_webgl`);
  const backend = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return gl && { version: gl.getParameter(gl.VERSION), renderer: gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) };
  });
  assert(backend?.renderer, 'WebGL2 preflight is not a passed diagnostic');
  console.log(JSON.stringify({ browser: browser.version(), runner, node: process.version, arch: process.arch, backend }));
}

const landmarks = ['Cap-seat-and-skirt', 'Letter-V', 'Letter-N', 'Rear-flange', 'Contact-3',
  'Vermilion-zoom-index-sweep', 'Recessed-pad-crown-1-sweep', 'Spanner-slotted-retainer-1-entry-wall'];
// Windows identified on the fixed source renders, as fractions of 840×735.
const gripRegions = { crownAndValleys: [.18, .22, .46, .75], notchWalls: [.68, .07, .78, .21] };
const regions = {
  'grip-left': gripRegions,
  'grip-right': gripRegions,
  optics: { bore: [.268, .308, .485, .53], blades: [.14, .13, .62, .70], retainingSlots: [.063, .59, .13, .80] },
};

async function renderBench(page, upstream) {
  await diagnostic(page);
  return page.evaluate(async ({ upstream, negative, views, landmarks, native }) => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { RoomEnvironment } = await import('/node_modules/three/examples/jsm/environments/RoomEnvironment.js');
    const name = upstream ? '/_lens_pin/lens.mjs' : '/src/demos/zoom-lens/createZoomLensModel.ts';
    const module = await import(name);
    const make = upstream ? module.createLensModel : module.createZoomLensModel;
    const model = make();
    // Keep a small central angular patch flat in the negative control; the outer rim/silhouette is
    // unchanged. This reproduces a visually misleading body that still passes an outline mask.
    if (!upstream && negative === 'flatten-ribs') {
      const ribs = model.getObjectByName('Zoom-ribs');
      const linear = new T.Matrix4();
      const flatten = new T.Matrix4().makeScale(.04, 1, 1).setPosition(-.35, 0, 0);
      for (let i = 0; i < ribs.count; i++) {
        const angle = (5 + 360 * i / ribs.count) % 360;
        if (angle > 126 && angle < 205) {
          ribs.getMatrixAt(i, linear);
          ribs.setMatrixAt(i, linear.multiply(flatten));
        }
      }
      ribs.instanceMatrix.needsUpdate = true;
    }
    const scene = new T.Scene();
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    const [width, height] = native;
    renderer.setPixelRatio(1);
    renderer.setSize(width, height);
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = .95;
    document.body.append(renderer.domElement);
    const pmrem = new T.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const environment = pmrem.fromScene(room, .035);
    scene.environment = environment.texture;
    scene.environmentIntensity = .68;
    room.dispose();
    const key = new T.DirectionalLight(0xfff7eb, 2.4);
    const rim = new T.DirectionalLight(0xeaf2ff, .75);
    rim.position.set(65, 90, -130);
    scene.add(model, key, rim, new T.HemisphereLight(0xfffaf3, 0xb6aca0, .28));
    const camera = new T.PerspectiveCamera(32, width / height, .5, 2500);
    const gl = renderer.getContext();
    const outputs = {};
    const { degToRad } = T.MathUtils;
    const namedBox = new T.Box3(), v = new T.Vector3();
    for (const name of ['fixed', 'front', 'side', 'rear', 'grip-left', 'grip-right', 'optics']) {
      const [yaw, elev, distance, fov, roll, dx, dy, x, y, z] = views[name.split('-')[0]];
      const a = degToRad(yaw), b = degToRad(elev);
      const light = degToRad(name === 'grip-left' ? -58 : name === 'grip-right' ? 58 : -58 + 116 * .35);
      key.position.set(145 * Math.sin(light), 110, 145 * Math.cos(light));
      model.userData.setDetail(name === 'optics' ? 1 : 0);
      camera.clearViewOffset();
      camera.fov = fov;
      camera.position.set(x + distance * Math.sin(a) * Math.cos(b), y + distance * Math.sin(b),
        z + distance * Math.cos(a) * Math.cos(b));
      camera.lookAt(x, y, z);
      camera.rotateZ(degToRad(roll));
      camera.setViewOffset(width, height, -dx, -dy, width, height);
      camera.updateMatrixWorld(true);
      renderer.render(scene, camera);
      const coords = Object.fromEntries(landmarks.map(label => {
        const object = model.getObjectByName(label);
        namedBox.setFromObject(object, true).getCenter(v).project(camera);
        return [label, [(v.x + 1) * width / 2, (1 - v.y) * height / 2]];
      }));
      outputs[name] = { coords, png: renderer.domElement.toDataURL('image/png').split(',')[1] };
      assertGl();
    }
    function assertGl() {
      if (gl.getError() !== gl.NO_ERROR) throw new Error('Calibrated frame did not finish cleanly');
    }
    environment.dispose();
    pmrem.dispose();
    renderer.dispose();
    return outputs;
  }, { upstream, negative, views: reference.views, landmarks, native: reference.native });
}

async function captureReference(page) {
  assert(pin, 'Set ZOOM_PIN to a directory with the verified public sources');
  const payload = await renderBench(page, true);
  const fixture = {};
  for (const [view, { coords, png }] of Object.entries(payload)) {
    const bytes = Buffer.from(png, 'base64');
    const filepath = join(out, `pin-${view}.png`);
    await writeFile(filepath, bytes, { flag: 'wx' });
    fixture[view] = { coords, sha256: sha(bytes) };
  }
  await writeFile(join(out, 'pin-render-oracle.json'), JSON.stringify(fixture, null, 2) + '\n', { flag: 'wx' });
  console.log('Frozen seven renders from the pinned source, with immutable landmark positions and PNG hashes.');
}

async function fidelity(page) {
  const manifest = await readFile(join(oracle, 'pin-render-oracle.json'));
  assert.equal(sha(manifest), reference.renderOracleSha256, 'The pinned-source render manifest is immutable');
  const frozen = JSON.parse(manifest);
  const payload = await renderBench(page, false);
  const scores = {};
  for (const [name, { coords, png }] of Object.entries(payload)) {
    const pinImage = await readFile(join(oracle, `pin-${name}.png`));
    assert.equal(sha(pinImage), frozen[name].sha256, `Pin oracle changed: ${name}`);
    const { overlay, iou, interior } = await page.evaluate(async ({ pair, rois, native }) => {
      const [w, h] = native;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      async function decode(png) {
        const image = new Image();
        image.src = `data:image/png;base64,${png}`;
        await image.decode();
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, w, h).data;
      }
      const [base, test] = [await decode(pair[0]), await decode(pair[1])];
      const shown = rgba => new Uint8Array(w * h).map((_, i) => +(rgba[i * 4 + 3] > 127));
      const [a, b] = [shown(base), shown(test)];
      const diff = ctx.createImageData(w, h);
      let match = 0, union = 0;
      for (let i = 0; i < a.length; i++) {
        match += a[i] & b[i]; union += a[i] | b[i];
        diff.data.set(a[i] === b[i] ? test.slice(i * 4, i * 4 + 4)
          : a[i] ? [248, 44, 136, 255] : [14, 212, 238, 255], i * 4);
      }
      ctx.putImageData(diff, 0, 0);
      const edgeMap = (rgba, mask) => {
        const luma = new Float32Array(w * h).map((_, i) => .2126 * rgba[i*4] + .7152 * rgba[i*4+1] + .0722 * rgba[i*4+2]);
        return new Uint8Array(w * h).map((_, i) => +(i >= w && i < w * (h - 1)
          && i % w > 0 && i % w < w - 1 && mask[i - 1] && mask[i + 1] && mask[i - w] && mask[i + w]
          && Math.hypot(luma[i-1] - luma[i+1], luma[i-w] - luma[i+w]) >= 12));
      };
      const close = (map, i) => {
        for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
          if (x * x + y * y <= 4 && map[i + y * w + x]) return true;
        }
        return false;
      };
      const interior = {};
      if (rois) {
        const ea = edgeMap(base, a), eb = edgeMap(test, b);
        for (const [name, [x0, y0, x1, y1]] of Object.entries(rois)) {
          let na = 0, nb = 0, ma = 0, mb = 0;
          for (let y = Math.floor(h * y0); y < h * y1; y++) for (let x = Math.floor(w * x0); x < w * x1; x++) {
            const i = y * w + x;
            if (ea[i]) { na++; ma += +close(eb, i); }
            if (eb[i]) { nb++; mb += +close(ea, i); }
          }
          const p = mb / nb, r = ma / na;
          interior[name] = { edges: [na, nb], f1: p + r > 0 ? 2 * p * r / (p + r) : 0 };
        }
      }
      return { iou: match / union, interior, overlay: canvas.toDataURL('image/png').split(',')[1] };
    }, { pair: [pinImage.toString('base64'), png], rois: regions[name], native: reference.native });
    const tag = negative ? `negative-${negative}-` : '';
    await writeFile(join(out, `${tag}port-${name}.png`), Buffer.from(png, 'base64'));
    await writeFile(join(out, `${tag}overlay-${name}.png`), Buffer.from(overlay, 'base64'));
    const error = Math.max(...Object.entries(coords).map(([part, [x, y]]) => {
      const [px, py] = frozen[name].coords[part];
      return Math.hypot(x - px, y - py);
    }));
    scores[name] = { iou, error, interior };
  }
  await writeFile(join(out, `${negative ? `negative-${negative}-` : ''}fidelity.json`), JSON.stringify(scores, null, 2) + '\n');
  for (const name of ['fixed', 'front', 'side', 'rear']) {
    const { iou, error } = scores[name];
    assert(iou >= .98, `${name} outline expected IoU ≥0.98; got ${iou}`);
    assert(error <= 3, `${name} landmark expected ≤3 px; got ${error}`);
  }
  for (const [name, score] of Object.entries(scores)) {
    for (const [region, { f1, edges }] of Object.entries(score.interior)) {
      assert(edges[0] >= 30 && edges[1] >= 30 && f1 >= .90, `${name}/${region} interior edge F1 expected ≥0.90; got ${f1} (${edges} edges)`);
    }
  }
  console.log(JSON.stringify(scores));
}

async function sampleFrames(page, shortened) {
  return page.evaluate(async ({ shortened }) => {
    const viewer = window.__lensTest.current;
    if (!viewer) throw new Error('No observed Viewer');
    const { renderer, camera, scene } = viewer;
    const saved = renderer.render, auto = renderer.info.autoReset;
    const lens = scene.getObjectByName('VELUN-capped-zoom-lens');
    renderer.info.autoReset = false;
    const times = [], calls = [], seen = new Set();
    let warmed = 0, start = 0, newGeometry = 0;
    const inspectGeometry = object => {
      if (object.isMesh && !seen.has(object.geometry)) {
        if (times.length) newGeometry++;
        seen.add(object.geometry);
      }
    };
    const amount = shortened ? 3 : 240;
    try {
      return await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Render-frame sampling timed out')), 240000);
        renderer.render = function(root, view) {
          if (root !== scene || view !== camera) return saved.call(this, root, view);
          const t = performance.now();
          renderer.info.reset();
          const result = saved.call(this, root, view);
          const count = renderer.info.render.calls;
          if (count === 0) {
            clearTimeout(timeout);
            reject(new Error('Performance sample did not draw any geometry'));
            return result;
          }
          if (warmed < 60) {
            warmed++;
            return result;
          }
          if (!start) {
            start = t;
            lens?.traverse(inspectGeometry);
            return result;
          }
          times.push(t - start);
          start = t;
          calls.push(count);
          lens?.traverse(inspectGeometry);
          if (times.length === amount) {
            clearTimeout(timeout);
            resolve({ times, calls, newGeometry, warmupFrames: warmed, renderer: viewer.__testId });
          }
          return result;
        };
      });
    } finally {
      renderer.render = saved;
      renderer.info.autoReset = auto;
    }
  }, { shortened });
}

async function observeDisposal(page) {
  await page.evaluate(() => {
    const viewer = window.__lensTest.current;
    const root = viewer.scene.getObjectByName('VELUN-capped-zoom-lens');
    if (!root) throw new Error('Expected a live lens before Back');
    const geometries = new Set(), textures = new Set();
    root.traverse(o => {
      if (!o.isMesh) return;
      geometries.add(o.geometry);
      for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
        for (const value of Object.values(mat)) if (value?.isTexture) textures.add(value);
      }
    });
    const gone = new Set();
    for (const resource of [...geometries, ...textures]) resource.addEventListener('dispose', () => gone.add(resource));
    const dispose = viewer.dispose;
    viewer.dispose = function() {
      const test = window.__lensTest;
      try {
        dispose.call(this);
        test.disposals.push({ id: viewer.__testId, geometries: geometries.size, textures: textures.size,
          surviving: [...geometries, ...textures].filter(resource => !gone.has(resource)).length });
      } catch (error) {
        test.disposeError = error.stack;
        throw error;
      }
    };
  });
}

async function perf(page, label) {
  await instrument(page);
  const summaries = [], raw = [];
  const short = negative === 'retained-geometry';
  const suites = short ? [['Fixed']] : [['Sony', 'Fixed', 'Optics'], ['Optics', 'Fixed', 'Sony']];
  for (const [pass, poses] of suites.entries()) {
    const p95 = {};
    for (const pose of poses) {
      await page.goto(stage.origin + (pose === 'Sony' ? '/demo/sony-wf1000xm3/' : showcase));
      await ready(page);
      if (pose === 'Optics') await click(controls(page).optics, label === 'mobile');
      await orbit(page, label === 'mobile');
      const frame = await sampleFrames(page, short);
      raw.push({ pass, pose, ...frame });
      await writeFile(join(out, `${short ? 'negative-' : ''}perf-${label}-raw.json`), JSON.stringify(raw));
      assert.equal(frame.newGeometry, 0, 'Zero steady-state geometry allocations');
      assert.equal(frame.warmupFrames, 60, 'Warm up on real main frames with nonzero draw calls');
      assert.equal(frame.times.length, short ? 3 : 240);
      const callMax = Math.max(...frame.calls);
      if (pose !== 'Sony') assert(callMax <= 400, `At most 400 calls across all render passes; got ${callMax}`);
      const sorted = [...frame.times].sort((a, b) => a - b);
      p95[pose] = sorted[Math.ceil(.95 * sorted.length) - 1];
      summaries.push({ pass, pose, warmupFrames: frame.warmupFrames, samples: frame.times.length, p95: p95[pose], p50: sorted[Math.floor(sorted.length / 2)],
        maxCalls: callMax, steadyGeometryAllocations: frame.newGeometry, renderer: frame.renderer });
      console.log(JSON.stringify(summaries.at(-1)));
    }
    for (const member of summaries.filter(s => s.pass === pass && s.pose !== 'Sony')) member.ratio = member.p95 / p95.Sony;
  }
  await writeFile(join(out, `perf-${label}-summary.json`), JSON.stringify(summaries, null, 2) + '\n');
  await stress(page, label);
  for (const { ratio, pose, pass } of summaries.filter(s => s.pose !== 'Sony')) {
    assert(ratio <= 1.25, `${label} pass ${pass + 1} ${pose} p95 ratio expected ≤1.25×; got ${ratio}`);
  }
  console.log(`PASS ${label}: p95 ratio, summed render calls and all ten warmed disposal cycles`);
}

async function stress(page, label) {
  if (opt.case === 'stress') await instrument(page);
  const browserDiagnostics = [];
  page.on('console', message => {
    if (message.type() === 'error' || /WebGL.*context/i.test(message.text())) browserDiagnostics.push(message.text());
  });
  const observedDisposals = () => page.evaluate(() => window.__lensTest.disposals);
  const memory = () => page.evaluate(() => {
    const viewer = window.__lensTest.current;
    const { geometries, textures } = viewer.renderer.info.memory;
    return { id: viewer.__testId, geometries, textures };
  });
  const finishReturn = async cycle => {
    try {
      await ready(page);
    } catch (error) {
      console.error('Return diagnostics', JSON.stringify({ label, cycle, disposed: await observedDisposals(), browserDiagnostics,
        state: await page.evaluate(() => ({ href: location.href, model: window.__IMG2THREEJS_WORKBENCH__?.model,
          viewer: window.__lensTest?.current?.__testId, error: window.__lensTest?.disposeError, ready: window.__IMG2THREEJS_READY__,
          body: document.querySelector('#app')?.textContent.slice(0, 300) })) }));
      throw error;
    }
    // The phone gallery initially leaves its workbench canvas offscreen and paused.
    // Sample resources after real renders, not merely after the document's RAF ticks.
    await page.locator('#wb-canvas canvas').scrollIntoViewIfNeeded();
    const startFrame = await page.evaluate(() => window.__IMG2THREEJS_WORKBENCH__.frame);
    await page.waitForFunction(start => window.__IMG2THREEJS_WORKBENCH__.frame >= start + 16, startFrame);
  };
  await page.goto(stage.origin);
  await finishReturn(0);
  const baseline = await memory();
  console.log(`${label} warmed baseline`, JSON.stringify(baseline));
  const afterBack = [];
  for (let i = 0; i < 10; i++) {
    // A warm legacy navigation remains in the same document. Real browser Back then exercises the
    // router's disposal function, instead of just comparing counters from a hard page unload.
    await page.goto(`${stage.origin}/#/demo/zoom-lens`);
    await ready(page);
    const ui = controls(page);
    await ui.hud.waitFor();
    const departed = await memory();
    await observeDisposal(page);
    if (label === 'mobile') {
      const b = await ui.slider.boundingBox();
      await page.touchscreen.tap(b.x + b.width - 3, b.y + b.height / 2);
    } else await ui.slider.press('End');
    assert.equal(await ui.slider.inputValue(), '1');
    await click(ui.optics, label === 'mobile');
    await click(ui.reset, label === 'mobile');
    await page.goBack();
    await page.waitForURL(`${stage.origin}/`);
    await ui.hud.waitFor({ state: 'detached' });
    await finishReturn(i + 1);
    const state = await memory();
    afterBack.push(state);
    const disposed = await observedDisposals();
    assert.notEqual(state.id, departed.id, 'Back mounts a different viewer');
    assert.deepEqual([state.geometries, state.textures], [baseline.geometries, baseline.textures], `Warmed return resources after Back ${i + 1}`);
    assert.equal(disposed.length, i + 1, `Observed disposal event for each departing lens: cycle ${i + 1}`);
    assert.equal(disposed[i].id, departed.id, 'Disposal belongs to the departing lens renderer');
    assert.equal(disposed[i].surviving, 0, 'No surviving lens-owned geometry or texture');
    console.log(`${label} Back ${i + 1}`, JSON.stringify({ state, disposed: disposed[i] }));
  }
  await writeFile(join(out, `stress-${label}.json`), JSON.stringify({ baseline, afterBack, disposed: await observedDisposals() }, null, 2) + '\n');
}

const archivePath = join(root, '.release/showcase-sources/zoom-lens-source.zip');
async function downloads(page) {
  await page.goto(stage.origin + showcase);
  await ready(page);
  const noticeHref = await controls(page).hud.getByRole('link', { name: 'Credits and license' }).getAttribute('href');
  assert.equal(new URL(noticeHref).origin, stage.origin);
  const notice = await page.request.get(noticeHref);
  assert(notice.ok());
  assert.match(await notice.text(), /Jonathan Zander/);
  await page.locator('#demo-tab-export').click();
  const manifests = JSON.parse(await readFile(join(dist, 'source/index.json'), 'utf8'));
  const meta = manifests.archives['zoom-lens'];
  await page.evaluate(() => {
    document.addEventListener('click', event => {
      const element = event.target;
      if (!(element instanceof HTMLAnchorElement) || !element.download.endsWith('-source.zip')) return;
      event.preventDefault(); // Record intended native URL; never transmit the release request.
      window.__lensNativeDownload = { url: element.href, filename: element.download };
    }, { capture: true });
  });
  await page.locator('#demo-export-source').click();
  await page.waitForFunction(() => window.__lensNativeDownload);
  assert.deepEqual(await page.evaluate(() => window.__lensNativeDownload), { url: meta.url, filename: meta.filename });
  const asset = {};
  for (const format of ['glb', 'gltf', 'obj', 'stl', 'ply', 'usdz']) {
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }),
      page.locator(`[data-export-format="${format}"]`).click()]);
    assert.equal(await download.failure(), null, `${format}: download completed`);
    const file = join(out, `assembly.${format}`);
    await download.saveAs(file);
    const bytes = await readFile(file);
    const report = await page.evaluate(() => window.__IMG2THREEJS_LAST_EXPORT_REPORT__);
    assert.equal(report.format, format);
    assert.equal(report.bytes, bytes.byteLength);
    assert(report.triangleCount >= 100000 && report.meshCount > 150, `${format}: nonempty validated assembly`);
    if (format === 'glb') assert.equal(bytes.subarray(0, 4).toString(), 'glTF');
    if (format === 'gltf') assert(JSON.parse(bytes).meshes.some(mesh => mesh.primitives.length > 0));
    if (format === 'obj') assert.match(bytes.toString('utf8'), /^f \d/m);
    if (format === 'stl') assert.equal(bytes.byteLength, 84 + bytes.readUInt32LE(80) * 50, 'Binary STL includes complete triangles');
    if (format === 'ply') assert.match(bytes.subarray(0, 1024).toString('utf8'), /element face [1-9]\d*/);
    if (format === 'usdz') assert(Object.entries(unzipSync(bytes)).some(([name, contents]) =>
      name.endsWith('.usda') && /faceVertexCounts\s*=\s*\[\s*\d/.test(strFromU8(contents))));
    asset[format] = { bytes: report.bytes, triangles: report.triangleCount, roundTrip: report.roundTripValidated, warnings: report.warnings };
  }
  await diagnostic(page);
  const glb = (await readFile(join(out, 'assembly.glb'))).toString('base64');
  const assembled = await page.evaluate(async ({ glb, negative }) => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { GLTFLoader } = await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js');
    const bytes = Uint8Array.from(atob(glb), ch => ch.charCodeAt(0));
    const roundTrip = await new GLTFLoader().parseAsync(bytes.buffer, '');
    roundTrip.scene.updateMatrixWorld(true);
    const ribs = roundTrip.scene.getObjectByName('Zoom-ribs');
    const children = ribs.children.filter(child => child.isMesh);
    if (negative === 'omit-rib') {
      if (ribs.isInstancedMesh) ribs.count--;
      else children.pop().removeFromParent();
    }
    const matrix = new T.Matrix4();
    const position = new T.Vector3();
    const points = [];
    if (ribs.isInstancedMesh) for (let i = 0; i < ribs.count; i++) {
      ribs.getMatrixAt(i, matrix);
      points.push(position.setFromMatrixPosition(matrix).applyMatrix4(ribs.matrixWorld).toArray());
    }
    else for (const child of ribs.children.filter(child => child.isMesh)) points.push(position.setFromMatrixPosition(child.matrixWorld).toArray());
    const box = new T.Box3().setFromObject(roundTrip.scene, true);
    return { bounds: [...box.min, ...box.max], points };
  }, { glb, negative });
  assert.equal(assembled.points.length, 48, 'Re-opened GLB must contain every physical zoom rib');
  assembled.bounds.forEach((b, i) => near(b, reference.bounds[i], .05, `GLB assembled bound ${i}`));
  for (const [i, [x, y]] of assembled.points.entries()) {
    near(Math.hypot(x, y), 33.94, .02, 'reopened GLB rib pitch');
    near(Math.cos(Math.atan2(y, x) - (5 + 360 * i / 48) * Math.PI / 180), 1, 1e-5, 'reopened GLB evenly distributed ribs');
  }
  await page.goto(dev.origin + showcase);
  await ready(page);
  await page.locator('#demo-tab-export').click();
  const [zip] = await Promise.all([page.waitForEvent('download'), page.locator('#demo-export-source').click()]);
  assert.equal(zip.suggestedFilename(), 'zoom-lens-source.zip');
  const staged = await readFile(archivePath);
  const live = await readFile(await zip.path());
  assert.deepEqual(live.subarray(0, 4), Buffer.from('504b0304', 'hex'));
  assert.equal(sha(live), sha(staged), 'Dev delivers the actual staged source archive');
  // Vite compares the build root with Rollup's real HTML id; normalize macOS's /var alias.
  const temporary = await mkdtemp(join(await realpath(tmpdir()), 'zoom-source-consumer-'));
  try {
    for (const [name, bytes] of Object.entries(unzipSync(staged))) {
      const file = resolve(temporary, name);
      assert(file.startsWith(`${temporary}/`));
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, bytes);
    }
    await symlink(join(root, 'node_modules'), join(temporary, 'node_modules'), 'dir');
    await viteBuild({ root: temporary, configFile: false, logLevel: 'warn' });
    const consumer = await startPagesServer(join(temporary, 'dist'));
    try {
      await page.goto(consumer.origin);
      const ui = controls(page);
      await ui.slider.waitFor();
      assert.equal(await ui.slider.inputValue(), '0');
      await ui.optics.click();
      assert.equal(await ui.slider.inputValue(), '1');
      const url = await ui.hud.getByRole('link', { name: 'Credits and license' }).getAttribute('href');
      assert(new URL(url).origin === consumer.origin);
      const credit = await page.request.get(url);
      assert.equal(credit.ok(), true);
      assert.match(await credit.text(), /Jonathan Zander/);
      await screenshot(page, 'source-consumer-optics');
    } finally { await consumer.close(); }
  } finally { await rm(temporary, { recursive: true, force: true }); }
  await writeFile(join(out, 'native-formats.json'), JSON.stringify({ formats: asset, assembled, source: meta }, null, 2));
  console.log(JSON.stringify({ asset, archive: meta.filename, bytes: meta.bytes, sha256: meta.sha256, nativeUrlIntercepted: true }));
}

const cases = {
  reference: captureReference, geometry, 'optics-geometry': opticsGeometry, reset: resetCase,
  fidelity, journey, regression, downloads, perf, stress,
};
await mkdir(out, { recursive: true });
try {
  stage = await startPagesServer(dist);
  const review = reviewCases({ origin: stage.origin, showcase, ready, controls, screenshot, orbit, renderedFrame,
    record: (name, data) => writeFile(join(out, `${name}.json`), JSON.stringify(data, null, 2) + '\n') });
  const allCases = { ...cases, ...review };
  assert(Object.hasOwn(allCases, opt.case), `Unknown case ${opt.case}`);
  if (['reference', 'geometry', 'optics-geometry', 'reset', 'fidelity', 'downloads'].includes(opt.case)) {
    dev = await setupDev({ pinRoute: opt.case === 'reference' });
  }
  browser = await launch({ headless: true });
  const variants = negative === 'hide-slider' || ['review-rotation', 'review-credits'].includes(opt.case) ? [mobile]
    : ['journey', 'regression', 'perf', 'stress'].includes(opt.case) && negative !== 'retained-geometry' ? [desktop, mobile] : [desktop];
  const failures = [];
  for (const variant of variants) {
    const { ctx, page, errors, label } = await context(variant);
    try {
      await exposedWebGL(page, stage.origin);
      await allCases[opt.case](page, label);
      assert.deepEqual(errors, [], 'No uncaught browser errors');
      console.log(`PASS ${opt.case} [${label}]`);
    } catch (error) {
      console.error('Failure URL:', page.url(), 'Uncaught page errors:', errors);
      if (opt.case !== 'perf' || negative) throw error;
      failures.push(error);
    } finally { await ctx.close(); }
  }
  if (failures.length) throw new AggregateError(failures, 'One or more required performance cases failed');
} finally {
  await browser?.close();
  await dev?.close();
  await stage?.close();
}
