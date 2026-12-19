import assert from 'node:assert/strict';

const portrait = { width: 390, height: 844 };
const landscape = { width: 844, height: 390 };
const skirt = 'Cap-seat-and-skirt';
const barrel = 'Rubber-substrate';
const nativeDistance = 182.3;

// Sample real vertices (including instances), not the inflated world AABB. Check
// ancestry explicitly: a visible mesh under a hidden group renders nothing.
async function projection(page) {
  return page.evaluate(({ skirt }) => {
    const { camera, controls, renderer, scene, selected, isolated } = window.__IMG2THREEJS_VIEWER__;
    const lens = scene.getObjectByName('VELUN-capped-zoom-lens');
    const cap = lens.getObjectByName('Removable-front-cap');
    const part = lens.getObjectByName(skirt);
    const vector = camera.position.clone();
    const instance = camera.matrix.clone();
    const limits = [Infinity, Infinity, -Infinity, -Infinity];
    const names = [];
    const { clientWidth: width, clientHeight: height } = renderer.domElement;
    let capMeshes = 0;
    lens.traverseVisible(mesh => {
      if (!mesh.isMesh || mesh.userData.isHighlight) return;
      names.push(mesh.name);
      for (let ancestor = mesh; ancestor; ancestor = ancestor.parent) {
        if (ancestor === cap) { capMeshes++; break; }
      }
      const position = mesh.geometry.attributes.position;
      for (let i = 0; i < (mesh.isInstancedMesh ? mesh.count : 1); i++) {
        if (mesh.isInstancedMesh) mesh.getMatrixAt(i, instance);
        for (let j = 0; j < position.count; j++) {
          vector.fromBufferAttribute(position, j);
          if (mesh.isInstancedMesh) vector.applyMatrix4(instance);
          vector.applyMatrix4(mesh.matrixWorld).project(camera);
          const x = (vector.x + 1) * width / 2, y = (1 - vector.y) * height / 2;
          limits[0] = Math.min(limits[0], x); limits[1] = Math.min(limits[1], y);
          limits[2] = Math.max(limits[2], x); limits[3] = Math.max(limits[3], y);
        }
      }
    });
    const chain = [];
    for (let node = part; node; node = node.parent) chain.push([node.name || node.type, node.visible]);
    return { canvas: [width, height], margins: [limits[0], limits[1], width - limits[2], height - limits[3]],
      cap: cap.position.toArray(), capMeshes, capPartChain: chain, names, selected: selected?.name ?? null, isolated,
      distance: camera.position.distanceTo(controls.target), position: camera.position.toArray(),
      direction: vector.copy(camera.position).sub(controls.target).normalize().toArray(),
      target: controls.target.toArray(), quaternion: camera.quaternion.toArray(), fov: camera.fov,
      clip: [camera.near, camera.far], viewOffset: camera.view?.enabled ?? false,
      matrix: camera.projectionMatrix.toArray(), orbitEnabled: controls.enabled,
      capScale: Array.from(cap.scale), lensScale: Array.from(lens.scale),
      hud: document.querySelectorAll('.zoom-lens-controls').length, prepHook: typeof lens.userData.prepareRender === 'function',
      mountHook: typeof lens.userData.mountViewerInteraction === 'function',
      background: scene.background?.getHex?.() ?? null };
  }, { skirt });
}

async function settle(page, frames = 12) {
  await page.evaluate(frames => new Promise(resolve => {
    const next = () => --frames ? requestAnimationFrame(next) : resolve();
    requestAnimationFrame(next);
  }), frames);
}

async function pinchOutwardView(page) {
  const box = await page.locator('#demo-canvas-mount canvas').boundingBox();
  const x = box.x + box.width * .62, y = box.y + box.height * .51;
  const session = await page.context().newCDPSession(page);
  const points = d => [{ x: x - d, y, id: 1 }, { x: x + d, y, id: 2 }];
  try {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(45) });
    for (let d = 42; d >= 27; d -= 3) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(d) });
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally { await session.detach(); }
}

