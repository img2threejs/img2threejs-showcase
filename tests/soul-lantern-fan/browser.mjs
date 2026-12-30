// Use an installed CloakBrowser package or set CLOAK_MODULE to its ESM entry.
// EVIDENCE can be set to a directory for browser screenshots.
// FAN_VIEWPORT can limit the framing sweep to one named size, e.g. 568x320.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startPagesServer } from '../share/pages-server.mjs';

const attacks = [
  ['awakening', 'Lantern Awakening'], ['cuts', 'Crimson Cuts'], ['cyclone', 'Soul Cyclone'],
  ['judgment', 'Nine Souls Judgment'], ['lilies', 'Field of the Dead Lilies'],
  ['phantoms', 'Nine Moon Phantoms'], ['seal', 'Seal of the Hundred Talismans'],
];
const root = process.env.DIST ?? fileURLToPath(new URL('../../public/', import.meta.url));
let server, browser;

before(async () => {
  const { launch } = await import(process.env.CLOAK_MODULE ? pathToFileURL(path.resolve(process.env.CLOAK_MODULE)).href : 'cloakbrowser');
  browser = await launch({
    headless: true, humanize: false, geoip: false,
    args: ['--enable-gpu', '--enable-webgl', '--ignore-gpu-blocklist', '--autoplay-policy=user-gesture-required',
      ...(process.platform === 'darwin' ? ['--use-angle=metal'] : ['--enable-unsafe-swiftshader'])],
  });
  server = await startPagesServer(root);
});
after(async () => { await browser?.close(); await server?.close(); });

async function visit(phone, run) {
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 720 },
    hasTouch: phone, isMobile: phone, deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const errors = [], requests = [], misses = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('response', (response) => { if (response.status() >= 400) misses.push(response.url()); });
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  let release;
  const hold = new Promise((resolve) => { release = resolve; });
  await page.route('**/viewer.js*', (route) => hold.then(() => route.continue()));
  await page.addInitScript(() => {
    window.packWorkers = [];
    window.Worker = class extends Worker {
      constructor(url, options) {
        super(url, options);
        this.pack = { keys: [], closed: false };
        if (String(url).startsWith('blob:')) window.packWorkers.push(this.pack);
      }
      postMessage(message, ...args) {
        this.pack.keys.push(message[1].key.split('.')[0]);
        super.postMessage(message, ...args);
      }
      terminate() {
        this.pack.closed = true;
        super.terminate();
      }
    };
  });
  try {
    await page.goto(`${server.origin}/soul-lantern-fan/`, { waitUntil: 'commit' });
    await page.getByRole('status').filter({ hasText: 'Loading Nine Soul Lanterns in 3D' }).waitFor();
    const still = page.locator('#loading-still[src]');
    await still.evaluate((image) => image.decode());
    assert.equal(await still.isVisible(), true);
    assert.equal(await still.getAttribute('src'), `assets/still-${phone ? 'tall' : 'wide'}.webp`);
    assert.equal(await page.evaluate(() => typeof window.__fan), 'undefined');
    assert.equal(await page.getByRole('button', { name: 'Sound' }).getAttribute('aria-pressed'), 'false');
    const early = page.getByRole('button', { name: 'Lantern Awakening', exact: true });
    if (phone) {
      await early.tap();
      await early.getByText('Loading…').waitFor();
      assert.equal(await early.getAttribute('aria-busy'), 'true');
      assert.equal(await page.evaluate(() => window.__wish), 'awakening');
      await page.evaluate(() => {
        let activations = 0, last = 0, resets = 0;
        function count() {
          const ui = window.__fan?.ui;
          const t = ui?.attack?.id === 'awakening' ? ui.T : 0;
          if (t && !last) activations++;
          if (t && last > t) resets++;
          last = t;
          window.earlyAttack = { activations, resets };
          requestAnimationFrame(count);
        }
        requestAnimationFrame(count);
      });
    }
    release();
    await page.waitForFunction(() => window.__fan?.status.view === 'ready');
    await still.waitFor({ state: 'hidden' });
    if (phone) {
      await started(page, 'awakening');
      await page.waitForFunction(() => window.__fan.ui.T > .7);
      assert.deepEqual(await page.evaluate(() => window.earlyAttack), { activations: 1, resets: 0 });
      assert.equal(await page.evaluate(() => window.__wish), undefined);
      await page.getByRole('button', { name: 'Reset view' }).tap();
    }
    await page.waitForFunction(() => window.__fan.log.foxLoaded && window.__fan.log.fanFine, null, { timeout: 60_000 });
    assert.deepEqual(await page.evaluate(() => window.packWorkers.map(({ keys, closed }) => ({ keys: [...new Set(keys)], closed }))),
      [{ keys: ['fan'], closed: true }, { keys: ['fox'], closed: true }], 'each pack has a separate Blob Worker, closed on completion');
    if (process.env.EVIDENCE) await page.screenshot({ path: path.join(process.env.EVIDENCE, phone ? 'fan-phone.png' : 'fan-desktop.png') });
    await run(page);
    assert.deepEqual(errors, []);
    assert.deepEqual(misses, []);
    const tier = phone ? 'phone' : 'desktop';
    const expectedPacks = [`fan-${tier}`, `fox-${phone ? 'phone' : 'page'}`];
    assert.deepEqual(requests.filter((url) => url.endsWith('.pack')).sort(),
      expectedPacks.map((part) => `/soul-lantern-fan/assets/${part}.pack`), 'matching preload is reused and the other tier is not fetched');
  } finally { release(); await context.close(); }
}

