// The White Tiger page in a real browser: shaders, decoded sound, a missing tiger, a lost 3D view, a hidden page.
// Going to another tab does not hide a page under automation, so hiding is simulated here.
// CHROME=<chromium binary> [DIST=<directory that holds white-tiger-hammer/>] [EVIDENCE=<directory for screenshots>]
//   node --import tsx --test tests/white-tiger-hammer/browser.mjs   (playwright-core comes from outside the repo, see NODE_PATH)
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../../scripts/make-og-demo.mjs';
import { startPagesServer } from '../share/pages-server.mjs';

const TIMEOUT = 240_000;
const root = process.env.DIST ? path.resolve(process.env.DIST) : fileURLToPath(new URL('../../public', import.meta.url));
const LENGTH = { rend: 6.6, orbit: 6.7, hurl: 6.5, quake: 9.2, roar: 15.3 };
let server, browser;

before(async () => {
  server = await startPagesServer(root);
  browser = await launchChrome();
});
after(async () => { await browser?.close(); await server?.close(); });

async function visit(run, { intercept } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  try {
    const page = await context.newPage(), errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== server.origin) return route.abort();
      if (!(await intercept?.(route, url.pathname))) return route.continue();
    });
    await page.goto(`${server.origin}/white-tiger-hammer/#test`);
    await page.waitForFunction(() => window.__tiger, null, { timeout: TIMEOUT });
    await run(page, errors);
  } finally { await context.close(); }
}

const state = (page) => page.evaluate(() => {
  const now = __tiger.sound.now, peak = now && Math.max(...Array.from({ length: 400 }, (_, i) => Math.abs(now.source.buffer.getChannelData(0)[i * Math.floor(now.source.buffer.length / 400)])));
  return { ...__tiger.state(), sound: now?.id ?? null, seconds: now?.source.buffer.duration, peak, audio: __tiger.sound.ctx?.state };
});
const active = (page, id) => page.waitForFunction((name) => __tiger.state().id === name, id, { timeout: 60_000 });
const sounding = (page, id) => page.waitForFunction((name) => __tiger.sound.now?.id === name, id, { timeout: 20_000 });
const hide = (page, hidden) => page.evaluate((value) => {
  Object.defineProperty(document, 'hidden', { configurable: true, value });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);
const picture = async (page, name) => {
  if (process.env.EVIDENCE) await page.screenshot({ path: path.join(process.env.EVIDENCE, `${name}.png`) });
};
const fail = (route) => route.fulfill({ status: 503, body: '' }).then(() => true);

test('every attack plays with its own sound; mute, hide and reset silence it', { timeout: TIMEOUT }, () => visit(async (page, errors) => {
  for (const [id, seconds] of Object.entries(LENGTH)) {
    await page.tap(`[data-skill=${id}]`);
    await active(page, id);
    await sounding(page, id);
    const first = await state(page);
    await page.waitForTimeout(600);
    const second = await state(page);
    assert.equal(second.id, id);
    assert.ok(second.t > first.t + 0.3, `${id}: the animation moves on`);
    assert.ok(Math.abs(second.seconds - seconds) < 0.1 && second.peak > 0.05 && second.audio === 'running', `${id}: ${JSON.stringify(second)}`);
  }
  await page.tap('#sound');
  assert.equal((await state(page)).sound, null, 'muted');
  await page.tap('#sound');
  await sounding(page, 'roar');
  await hide(page, true);
  assert.equal((await state(page)).sound, null, 'hidden');
  await hide(page, false);
  await sounding(page, 'roar');
  await page.tap('#reset');
  await page.waitForTimeout(200);
  assert.equal((await state(page)).sound, null, 'reset');
  await page.goto('about:blank');
  assert.deepEqual(errors, []);
}));

test('a sound that arrives after the page was hidden waits for the return', { timeout: TIMEOUT }, async () => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await visit(async (page) => {
    await page.tap('[data-skill=hurl]');
    await active(page, 'hurl');
    await hide(page, true);
    release();
    await page.waitForTimeout(1500);
    assert.equal((await state(page)).sound, null, 'nothing starts while hidden');
    await hide(page, false);
    await sounding(page, 'hurl');
    assert.equal((await state(page)).id, 'hurl');
  }, { intercept: async (_, name) => { if (name.endsWith('hurl.m4a')) await held; return false; } });
});

test('a tiger that does not load says so on its button and can be tried again', { timeout: TIMEOUT }, async () => {
  let broken = true;
  await visit(async (page) => {
    const button = page.locator('[data-skill=roar]');
    await button.tap();
    await page.waitForSelector('[data-skill=roar].failed', { timeout: 60_000 });
    assert.match(await button.innerText(), /did not load[\s\S]*Try again/);
    const box = await button.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844, 'the message is on the screen');
    await picture(page, 'tiger-missing');
    broken = false;
    await button.tap();
    await active(page, 'roar');
    assert.match(await button.innerText(), /Roar of the White Tiger/);
  }, { intercept: (route, name) => broken && /spirit/.test(name) && fail(route) });
});

test('a lost 3D view stops sound, animation and controls, and Retry restores the page', { timeout: TIMEOUT }, () => visit(async (page) => {
  await page.tap('[data-skill=quake]');
  await sounding(page, 'quake');
  await page.evaluate(() => { document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(); });
  await page.waitForSelector('#retry', { state: 'visible' });
  const frames = () => page.evaluate(() => __tiger.stats.frames.length), at = await frames();
  await page.waitForTimeout(700);
  assert.equal(await frames(), at, 'the animation has stopped');
  const { id, sound, audio } = await state(page);
  assert.deepEqual({ id, sound, audio }, { id: null, sound: null, audio: 'closed' });
  assert.equal(await page.locator('#bar').isVisible() || await page.locator('#input-hint').isVisible(), false);
  assert.equal(await page.locator('.toolbar button:enabled').count(), 0, 'the controls are off');
  await picture(page, 'view-lost');
  await page.tap('#retry');
  await page.waitForFunction(() => window.__tiger && document.body.classList.contains('ready'), null, { timeout: TIMEOUT });
  await page.tap('[data-skill=rend]');
  await sounding(page, 'rend');
}));
