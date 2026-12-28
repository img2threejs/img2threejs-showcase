// Real-browser checks of the study's production chunks: recovery from a failed download, and short screens.
// CHROME=<chromium binary> [EVIDENCE=<directory for screenshots>] node --import tsx --test tests/serpent-katana/browser.mjs
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { launchChrome } from '../../scripts/make-og-demo.mjs';
import { startPagesServer } from '../share/pages-server.mjs';

const TIMEOUT = 180_000;
const evidence = process.env.EVIDENCE;
const host = '#serpent-katana';
const ready = `${host}[data-ready=yes]`;
const failed = `${host} #wait.error`;
let temporary, server, browser;

before(async () => {
  temporary = await realpath(await mkdtemp(join(tmpdir(), 'serpent-katana-')));
  const study = fileURLToPath(new URL('../../src/serpent-katana/index.ts', import.meta.url));
  await writeFile(join(temporary, 'index.html'), '<!doctype html><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">'
    + '<div id="app"></div><script type="module" src="./main.js"></script>');
  await writeFile(join(temporary, 'main.js'), `import { renderSerpentKatana } from ${JSON.stringify(study)};\n`
    + `renderSerpentKatana(document.getElementById('app'), 'serpent-katana', () => true);\n`);
  await build({ configFile: false, root: temporary, logLevel: 'error', build: { chunkSizeWarningLimit: 1000 } });
  if (evidence) await mkdir(evidence, { recursive: true });
  server = await startPagesServer(join(temporary, 'dist'));
  browser = await launchChrome();
}, { timeout: TIMEOUT });

after(async () => {
  await browser?.close();
  await server?.close();
  if (temporary) await rm(temporary, { recursive: true, force: true });
});

const screenshot = async (page, name) => {
  if (evidence) await page.screenshot({ path: join(evidence, `${name}.png`) });
};

// The stage reports a change of view with its next drawn frame.
const shows = (page, view) => page.waitForSelector(`${host}[data-view=${view}]`, { state: 'attached', timeout: 15_000 });

// Aborts the first request for the named asset, as a dropped connection would, and lets later ones through.
async function visit(viewport, failOnce, run) {
  const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
    reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const log = { documents: 0, stage: 0, head: 0, errors: [] };
    let pending = failOnce;
    page.on('pageerror', (error) => log.errors.push(error.message));
    await context.route('**/*', (route) => {
      const { pathname } = new URL(route.request().url());
      if (route.request().resourceType() === 'document') log.documents++;
      const asset = /^\/assets\/(stage|head)-/.exec(pathname)?.[1];
      if (!asset) return route.continue();
      log[asset]++;
      if (asset !== pending) return route.continue();
      pending = null;
      return route.abort('failed');
    });
    await page.goto(`${server.origin}/?via=test#kept`, { waitUntil: 'domcontentloaded' });
    await run(page, log);
    assert.deepEqual(log.errors, [], 'page errors');
  } finally { await context.close(); }
}

// Taps Try again and waits for what the next attempt ends in, on a new study host.
async function tryAgain(page) {
  await page.evaluate(() => {
    document.getElementById('serpent-katana').dataset.old = 'yes';
    window.__sameDocument = true;
  });
  await page.locator(`${failed} button`).tap();
  await page.waitForSelector(`${host}:not([data-old])[data-ready=yes], ${host}:not([data-old]) #wait.error`,
    { state: 'attached', timeout: TIMEOUT });
}

test('Try again recovers the stage after its script failed to download', { timeout: TIMEOUT }, () =>
  visit({ width: 390, height: 844 }, 'stage', async (page, log) => {
    await page.waitForSelector(failed, { timeout: TIMEOUT });
    await tryAgain(page);
    await screenshot(page, 'stage-retry');
    assert.equal(await page.locator(failed).count(), 0, `still failing after ${log.stage} stage request(s)`);
    assert.equal(log.stage, 2, 'stage requests');
    assert.equal(log.documents, 2, 'one reload');
    assert.equal(page.url(), `${server.origin}/?via=test#kept`, 'route');
    await page.locator(`${host} [data-view=eye]`).tap();
    await shows(page, 'eye');
  }));