const started = (page, id) => page.waitForFunction((name) => window.__fan?.ui?.attack?.id === name && window.__fan.ui.T > 0, id);

test('cached HTML works with the new showcase shell and viewer on a phone', { timeout: 90_000 }, async () => {
  const oldHtml = execFileSync('git', ['show', 'd22ab4e91eae18ce471f0568a88924641a4547ba:public/soul-lantern-fan/index.html'], {
    cwd: fileURLToPath(new URL('../../', import.meta.url)), encoding: 'utf8',
  });
  assert.doesNotMatch(oldHtml, /startup\.js/);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    const requests = [];
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    await page.route('**/soul-lantern-fan/', (route) => route.fulfill({ contentType: 'text/html', body: oldHtml }));
    await page.goto(`${server.origin}/soul-lantern-fan/`, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__fan?.log.foxLoaded, null, { timeout: 60_000 });
    await page.getByRole('button', { name: 'Crimson Cuts', exact: true }).tap();
    await started(page, 'cuts');
    assert.equal(await page.getByRole('button', { name: 'Sound' }).getAttribute('aria-pressed'), 'false');
    assert.equal(await page.evaluate(() => window.__fan.sound.ctx), null);
    assert.deepEqual(requests.filter((request) => request.endsWith('.pack')).map((request) => path.basename(request)).sort(),
      ['fan-phone.pack', 'fox-phone.pack']);
    assert.equal(requests.some((request) => /\.m4a$/.test(request)), false);
  } finally { await context.close(); }
});

test('with JavaScript off the phone notice is clear of Credits and inert controls are hidden', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto(`${server.origin}/soul-lantern-fan/`);
    assert.equal(await page.locator('#attacks').isVisible(), false);
    assert.equal(await page.locator('#transport').isVisible(), false);
    const notice = await page.locator('#viewer-state noscript p').boundingBox();
    const credits = await page.getByRole('link', { name: 'Credits' }).boundingBox();
    assert.ok(notice && credits && notice.y + notice.height <= credits.y, 'notice is completely above Credits');
  } finally { await context.close(); }
});

test('first phone visit downloads only the phone packs; seven taps animate without starting sound', { timeout: 90_000 }, () => visit(true, async (page) => {
  const sound = page.getByRole('button', { name: 'Sound' });
  assert.equal(await sound.getAttribute('aria-pressed'), 'false');
  for (const [id, name] of attacks) {
    const button = page.getByRole('button', { name, exact: true });
    await button.tap();
    await started(page, id);
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => window.__fan.sound.ctx === null), true, id);
  }
  await sound.tap();
  await page.waitForFunction(() => window.__fan.sound.key === 'seal' && window.__fan.sound.ctx.state === 'running');
  assert.equal(await sound.getAttribute('aria-pressed'), 'true');
  await sound.tap();
  await page.waitForFunction(() => window.__fan.sound.level === 0 && window.__fan.sound.key === null);
}));

