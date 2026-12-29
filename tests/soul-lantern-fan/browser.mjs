// Use an installed CloakBrowser package or set CLOAK_MODULE to its ESM entry.
// EVIDENCE can be set to a directory for the two viewport captures.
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

test('short phone layouts leave the center clear and scroll all seven attacks into view', { timeout: 45_000 }, async () => {
  for (const [width, height] of [[320, 568], [844, 390]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
    try {
      const page = await context.newPage();
      await page.goto(`${server.origin}/soul-lantern-fan/`);
      const rail = page.getByRole('group', { name: 'Attacks' });
      await rail.waitFor();
      const box = await rail.boundingBox();
      assert.ok(box.y > height * 0.55, `${width}x${height}: the attack rail obscures the scene center`);
      assert.equal(await rail.evaluate((element) => element.scrollWidth > element.clientWidth), true);
      if (process.env.EVIDENCE) {
        await page.screenshot({ path: path.join(process.env.EVIDENCE, `fan-${width}x${height}.png`) });
      }

      const last = rail.getByRole('button', { name: 'Seal of the Hundred Talismans' });
      await last.scrollIntoViewIfNeeded();
      assert.ok(await rail.evaluate((element) => element.scrollLeft) > 0, 'the last attack is reachable by scrolling');
      await last.tap();
      await started(page, 'seal');
      assert.equal(await last.getAttribute('aria-pressed'), 'true');
    } finally { await context.close(); }
  }
});