test('Try again refetches the head data without reloading the page', { timeout: TIMEOUT }, () =>
  visit({ width: 568, height: 320 }, 'head', async (page, log) => {
    await page.waitForSelector(failed, { timeout: TIMEOUT });
    await screenshot(page, 'error-568x320');
    // Inert elements are skipped by hit testing, so lift it for a moment to see what is painted on top.
    const covered = await page.evaluate(() => {
      const root = document.getElementById('serpent-katana').shadowRoot;
      const dock = root.getElementById('dock');
      // Its opacity, which comes from the [inert] rule, decides the paint order: keep it.
      dock.style.opacity = getComputedStyle(dock).opacity;
      dock.inert = false;
      const found = [...root.querySelectorAll('#wait span, #wait button')].filter((node) => {
        const box = node.getBoundingClientRect();
        return [box.top + 4, box.bottom - 4].some((y) => root.elementFromPoint(box.x + box.width / 2, y) !== node);
      }).map((node) => node.tagName);
      dock.inert = true;
      dock.style.opacity = '';
      return found;
    });
    assert.deepEqual(covered, [], 'parts of the error screen painted under other elements');
    await tryAgain(page);
    await screenshot(page, 'head-retry');
    assert.equal(await page.locator(failed).count(), 0);
    assert.equal(await page.evaluate(() => window.__sameDocument), true, 'same document');
    assert.equal(log.head, 2, 'head requests');
    assert.equal(log.stage, 1, 'stage requests');
    assert.equal(log.documents, 1, 'no reload');
  }));

// Every visible control: fully on screen, not covered, label not cut off.
const controls = (page) => page.evaluate(() => {
  const root = document.getElementById('serpent-katana').shadowRoot;
  const wrong = [];
  for (const node of root.querySelectorAll('#back, #toggle, #dock button')) {
    const box = node.getBoundingClientRect();
    if (!node.checkVisibility({ visibilityProperty: true })) continue;
    const name = node.textContent.trim();
    const at = `x=${Math.round(box.left)}..${Math.round(box.right)} y=${Math.round(box.top)}..${Math.round(box.bottom)}`;
    if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight) wrong.push(`${name} off screen ${at}`);
    else if (!node.contains(root.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))) wrong.push(`${name} covered ${at}`);
    if (node.scrollWidth > node.clientWidth + 1) wrong.push(`${name} label cut off`);
    if (box.height < 44) wrong.push(`${name} only ${Math.round(box.height)}px tall`);
  }
  return wrong;
});

// Nothing but the two top buttons of the exploring view lies over the picture.
const layout = (page) => page.evaluate(() => {
  const root = document.getElementById('serpent-katana').shadowRoot;
  const dock = root.getElementById('dock').getBoundingClientRect();
  const picture = root.getElementById('stage').getBoundingClientRect();
  const wrong = [];
  if (picture.bottom > dock.top + 0.5) wrong.push(`${Math.round(picture.bottom - dock.top)}px of the picture under the controls`);
  if (picture.height < innerHeight * 0.55) wrong.push(`picture only ${Math.round(picture.height)}px tall`);
  return wrong;
});

// Notes: a panel tall enough to read, whose last line can be scrolled to and tapped.
const notes = (page) => page.evaluate(() => {
  const root = document.getElementById('serpent-katana').shadowRoot;
  const panel = root.getElementById('panel');
  const box = panel.getBoundingClientRect();
  panel.scrollTop = panel.scrollHeight;
  const link = panel.querySelector('a');
  const end = link.getBoundingClientRect();
  const result = [];
  if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight) result.push('Notes off screen');
  if (box.height < 200) result.push(`Notes only ${Math.round(box.height)}px tall`);
  if (end.top < box.top || end.bottom > box.bottom
    || root.elementFromPoint(end.x + end.width / 2, end.y + end.height / 2) !== link) result.push('Notes end cannot be reached');
  panel.scrollTop = 0;
  return result;
});

test('every control and the notes are usable on short and narrow screens, also after rotating', { timeout: TIMEOUT }, () =>
  visit({ width: 667, height: 375 }, null, async (page) => {
    await page.waitForSelector(ready, { state: 'attached', timeout: TIMEOUT });
    const root = page.locator(host);
    const toggle = root.locator('#toggle');
    const wrong = [];
    const sizes = [[667, 375], [568, 320], [739, 360], [740, 360], [390, 844], [844, 390], [812, 375], [320, 568], [568, 320], [1920, 1080]];
    for (const [width, height] of sizes) {
      const size = `${width}x${height}`;
      const note = (found) => wrong.push(...found.map((text) => `${size}: ${text}`));
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(700);
      await screenshot(page, size);
      note(await controls(page));
      note(await layout(page));
      // The other mode: the transport of a running shot, paused and then left.
      await root.locator('#play').evaluate((button) => button.click());
      await shows(page, 'film');
      note((await controls(page)).map((text) => `while watching, ${text}`));
      note((await layout(page)).map((text) => `while watching, ${text}`));
      await root.locator('#pause').evaluate((button) => button.click());
      note((await controls(page)).map((text) => `while paused, ${text}`));
      await screenshot(page, `${size}-watching`);
      await root.locator('#explore').evaluate((button) => button.click());
      await shows(page, 'sword');
      await toggle.evaluate((button) => button.click());
      await page.waitForTimeout(100);
      await screenshot(page, `${size}-notes`);
      note(await notes(page));
      await toggle.evaluate((button) => button.click());
    }
    // Notes stay usable when the phone turns while they are open.
    await page.setViewportSize({ width: 390, height: 844 });
    await toggle.tap();
    await page.setViewportSize({ width: 568, height: 320 });
    await page.waitForTimeout(300);
    wrong.push(...(await notes(page)).map((text) => `after rotating, ${text}`));
    await toggle.tap();
    assert.deepEqual(wrong, []);
    // Real taps on the smallest landscape screen.
    for (const view of ['eye', 'handle', 'guard', 'scabbard', 'head', 'sword']) {
      await root.locator(`[data-view=${view}]`).tap({ timeout: 10_000 });
      await shows(page, view);
    }
    await root.locator('#play').tap({ timeout: 10_000 });
    await shows(page, 'film');
    await root.locator('#explore').tap({ timeout: 10_000 });
    await shows(page, 'sword');
  }));