test('during loading, Turn the fan, 0 and Escape take back a press; fold and mute carry into the scene', { timeout: 85_000 }, async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  let release;
  const hold = new Promise((resolve) => { release = resolve; });
  try {
    const page = await context.newPage();
    const audio = [];
    page.on('request', (request) => { if (request.url().endsWith('.m4a')) audio.push(request.url()); });
    await page.route('**/viewer.js*', (route) => hold.then(() => route.continue()));
    await page.goto(`${server.origin}/soul-lantern-fan/`, { waitUntil: 'commit' });
    const sound = page.getByRole('button', { name: 'Sound' });
    const cuts = page.getByRole('button', { name: 'Crimson Cuts', exact: true });
    await page.locator('#loading-still[src]').evaluate((image) => image.decode());
    for (const cancel of [
      () => page.getByRole('button', { name: 'Turn the fan', exact: true }).tap(),
      () => page.keyboard.press('0'), () => page.keyboard.press('Escape'),
    ]) {
      await cuts.tap();
      assert.equal(await cuts.getAttribute('aria-busy'), 'true');
      await cancel();
      assert.equal(await cuts.getAttribute('aria-busy'), null);
      assert.equal(await page.evaluate(() => window.__wish), undefined);
    }
    const fold = page.getByRole('slider', { name: 'Fold the fan' });
    await fold.press('Home');
    assert.equal(await fold.inputValue(), '0');
    assert.equal(await fold.getAttribute('aria-valuetext'), 'Closed');
    assert.equal(await sound.getAttribute('aria-pressed'), 'false');
    await sound.tap();
    assert.equal(await sound.getAttribute('aria-pressed'), 'true');
    await sound.tap();
    assert.equal(await sound.getAttribute('aria-pressed'), 'false');
    assert.deepEqual(audio, []);
    release();
    await page.waitForFunction(() => window.__fan?.status.view === 'ready', null, { timeout: 60_000 });
    await page.getByRole('button', { name: 'Reset view', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.__fan.fan.S.ribs[0].f), 0);
    assert.equal(await page.evaluate(() => window.__fan.ui.attack), null);
    assert.equal(await cuts.getAttribute('aria-pressed'), 'false');
    assert.equal(await page.evaluate(() => window.__fan.sound.ctx), null);
    assert.deepEqual(audio, []);
  } finally { release(); await context.close(); }
});

test('an undecodable packed texture is repainted with a visitor-facing loading message', { timeout: 85_000 }, async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      const decode = window.createImageBitmap;
      let rejected = false;
      window.createImageBitmap = (image, ...args) => {
        if (!rejected && image.type === 'image/avif') {
          rejected = true;
          return Promise.reject(new Error('AVIF unavailable in this test'));
        }
        return decode(image, ...args);
      };
      document.addEventListener('fan-status', (event) => {
        if (event.detail.step === 'paint' && event.detail.view === 'loading') {
          queueMicrotask(() => { window.paintNotice = document.querySelector('#viewer-status').textContent; });
        }
      });
    });
    await page.goto(`${server.origin}/soul-lantern-fan/`, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__fan?.status.view === 'ready', null, { timeout: 60_000 });
    assert.match(await page.evaluate(() => window.paintNotice), /can’t read the fan’s textures.*painting them instead/);
    await page.getByRole('button', { name: 'Crimson Cuts', exact: true }).tap();
    await started(page, 'cuts');
  } finally { await context.close(); }
});