async function pixels(page, frame) {
  return page.evaluate(async png => {
    const image = new Image();
    image.src = png;
    await image.decode();
    const { width, height } = image;
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    let edges = 0, alpha = 0;
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
      const i = (y * width + x) * 4;
      if (rgba[i + 3] > 128) alpha++;
      const edge = delta => Math.abs(rgba[i] - rgba[i + delta]) + Math.abs(rgba[i + 1] - rgba[i + delta + 1])
        + Math.abs(rgba[i + 2] - rgba[i + delta + 2]);
      if (Math.max(edge(4), edge(width * 4)) >= 42) edges++;
    }
    return { edges, alpha, width, height };
  }, frame);
}

function near(a, b, tolerance, label) {
  assert(Math.abs(a - b) <= tolerance, `${label}: expected ${b} ± ${tolerance}; got ${a}`);
}

function samePose(a, b, label) {
  near(a.distance, b.distance, .08, `${label} orbit distance`);
  for (const key of ['direction', 'target']) a[key].forEach((n, i) => near(n, b[key][i], .0005, `${label} ${key}[${i}]`));
}

export function reviewCases({ origin, showcase, ready, controls, screenshot, orbit, renderedFrame, record }) {
  return {
    async 'review-rotation'(page) {
      await page.goto(origin + showcase);
      await ready(page);
      const ui = controls(page);
      const states = {};
      const sample = async name => {
        await settle(page);
        const { names, ...state } = await projection(page);
        states[name] = { ...state, meshes: names.length };
        await screenshot(page, name);
      };
      const resize = async size => {
        await page.setViewportSize(size);
        assert.deepEqual(page.viewportSize(), size);
        await page.waitForFunction(({ width, height }) => innerWidth === width && innerHeight === height, size);
      };
      const roundTrip = async name => {
        await sample(`${name}-portrait`);
        await resize(landscape);
        await sample(`${name}-landscape`);
        await resize(portrait);
        await sample(`${name}-return`);
      };
      await sample('fresh-portrait');
      await ui.fixed.tap();
      await roundTrip('fixed');
      await ui.optics.tap();
      await ui.reset.tap();
      await roundTrip('reset');
      await orbit(page, true);
      await pinchOutwardView(page);
      await settle(page, 72);
      await roundTrip('user');
      await resize(landscape);
      await page.reload();
      await ready(page);
      await sample('fresh-landscape');
      await resize(portrait);
      await sample('fresh-rotated-portrait');
      await record('rotation', states);
      const failures = [];
      const check = assertion => { try { assertion(); } catch (error) { failures.push(error.message); } };
      for (const [name, state] of Object.entries(states)) check(() => {
        assert(state.capMeshes > 1 && state.meshes > 150, `${name}: includes the fully seated cap and barrel`);
        assert(state.margins.every(margin => margin >= 8), `${name}: full lens has ≥8 px canvas margins; got ${state.margins}`);
      });
      for (const name of ['fixed', 'reset', 'user']) {
        check(() => samePose(states[`${name}-portrait`], states[`${name}-landscape`], `${name} portrait to landscape`));
        check(() => samePose(states[`${name}-portrait`], states[`${name}-return`], `${name} portrait return`));
      }
      check(() => samePose(states['fresh-portrait'], states['fresh-landscape'], 'Fresh mounts'));
      check(() => samePose(states['fresh-landscape'], states['fresh-rotated-portrait'], 'Fresh landscape to portrait'));
      check(() => assert(states['user-portrait'].distance > nativeDistance + 5, 'Real pinch changes radius before rotation'));
      check(() => assert(Math.hypot(...states['user-portrait'].direction.map((n, i) => n - states['fixed-portrait'].direction[i])) > .1,
        'Real orbit changes direction before rotation'));
      assert.deepEqual(failures, [], 'Settled Fixed resize preserves all geometry and user pose');
    },

    async 'review-credits'(page) {
      await page.setViewportSize(landscape);
      await page.goto(origin + showcase);
      await ready(page);
      const credits = controls(page).hud.getByRole('link', { name: 'Credits and license' });
      const hit = await credits.evaluate(el => {
        const b = el.getBoundingClientRect();
        const x = b.left + b.width / 2, y = b.top + b.height / 2;
        const target = document.elementFromPoint(x, y);
        const hint = document.querySelector('#demo-hint');
        const hintBox = hint.getBoundingClientRect();
        return { x, y, w: b.width, h: b.height, hitsLink: el.contains(target), actual: target?.className,
          touch: matchMedia('(pointer: coarse)').matches, hint: [hintBox.x, hintBox.y, hintBox.width, hintBox.height],
          hintVisible: getComputedStyle(hint).visibility === 'visible' && getComputedStyle(hint).opacity === '1' };
      });
      await screenshot(page, 'credits-landscape');
      const trustedClick = credits.evaluate(el => new Promise(resolve => {
        const timeout = setTimeout(() => resolve(false), 500);
        el.addEventListener('click', e => { clearTimeout(timeout); resolve(e.isTrusted); }, { once: true });
      }));
      await page.touchscreen.tap(hit.x, hit.y);
      const clicked = await trustedClick;
      const href = await credits.getAttribute('href');
      assert.equal(new URL(href).origin, origin);
      const response = await page.request.get(href);
      assert(response.ok());
      assert.match(await response.text(), /Jonathan Zander/);
      await record('credits', { ...hit, clicked });
      assert(hit.touch && hit.hitsLink && clicked, `Touch center must activate Credits, not ${hit.actual}`);
      assert(hit.hintVisible && hit.hint[2] > 0 && hit.hint[3] > 0, 'The touch hint remains visible');
    },

    async 'review-capture'(page) {
      await page.setViewportSize({ width: 840, height: 735 });
      const states = {};
      for (const [name, route, side, mask] of [
        ['query', `${showcase}?capture=1&mask=1`, 1, true],
        ['hash', '/?mask=1#/demo/zoom-lens?capture=1', 1, true],
        ['back', '/?back=1#/demo/zoom-lens?capture=1', -1, false],
      ]) {
        const response = await page.goto(origin + route);
        assert(response.ok());
        await ready(page);
        const initial = await projection(page);
        await screenshot(page, `${name}-ready`);
        await settle(page);
        const later = await projection(page);
        const rendered = await pixels(page, await renderedFrame(page));
        await screenshot(page, `${name}-later`);
        states[name] = { initial, later, side, mask, rendered };
      }
      await record('capture', states);
      const failures = [];
      for (const [name, { initial, later, side, mask, rendered }] of Object.entries(states)) {
        for (const [frame, s] of [['ready', initial], ['later', later]]) {
          try {
            assert.deepEqual([s.hud, s.prepHook, s.mountHook, s.orbitEnabled, s.viewOffset], [0, false, false, false, false],
              `${name}/${frame} no lens HUD, interaction hooks or projection override`);
            near(s.fov, 20, 1e-5, `${name}/${frame} host vertical FOV`);
            const depth = 81.5, halfXY = 34.8232;
            const distance = (halfXY / Math.tan(Math.PI / 18)) * Math.max(1, s.canvas[1] / s.canvas[0]) * 1.12 + depth / 2;
            near(s.target[0], 0, .01, `${name}/${frame} center X`);
            near(s.target[1], 0, .01, `${name}/${frame} center Y`);
            near(s.target[2], -.02, .01, `${name}/${frame} center Z`);
            near(s.distance, distance, .08, `${name}/${frame} host camera distance`);
            near(s.position[2] - s.target[2], side * distance, .08, `${name}/${frame} camera side`);
            near(s.clip[0], Math.max(.01, distance - depth), .2, `${name}/${frame} near plane`);
            near(s.clip[1], distance + depth * 4, .2, `${name}/${frame} far plane`);
            assert(s.margins.every(margin => margin >= 8) && s.capMeshes > 1, `${name}/${frame} full closed model is in frame`);
            assert.equal(s.background, mask ? null : 0xffffff, `${name}/${frame} host background`);
          } catch (error) { failures.push(error.message); }
        }
        assert.deepEqual(later.matrix, initial.matrix, `${name} projection stays pinned after readiness`);
        assert(rendered.edges > 1000 && rendered.alpha > 10000, `${name} has nonblank rendered geometry`);
        if (mask) assert(rendered.alpha < rendered.width * rendered.height * .8, `${name} keeps mask alpha outside lens`);
      }
      assert.deepEqual(failures, [], 'Supported capture modes retain the host projection at ready and subsequent frames');
    },

    async 'review-isolation'(page) {
      await page.goto(origin + showcase);
      await ready(page);
      const ui = controls(page);
      const states = {};
      const sample = async (name, frames = 12) => {
        await settle(page, frames);
        states[name] = { ...await projection(page), pixels: await pixels(page, await renderedFrame(page)),
          detail: await ui.slider.inputValue() };
        await screenshot(page, name);
      };
      const choose = name => page.locator(`button.part-item[data-part="${name}"]`).click();
      const isolate = () => page.getByRole('button', { name: 'Isolate', exact: true }).click();
      const showAll = async ({ distance, target }) => {
        await page.getByRole('button', { name: 'Show all', exact: true }).click();
        // The host snaps out of its ease within 1e-3 of the saved pose. Sample
        // that pose rather than assuming successive returns have no residual.
        await page.waitForFunction(({ distance, target }) => {
          const { camera, controls } = window.__IMG2THREEJS_VIEWER__;
          return Math.abs(camera.position.distanceTo(controls.target) - distance) < .0011 &&
            Math.hypot(controls.target.x - target[0], controls.target.y - target[1], controls.target.z - target[2]) < .0011;
        }, { distance, target });
        await settle(page, 2);
      };
      await sample('closed');
      await ui.optics.click();
      await page.locator('#demo-tab-parts').click();
      await choose(skirt);
      await sample('cap-selected');
      await isolate();
      await sample('cap-isolated', 100);
      await showAll(states['cap-selected']);
      await sample('optics-restored');
      await choose(barrel);
      await isolate();
      await sample('barrel-isolated', 100);
      await showAll(states['optics-restored']);
      await ui.slider.press('Home');
      await ui.slider.press('End');
      await choose(skirt);
      const manualHome = await projection(page);
      await isolate();
      await sample('manual-cap-isolated', 100);
      await showAll(manualHome);
      await sample('manual-cap-restored');
      await ui.reset.click();
      await sample('reset-after-isolation');
      await ui.fixed.click();
      await sample('return-fixed');
      await record('isolation', states);
      for (const name of ['cap-isolated', 'manual-cap-isolated']) {
        const s = states[name];
        assert(s.selected === skirt && s.isolated, `${name} selected actual Parts entry and Isolate`);
        assert.deepEqual(s.names, [skirt], `${name}: the selected cap skirt must render through its ancestors`);
        assert(s.capPartChain.every(([, visible]) => visible) && s.pixels.edges > 500, `${name}: visible ancestors and nonblank camera output`);
        assert.deepEqual(s.cap, [0, 62, 19], `${name} keeps the lifted position`);
        assert.equal(s.detail, '1', `${name} leaves detail untouched`);
      }
      assert.equal(states['cap-selected'].capMeshes, 0, 'Selecting without Isolate keeps the cap clear');
      assert.equal(states['optics-restored'].capMeshes, 0, 'Show all restores hidden lifted cap');
      assert.equal(states['optics-restored'].detail, '1');
      assert(states['optics-restored'].names.length > 100 && states['optics-restored'].pixels.edges > 500);
      assert.deepEqual(states['barrel-isolated'].names, [barrel], 'Normal part isolation is unchanged');
      assert.equal(states['manual-cap-restored'].capMeshes, 0, 'Show all restores manual lift visibility too');
      assert.equal(states['manual-cap-restored'].detail, '1');
      for (const name of ['reset-after-isolation', 'return-fixed']) {
        const s = states[name];
        assert.deepEqual(s.cap, [0, 0, 0]);
        assert.equal(s.detail, '0');
        assert.equal(s.isolated, false, `${name} restores the full assembly`);
        assert.deepEqual(s.names, states.closed.names);
        samePose(s, states.closed, name);
      }
      for (const s of Object.values(states)) assert.deepEqual([s.lensScale, s.capScale], [[1, 1, 1], [1, 1, 1]], 'Native scale is preserved');
    },
  };
}