// What the transport and the picture say about the running shot.
const transport = (page) => page.evaluate(() => {
  const node = document.getElementById('serpent-katana');
  const root = node.shadowRoot;
  return { view: node.dataset.view, ended: node.hasAttribute('data-ended'), time: root.getElementById('time').textContent,
    progress: root.getElementById('progress').value, caption: Number(getComputedStyle(root.getElementById('caption')).opacity),
    serpent: root.getElementById('serpent').getAttribute('aria-pressed') };
});

test('Watch full animation resets every state and plays one shot with pause, replay and explore', { timeout: TIMEOUT }, () =>
  visit({ width: 1280, height: 720 }, null, async (page) => {
    await page.waitForSelector(ready, { state: 'attached', timeout: TIMEOUT });
    const root = page.locator(host);
    // A state far from the start: serpent off, a close-up, and the camera taken by hand.
    await root.locator('#serpent').click();
    await root.locator('[data-view=eye]').click();
    await shows(page, 'eye');
    await page.locator(`${host} canvas`).press('ArrowLeft');
    // The first run has shaders to build, which stops the page for a moment: the button says so first.
    const label = await page.evaluate(() => {
      const button = document.getElementById('serpent-katana').shadowRoot.getElementById('play');
      button.click();
      return button.textContent.trim();
    });
    assert.match(label, /Preparing/);
    await shows(page, 'film');
    let now = await transport(page);
    assert.equal(now.serpent, 'true', 'the small serpent is back');
    assert.match(now.time, /^0:0[0-2] \/ 0:18$/);
    assert.equal(now.caption, 0);
    assert.equal(await root.locator('#back').isVisible(), false, 'nothing lies over the shot');
    await page.waitForFunction(() => document.getElementById('serpent-katana').shadowRoot.getElementById('progress').value > 2,
      null, { timeout: 60_000 });
    await root.locator('#pause').click();
    const held = (await transport(page)).progress;
    await page.waitForTimeout(1500);
    assert.equal((await transport(page)).progress, held, 'paused');
    assert.equal(await root.locator('#pause').textContent(), 'Resume');
    await root.locator('#pause').click();
    const resumed = Date.now();
    await page.waitForSelector(`${host}[data-ended]`, { state: 'attached', timeout: 90_000 });
    const rest = (Date.now() - resumed) / 1000;
    assert.ok(rest > 17 - held && rest < 24 - held, `${rest.toFixed(1)}s for the last ${(18 - held).toFixed(1)}s of the shot`);
    await page.waitForTimeout(300);
    now = await transport(page);
    assert.equal(now.time, '0:18 / 0:18');
    assert.equal(now.progress, 18);
    assert.equal(now.caption, 1, 'the closing caption of the approved movie');
    await screenshot(page, 'watch-end');
    await root.locator('#replay').click();
    await page.waitForTimeout(400);
    now = await transport(page);
    assert.deepEqual([now.view, now.ended, now.caption], ['film', false, 0]);
    assert.ok(now.progress < 1, `replay starts at ${now.progress}`);
    await root.locator('#explore').click();
    await shows(page, 'sword');
    assert.equal(await root.locator('#back').isVisible(), true);
    assert.equal(await root.locator('#pause').isVisible(), false);
  }));

// The counts of the model as an independent traversal of the development build gives them (.qa/profile.mjs).
test('the specs list the model metrics with their units and definitions', { timeout: TIMEOUT }, () =>
  visit({ width: 390, height: 844 }, null, async (page) => {
    await page.waitForSelector(ready, { state: 'attached', timeout: TIMEOUT });
    await page.locator(`${host} #toggle`).click();
    const facts = await page.evaluate(() => Object.fromEntries([...document.getElementById('serpent-katana').shadowRoot
      .querySelectorAll('#metrics div')].map((row) => [row.querySelector('dt').textContent, row.querySelector('dd').textContent])));
    assert.deepEqual(facts, JSON.parse(await readFile(new URL('./metrics.json', import.meta.url), 'utf8')));
    const parts = await page.locator(`${host} #parts li`).count();
    assert.ok(parts >= 6, `${parts} parts`);
  }));