test('desktop number keys select attacks; pause, resume, replay and reset work', { timeout: 90_000 }, () => visit(false, async (page) => {
  for (const [index, [id]] of attacks.entries()) {
    await page.keyboard.press(String(index + 1));
    await started(page, id);
  }
  await page.keyboard.press('Space');
  const paused = await page.evaluate(() => window.__fan.ui.T);
  await page.waitForFunction(() => !window.__fan.ui.play);
  assert.equal(await page.getByRole('button', { name: 'Play', exact: true }).isVisible(), true);
  await page.keyboard.press('Space');
  await page.waitForFunction((at) => window.__fan.ui.T > at + 0.4, paused);
  await page.keyboard.press('0');
  await page.waitForFunction(() => window.__fan.ui.attack === null);
  await page.getByRole('button', { name: 'Replay', exact: true }).click();
  await started(page, 'seal');
  await page.getByRole('button', { name: 'Reset view' }).click();
  await page.waitForFunction(() => window.__fan.ui.attack === null);
}));

test('Awakening lights one lantern, then all nine in the rendered scene', { timeout: 90_000 }, () => visit(false, async (page) => {
  await page.getByRole('button', { name: 'Lantern Awakening', exact: true }).click();
  await started(page, 'awakening');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const stages = await page.evaluate(async () => {
    const { player, stage, ui } = window.__fan;
    const samples = [];
    for (const time of [.55, 1.14, 3.9]) {
      player.jump(ui.attack, time);
      player.step(0);
      const picture = document.querySelector('#c').toDataURL();
      const flames = stage.scene.getObjectByName('souls');
      const camera = stage.camera;
      const matrix = flames.matrixWorld.clone();
      const points = [...flames.geometry.attributes.lit.array].map((lit, i) => {
        flames.getMatrixAt(i, matrix);
        matrix.premultiply(flames.matrixWorld);
        const point = camera.position.clone().setFromMatrixPosition(matrix);
        const radius = .09 / point.distanceTo(camera.position);
        point.project(camera);
        return { lit, x: .5 + point.x / 2, y: .5 - point.y / 2, radius };
      });
      const image = new Image();
      image.src = picture;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      for (const point of points) {
        const r = Math.max(2, Math.round(point.radius * canvas.height));
        const x = Math.round(point.x * canvas.width), y = Math.round(point.y * canvas.height);
        if (x < r || y < r || x + r >= canvas.width || y + r >= canvas.height) continue;
        const pixels = ctx.getImageData(x - r, y - r, 2 * r, 2 * r).data;
        let blue = 0;
        for (let i = 2; i < pixels.length; i += 4) blue += pixels[i];
        point.blue = Math.round(blue / (pixels.length / 4));
      }
      samples.push(points);
    }
    return samples;
  });
  const [before, first, all] = stages;
  const lit = (points) => points.filter(({ lit }) => lit > .05);
  const i = first.findIndex(({ lit }) => lit > .05);
  assert.deepEqual(stages.map((points) => lit(points).length), [0, 1, 9]);
  assert.ok(first[i].blue > 4 * before[i].blue, `first flame: ${before[i].blue} → ${first[i].blue} blue`);
  assert.ok(all.filter(({ blue }) => blue > 45).length >= 7, 'at least seven flames are in frame and bright when all nine burn');
}));

