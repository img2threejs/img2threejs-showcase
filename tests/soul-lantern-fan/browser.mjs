// Use an installed CloakBrowser package or set CLOAK_MODULE to its ESM entry.
// EVIDENCE can be set to a directory for browser screenshots.
import assert from 'node:assert/strict';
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
  const firstPack = `**/assets/fan-${phone ? 'phone' : 'desktop'}.pack`;
  let release;
  const hold = new Promise((resolve) => { release = resolve; });
  await page.route(firstPack, (route) => hold.then(() => route.continue()), { times: 1 });
  try {
    await page.goto(`${server.origin}/soul-lantern-fan/`, { waitUntil: 'commit' });
    await page.getByRole('status').filter({ hasText: 'Loading Nine Soul Lanterns in 3D' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Sound' }).isDisabled(), true);
    release();
    await page.getByRole('button', { name: attacks[0][1], exact: true }).waitFor();
    await page.waitForFunction(() => window.__fan.log.foxBytes > 0 && window.__fan.log.fanBytes > 0);
    if (process.env.EVIDENCE) await page.screenshot({ path: path.join(process.env.EVIDENCE, phone ? 'fan-phone.png' : 'fan-desktop.png') });
    await run(page);
    assert.deepEqual(errors, []);
    assert.deepEqual(misses, []);
    const tier = phone ? 'phone' : 'desktop';
    const loadedPacks = [...new Set(requests.filter((url) => url.endsWith('.pack')))].sort();
    assert.deepEqual(loadedPacks, ['fan', 'fox'].map((part) => `/soul-lantern-fan/assets/${part}-${tier}.pack`));
  } finally { release(); await context.close(); }
}

const started = (page, id) => page.waitForFunction((name) => window.__fan.ui.attack?.id === name && window.__fan.ui.T > 0, id);

test('first phone visit downloads only the phone packs; seven taps animate without starting sound', { timeout: 45_000 }, () => visit(true, async (page) => {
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

test('desktop number keys select attacks; pause, resume, replay and reset work', { timeout: 45_000 }, () => visit(false, async (page) => {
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

test('camera keeps the fan and spirit fox head visible with the actual controls at seven sizes', { timeout: 270_000 }, async () => {
  for (const [width, height] of [[1280, 720], [1920, 1080], [390, 844], [320, 568], [568, 320], [600, 360], [844, 390]]) {
    const phone = Math.min(width, height) < 600;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone });
    try {
      const page = await context.newPage();
      await page.goto(`${server.origin}/soul-lantern-fan/`);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      const rail = page.getByRole('group', { name: 'Attacks' });
      await rail.waitFor();
      await page.waitForFunction(() => window.__fan.log.foxLoaded);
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
        const desktop = !phone;
        const frames = await page.evaluate(({ id, desktop }) => {
          const fan = window.__fan, { player, stage: { camera } } = fan;
          const attack = fan.ui.attack;
          const rail = document.getElementById('attacks').getBoundingClientRect();
          const point = new fan.THREE.Vector3();
          const failures = [];
          const project = () => {
            point.project(camera);
            if (Math.abs(point.x) >= 1 || Math.abs(point.y) >= 1 || Math.abs(point.z) >= 1) return false;
            const x = (1 + point.x) / 2 * innerWidth;
            const y = (1 - point.y) / 2 * innerHeight;
            return y < rail.top || (desktop && x < rail.left);
          };
          const frameHeight = camera.view?.enabled ? camera.view.fullHeight : null;
          const end = attack ? fan.length(attack) : .1;
          const foxFrames = [];
          let samples = 0, engulfed = false;
          for (let t = 0; t < end; t += .25) {
            player.jump(attack, t);
            player.step(0);
            samples++;
            if (id) point.set(0, .75, 0).applyMatrix4(fan.poseOf(id, t).m);
            else point.set(0, .75, 0);
            if (!project()) {
              const marker = `${t.toFixed(2)} fan (${point.x.toFixed(2)}, ${point.y.toFixed(2)}, ${point.z.toFixed(2)})`;
              let visible = 0;
              // A full-size desktop swing can throw the center past a canvas edge. Its rim must still be visible.
              if (desktop && id && (Math.abs(point.x) >= 1 || Math.abs(point.y) >= 1)) {
                for (let i = 0; i <= 16; i++) {
                  fan.fan.edgePoint(i / 16, point);
                  if (project()) visible++;
                }
              }
              if (visible < 4) failures.push(marker);
            }
            const fox = id && fan.foxPose(id, t);
            if (fox?.form > .5 && fox.burn < .3) {
              const head = fan.spirit().headAt;
              engulfed ||= camera.position.distanceTo(head) < 5;
              if (!engulfed) {
                foxFrames.push(t);
                point.copy(head);
                if (!project()) failures.push(`${t.toFixed(2)} spirit head (${point.x.toFixed(2)}, ${point.y.toFixed(2)}, ${point.z.toFixed(2)})`);
              }
            }
          }
          if (attack) {
            player.jump(attack, foxFrames[Math.floor(foxFrames.length / 2)] ?? end * .43);
            player.step(0);
          }
          let rest = null;
          if (desktop && !id) {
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
          return { top: rail.top, frameHeight, rest, samples, foxFrames: foxFrames.length, failures };
        }, { id, desktop });
        const label = `${width}x${height} ${name}`;
        const expectedFrame = desktop ? height : frames.top - 8;
        assert.ok(Math.abs(frames.frameHeight - expectedFrame) < 1, `${label}: camera frame ${frames.frameHeight}px vs ${expectedFrame}px`);
        assert.deepEqual(frames.failures, [], `${label}: subject is out of frame or behind the attack controls`);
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
        }
        if (id) await press(reset);
      }
      if (height <= 568) assert.ok(await rail.evaluate((element) => element.scrollLeft) > 0, 'the last attack is reachable by scrolling');
      assert.deepEqual(errors, [], `${width}x${height}`);
    } finally { await context.close(); }
  }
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
    await page.route('**/assets/fox-phone.pack', (route) => fox.then(() => route.continue()));
    await page.goto(`${server.origin}/soul-lantern-fan/`, { waitUntil: 'domcontentloaded' });
    const judgment = page.getByRole('button', { name: 'Nine Souls Judgment', exact: true });
    await judgment.tap();
    await judgment.getByText('Loading…', { exact: true }).waitFor();
    await page.evaluate(() => {
      const { prototype } = window.__fan.THREE.BufferGeometry;
      const setAttribute = prototype.setAttribute;
      prototype.setAttribute = function (key, attribute) {
        if (key === 'mk') throw new Error('spirit head geometry unavailable');
        return setAttribute.call(this, key, attribute);
      };
    });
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
          await page.getByRole('group', { name: 'Attacks' }).waitFor();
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