test('loading and every attack fit the real showcase controls on desktop, tablet, and phone', { timeout: 480_000 }, async () => {
  const framingFailures = [];
  const sizes = [[1920, 1080], [1440, 900], [1280, 720], [768, 1024], [390, 844], [320, 568], [568, 320], [600, 360], [844, 390]];
  const only = process.env.FAN_VIEWPORT;
  const selected = only ? sizes.filter((size) => size.join('x') === only) : sizes;
  assert.ok(selected.length, `Unknown framing viewport: ${only}`);
  for (const [width, height] of selected) {
    const phone = width <= 768 || height < 600;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone });
    try {
      const page = await context.newPage();
      const errors = [], misses = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      page.on('response', (response) => { if (response.status() >= 400) misses.push(response.url()); });
      let release;
      const hold = new Promise((resolve) => { release = resolve; });
      await page.route('**/viewer.js*', (route) => hold.then(() => route.continue()));
      await page.goto(`${server.origin}/soul-lantern-fan/`, { waitUntil: 'commit' });
      const rail = page.getByRole('group', { name: 'Attacks' });
      const still = page.locator('#loading-still[src]');
      try {
        await still.evaluate((image) => image.decode());
        assert.equal(await still.isVisible(), true);
        const notice = await page.locator('#viewer-status').boundingBox();
        const credits = await page.getByRole('link', { name: 'Credits' }).boundingBox();
        assert.ok(notice.y + notice.height <= credits.y || credits.y + credits.height <= notice.y ||
          notice.x + notice.width <= credits.x || credits.x + credits.width <= notice.x, `${width}x${height}: loading status overlaps Credits`);
        if (process.env.EVIDENCE) await page.screenshot({ path: path.join(process.env.EVIDENCE, `loading-${width}x${height}.png`) });
      } finally { release(); }
      try {
        await page.waitForFunction(() => window.__fan?.log.foxLoaded && window.__fan.log.fanFine, null, { timeout: 60_000 });
      } catch (error) {
        const viewer = await page.evaluate(() => ({ status: window.__fan?.status, log: window.__fan?.log }));
        throw new Error(`${width}x${height}: ${JSON.stringify({ viewer, errors, misses })}`, { cause: error });
      }
      await still.waitFor({ state: 'hidden' });
      const reset = page.getByRole('button', { name: 'Reset view' });
      const press = (button) => phone ? button.tap() : button.click();
      for (const [id, name] of [[null, 'Rest'], ...attacks]) {
        if (id) {
          const button = rail.getByRole('button', { name, exact: true });
          await press(button);
          await started(page, id);
          assert.equal(await button.getAttribute('aria-pressed'), 'true');
          await press(page.getByRole('button', { name: 'Pause', exact: true }));
        }
        const frames = await page.evaluate((id) => {
          const fan = window.__fan, { player, stage: { camera } } = fan;
          const attack = fan.ui.attack;
          const rail = document.getElementById('attacks').getBoundingClientRect();
          const side = rail.width < innerWidth * .6 && rail.left > innerWidth / 2;
          const above = (rail.top - 8) / innerHeight;
          const expectedHeight = !side && above < .8 ? Math.max(.3, above) * innerHeight : innerHeight;
          const point = new fan.THREE.Vector3();
          const failures = [];
          const behindControls = (x, y) => x >= rail.left && x <= rail.right && y >= rail.top && y <= rail.bottom;
          const onScreen = () => Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && Math.abs(point.z) < 1;
          const blocked = () => behindControls((1 + point.x) / 2 * innerWidth, (1 - point.y) / 2 * innerHeight);
          const frameHeight = camera.view?.enabled ? camera.view.fullHeight : null;
          const end = attack ? fan.length(attack) : .1;
          const foxFrames = [];
          let samples = 0;
          for (let t = 0; t < end; t += .25) {
            player.jump(attack, t);
            player.step(0);
            samples++;
            if (id) point.set(0, .75, 0).applyMatrix4(fan.poseOf(id, t).m);
            else point.set(0, .75, 0);
            point.project(camera);
            const close = id && fan.closeOf(id, t);
            if (!close && onScreen() && blocked()) failures.push(`${t.toFixed(2)} fan behind controls`);
            const fox = id && fan.foxPose(id, t);
            if (fox?.form > .5 && fox.pass < .3) {
              const { headAt, face } = fan.spirit();
              const facePoints = face.map((anchor) => {
                point.copy(anchor).project(camera);
                return { visible: onScreen(), blocked: onScreen() && blocked() };
              });
              // Profile close-ups can deliberately crop one eye. The button rail must not cover the face,
              // and the bite can take every landmark past the camera only after it reaches the viewer.
              const covered = facePoints.filter((anchor) => anchor.blocked).length;
              const visible = facePoints.filter((anchor) => anchor.visible).length;
              // In this close-up the approaching head meets the tablet rail.
              // At 568×320 only its muzzle (the last landmark) crosses the rail.
              const approach = id === 'judgment' && t === 8;
              const tablet = innerWidth === 768 && innerHeight === 1024;
              const shortLandscapeMuzzle = innerWidth === 568 && innerHeight === 320 && facePoints.at(-1).blocked;
              const allowed = approach && (tablet || shortLandscapeMuzzle) ? 1 : 0;
              if (covered > allowed) failures.push(`${t.toFixed(2)} spirit face behind controls (${covered}/3)`);
              if (camera.position.distanceTo(headAt) > 5 && visible < (close ? 2 : 3)) {
                failures.push(`${t.toFixed(2)} spirit face clipped (${visible}/3 visible)`);
              }
              if (!close && camera.position.distanceTo(headAt) > 5 && visible === 3) foxFrames.push(t);
            }
          }
          if (attack) {
            player.jump(attack, foxFrames[Math.floor(foxFrames.length / 2)] ?? end * .43);
            player.step(0);
          }
          let rest = null;
          if (side && !id) {
            // Project the open silk rim and all nine lanterns in the camera that actually drew the rest pose.
            let left = 1, right = -1;
            const include = () => {
              point.project(camera);
              left = Math.min(left, point.x);
              right = Math.max(right, point.x);
            };
            for (let i = 0; i <= 128; i++) {
              fan.fan.edgePoint(i / 128, point);
              include();
            }
            for (let i = 0; i < 9; i++) {
              fan.fan.flameWorld(i, point);
              include();
            }
            point.set(0, .75, 0).project(camera);
            rest = { width: (right - left) / 2, middle: (1 - point.y) / 2, left, right };
          }
          return { expectedHeight, frameHeight, rest, samples, foxFrames: foxFrames.length, failures };
        }, id);
        const label = `${width}x${height} ${name}`;
        const expectedFrame = frames.expectedHeight;
        assert.ok(Math.abs(frames.frameHeight - expectedFrame) < 1, `${label}: camera frame ${frames.frameHeight}px vs ${expectedFrame}px`);
        framingFailures.push(...frames.failures.map((failure) => `${label}: ${failure}`));
        if (frames.rest) {
          const { width: span, middle, left, right } = frames.rest;
          const metrics = `span ${(span * 100).toFixed(1)}%, middle ${(middle * 100).toFixed(1)}% down`;
          console.log(`${label}: ${metrics}`);
          assert.ok(span >= .55 && left > -1 && right < 1, `${label}: expected an unclipped fan at least 55% wide; ${metrics}`);
          assert.ok(middle >= .35 && middle <= .60, `${label}: expected center 35–60% down; ${metrics}`);
        }
        if (id === 'judgment') assert.ok(frames.foxFrames > 0, `${label}: sampled the formed spirit head before it swallows the camera`);
        console.log(`${label}: ${frames.samples} samples, ${frames.foxFrames} visible spirit-head samples`);
        if (process.env.EVIDENCE) {
          await page.screenshot({ path: path.join(process.env.EVIDENCE, `final-${width}x${height}-${id ?? 'rest'}.png`) });
          if (id && frames.failures.length) {
            const time = Number.parseFloat(frames.failures[0]);
            await page.evaluate((at) => {
              const { ui, player } = window.__fan;
              player.jump(ui.attack, at);
              player.step(0);
            }, time);
            await page.screenshot({ path: path.join(process.env.EVIDENCE, `framing-failure-${width}x${height}-${id}-${time}.png`) });
          }
        }
        if (id) await press(reset);
      }
      if (height <= 568) assert.ok(await rail.evaluate((element) => element.scrollLeft) > 0, 'the last attack is reachable by scrolling');
      assert.deepEqual(errors, [], `${width}x${height}`);
      assert.deepEqual(misses, [], `${width}x${height}: missing resources`);
    } finally { await context.close(); }
  }
  assert.deepEqual(framingFailures, [], 'no subject is covered by the attack controls');
});

test('a queued Judgment shows loading; its missing mix does not silence another attack', { timeout: 45_000 }, async () => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
  });
  let releaseFox;
  const fox = new Promise((resolve) => { releaseFox = resolve; });
  try {
    const page = await context.newPage();
    await page.route('**/assets/fox-phone.pack', (route) => fox.then(() => route.continue()));
    await page.route('**/sounds/judgment.m4a', (route) => route.abort());
    await page.goto(`${server.origin}/soul-lantern-fan/`, { waitUntil: 'domcontentloaded' });
    const judgment = page.getByRole('button', { name: 'Nine Souls Judgment', exact: true });
    await judgment.tap();
    await judgment.getByText('Loading…', { exact: true }).waitFor();
    assert.equal(await judgment.getAttribute('aria-busy'), 'true');
    assert.equal(await judgment.getAttribute('aria-pressed'), 'false');
    await page.waitForFunction(() => window.__fan?.status.view === 'ready');
    await page.getByRole('button', { name: 'Sound' }).tap();
    releaseFox();
    await started(page, 'judgment');
    await judgment.getByText('Loading…', { exact: true }).waitFor({ state: 'hidden' });
    const missing = page.getByText('Sound is unavailable for this attack.', { exact: true });
    await missing.waitFor();
    assert.equal(await page.evaluate(() => window.__fan.status.sound), 'missing');

    await page.getByRole('button', { name: 'Lantern Awakening', exact: true }).tap();
    await started(page, 'awakening');
    await missing.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => window.__fan.status.sound === 'ready' && window.__fan.sound.key === 'awakening');
  } finally { releaseFox(); await context.close(); }
});

test('if the spirit head fails to build, Judgment says unavailable and the other controls still work', { timeout: 75_000 }, async () => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true,
  });
  let releaseFox;
  const fox = new Promise((resolve) => { releaseFox = resolve; });
  try {
    const page = await context.newPage();
    await page.route('**/assets/fox-phone.pack', (route) => fox.then(() => route.fulfill({ status: 404 })));
    await page.goto(`${server.origin}/soul-lantern-fan/`, { waitUntil: 'domcontentloaded' });
    const judgment = page.getByRole('button', { name: 'Nine Souls Judgment', exact: true });
    await judgment.tap();
    await judgment.getByText('Loading…', { exact: true }).waitFor();
    releaseFox();
    const unavailable = page.getByRole('button', { name: 'Nine Souls Judgment unavailable', exact: true });
    await unavailable.waitFor();
    assert.equal(await unavailable.isDisabled(), true);
    assert.equal(await unavailable.getAttribute('aria-busy'), null);
    await page.waitForFunction(() => window.__fan.log.warm, null, { timeout: 55_000 });
    assert.equal(await page.locator('#attacks button:disabled').count(), 1);
    await page.keyboard.press('4');
    assert.equal(await page.evaluate(() => window.__fan.ui.attack), null);
    await page.getByRole('button', { name: 'Crimson Cuts', exact: true }).tap();
    await started(page, 'cuts');
  } finally { releaseFox(); await context.close(); }
});

test('Retry is visible and works without scrolling on low screens after graphics failures', { timeout: 100_000 }, async () => {
  for (const [width, height] of [[568, 320], [600, 360], [844, 390]]) {
    for (const [mode, message] of [['unsupported', /needs WebGL 2/], ['lost', /graphics card stopped drawing/]]) {
      const context = await browser.newContext({
        viewport: { width, height }, hasTouch: true, isMobile: true,
      });
      try {
        const page = await context.newPage();
        if (mode === 'unsupported') {
          await page.addInitScript(() => {
            const native = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function (type, ...options) {
              return type === 'webgl2' ? null : native.call(this, type, ...options);
            };
          });
        }
        await page.goto(`${server.origin}/soul-lantern-fan/`);
        if (mode === 'lost') {
          await page.waitForFunction(() => window.__fan?.status.view === 'ready');
          await page.evaluate(() => {
            const gl = window.__fan.stage.renderer.getContext();
            gl.getExtension('WEBGL_lose_context').loseContext();
          });
        }
        const panel = page.getByRole('region', { name: 'Viewer status' });
        await panel.getByRole('status').filter({ hasText: message }).waitFor();
        await panel.getByRole('img').evaluate((image) => image.decode());
        const retry = panel.getByRole('button', { name: 'Retry 3D' });
        const layout = await retry.evaluate((button) => {
          const region = button.closest('#viewer-state');
          const clip = region.getBoundingClientRect();
          const rect = button.getBoundingClientRect();
          const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
          return {
            x, y, buttonBottom: rect.bottom, panelBottom: clip.bottom, scrollTop: region.scrollTop,
            visible: rect.top >= clip.top && rect.bottom <= Math.min(clip.bottom, innerHeight)
              && button.contains(document.elementFromPoint(x, y)),
          };
        });
        const label = `${width}x${height} ${mode}`;
        assert.equal(layout.scrollTop, 0, label);
        assert.ok(layout.visible, `${label}: Retry bottom ${layout.buttonBottom}px vs visible panel bottom ${layout.panelBottom}px`);
        console.log(`${label}: Retry is fully visible at scroll 0 (${layout.buttonBottom.toFixed(0)}px / ${layout.panelBottom.toFixed(0)}px)`);
        if (process.env.EVIDENCE) {
          await page.screenshot({ path: path.join(process.env.EVIDENCE, `retry-${width}x${height}-${mode}.png`) });
        }
        await Promise.all([page.waitForEvent('framenavigated'), page.touchscreen.tap(layout.x, layout.y)]);
      } finally { await context.close(); }
    }
  }
});

test('low narrow screens keep both control groups in one row at rest and during playback', { timeout: 60_000 }, async () => {
  for (const [width, height] of [[568, 320], [600, 360]]) {
    const context = await browser.newContext({
      viewport: { width, height }, hasTouch: true, isMobile: true,
    });
    try {
      const page = await context.newPage();
      await page.addInitScript(() => {
        window.AudioContext = window.webkitAudioContext = undefined;
      });
      await page.goto(`${server.origin}/soul-lantern-fan/`);
      const rail = page.getByRole('group', { name: 'Attacks' });
      await rail.waitFor();
      const checkRows = async (state) => {
        const layout = await page.evaluate(() => {
          const rail = document.getElementById('attacks'), bar = document.getElementById('transport');
          const sliders = [...bar.querySelectorAll('label')];
          const slider = sliders.find((item) => item.getBoundingClientRect().height > 0);
          const buttons = [...bar.querySelectorAll('button')];
          const middle = (element) => {
            const { top, height } = element.getBoundingClientRect();
            return top + height / 2;
          };
          return {
            free: rail.getBoundingClientRect().top / innerHeight,
            attackRows: new Set([...rail.children].map((button) => middle(button))).size,
            scrolls: rail.scrollWidth > rail.clientWidth,
            transportRows: new Set([slider, ...buttons].map(middle)).size,
            transportFits: bar.scrollWidth <= bar.clientWidth,
          };
        });
        const label = `${width}x${height} ${state}`;
        assert.ok(layout.free >= 0.63, `${label}: only ${(layout.free * 100).toFixed(1)}% is above the buttons`);
        assert.equal(layout.attackRows, 1, label);
        assert.equal(layout.scrolls, true, label);
        assert.equal(layout.transportRows, 1, label);
        assert.equal(layout.transportFits, true, label);
        console.log(`${label}: ${(layout.free * 100).toFixed(1)}% above the two control rows`);
        if (process.env.EVIDENCE) await page.screenshot({ path: path.join(process.env.EVIDENCE, `fan-${width}x${height}-${state}.png`) });
      };
      await checkRows('rest');
      const last = rail.getByRole('button', { name: 'Seal of the Hundred Talismans' });
      await last.scrollIntoViewIfNeeded();
      assert.ok(await rail.evaluate((element) => element.scrollLeft) > 0);
      await last.tap();
      await started(page, 'seal');
      await checkRows('attack');
      await page.getByRole('button', { name: 'Sound' }).tap();
      const notice = page.getByText('Sound is unavailable.', { exact: true });
      await notice.waitFor();
      const box = await notice.boundingBox();
      assert.ok(box.x > 125 && box.x + box.width < width - 110, `${width}x${height}: sound notice overlaps the toolbar`);
      await checkRows('sound-unavailable');
    } finally { await context.close(); }
  }
});
