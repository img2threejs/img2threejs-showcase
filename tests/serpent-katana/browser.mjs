// Real-browser checks of the study's production chunks: recovery from a failed download, short screens,
// the film clock, keyboard focus and rapid presses.
// CHROME=<chromium binary> [EVIDENCE=<directory for screenshots>] node --import tsx --test tests/serpent-katana/browser.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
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
      const held = [...root.querySelectorAll('[inert]')];
      // Their opacity, which comes from the [inert] rule, decides the paint order: keep it.
      for (const node of held) {
        node.style.opacity = getComputedStyle(node).opacity;
        node.inert = false;
      }
      const found = [...root.querySelectorAll('#wait span, #wait button')].filter((node) => {
        const box = node.getBoundingClientRect();
        return [box.top + 4, box.bottom - 4].some((y) => root.elementFromPoint(box.x + box.width / 2, y) !== node);
      }).map((node) => node.tagName);
      for (const node of held) {
        node.inert = true;
        node.style.opacity = '';
      }
      return found;
    });
    assert.deepEqual(covered, [], 'parts of the error screen painted under other elements');
    await page.locator(`${host} #back`).click({ trial: true, timeout: 10_000 });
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
    if (box.width < 44) wrong.push(`${name} only ${box.width.toFixed(2)}px wide`);
  }
  return wrong;
});

// No control lies over the picture, and a wide short screen keeps them to one row.
const layout = (page) => page.evaluate(() => {
  const root = document.getElementById('serpent-katana').shadowRoot;
  const dock = root.getElementById('dock').getBoundingClientRect();
  const picture = root.getElementById('stage').getBoundingClientRect();
  const wrong = [];
  if (picture.bottom > dock.top + 0.5) wrong.push(`${Math.round(picture.bottom - dock.top)}px of the picture under the controls`);
  if (picture.height < innerHeight * 0.55) wrong.push(`picture only ${Math.round(picture.height)}px tall`);
  for (const node of root.querySelectorAll('#back, #toggle, #dock button')) {
    if (!node.checkVisibility({ visibilityProperty: true })) continue;
    if (node.getBoundingClientRect().top < picture.bottom - 0.5) wrong.push(`${node.textContent.trim()} over the picture`);
  }
  if (innerHeight <= 480 && innerWidth > innerHeight && innerWidth >= 740 && dock.height > 64) {
    wrong.push(`controls ${Math.round(dock.height)}px tall, more than one row`);
  }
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
  if (end.width < 44 || end.height < 44) result.push(`source link only ${Math.round(end.width)}x${Math.round(end.height)}px`);
  // A control that can take the focus must not be behind the panel.
  for (const node of root.querySelectorAll('#back, #dock button')) {
    if (!node.checkVisibility({ visibilityProperty: true })) continue;
    const under = node.getBoundingClientRect();
    if (under.left < box.right && under.right > box.left && under.top < box.bottom && under.bottom > box.top) {
      result.push(`${node.textContent.trim()} behind the Notes`);
    }
  }
  panel.scrollTop = 0;
  return result;
});

test('every control and the notes are usable on short and narrow screens, also after rotating', { timeout: TIMEOUT }, () =>
  visit({ width: 667, height: 375 }, null, async (page) => {
    await page.waitForSelector(ready, { state: 'attached', timeout: TIMEOUT });
    const root = page.locator(host);
    const toggle = root.locator('#toggle');
    const wrong = [];
    // The label of the first press must not push the single row into two.
    await page.setViewportSize({ width: 740, height: 360 });
    await page.waitForTimeout(300);
    const preparing = await page.evaluate(() => {
      const dock = document.getElementById('serpent-katana').shadowRoot.getElementById('dock');
      dock.querySelector('#play').click();
      return dock.getBoundingClientRect().height;
    });
    if (preparing > 64) wrong.push(`740x360: controls ${Math.round(preparing)}px tall while preparing`);
    await shows(page, 'film');
    await root.locator('#explore').evaluate((button) => button.click());
    await shows(page, 'sword');
    const sizes = [[667, 375], [568, 320], [739, 360], [740, 360], [390, 844], [844, 390], [812, 375], [320, 568], [568, 320], [1920, 1080]];
    for (const [width, height] of sizes) {
      const size = `${width}x${height}`;
      const note = (found) => wrong.push(...found.map((text) => `${size}: ${text}`));
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(700);
      await screenshot(page, size);
      note(await controls(page));
      note(await layout(page));
      // The longer serpent label.
      await root.locator('#serpent').evaluate((button) => button.click());
      await page.waitForTimeout(100);
      note((await controls(page)).map((text) => `serpent off, ${text}`));
      note((await layout(page)).map((text) => `serpent off, ${text}`));
      await root.locator('#serpent').evaluate((button) => button.click());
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

test('the end of the shot keeps the focus on the controls, and the picture says what works', { timeout: TIMEOUT }, () =>
  visit({ width: 1280, height: 720 }, null, async (page) => {
    await page.waitForSelector(ready, { state: 'attached', timeout: TIMEOUT });
    const root = page.locator(host);
    const wrong = [];
    const label = async (when, expected, never) => {
      const text = await page.locator(`${host} canvas`).getAttribute('aria-label');
      if (!expected.test(text) || never?.test(text)) wrong.push(`${when}, the picture is called "${text}"`);
    };
    const camera = /drag|zoom|arrow/i;
    await label('exploring', camera);
    await root.locator('#play').focus();
    await page.keyboard.press(' ');
    await shows(page, 'film');
    await label('playing', /Space to pause/, camera);
    await page.keyboard.press(' ');
    await label('paused', /Space to resume/, camera);
    await page.keyboard.press(' ');
    await page.waitForSelector(`${host}[data-ended]`, { state: 'attached', timeout: 90_000 });
    const focused = await page.evaluate(() => document.getElementById('serpent-katana').shadowRoot.activeElement?.id ?? 'the page');
    if (focused !== 'replay') wrong.push(`at the end the focus is on ${focused}`);
    await label('at the end', /Escape/, /Space|drag|zoom|arrow/i);
    await page.keyboard.press('Escape');
    await shows(page, 'sword').then(() => label('after Escape', camera), () => wrong.push('Escape did not leave the finished shot'));
    if (!/on Replay or Explore it presses that button/.test(await root.locator('#panel').textContent())) {
      wrong.push('the notes do not say what Space does on Replay and Explore');
    }
    assert.deepEqual(wrong, []);
  }));

// The point where a press on `first` would also be a press on one of `later`, which take its place.
const shared = (page, first, later) => page.evaluate(([first, later]) => {
  const root = document.getElementById('serpent-katana').shadowRoot;
  const a = root.querySelector(first).getBoundingClientRect();
  for (const node of root.querySelectorAll(later)) {
    const b = node.getBoundingClientRect();
    const [left, right] = [Math.max(a.left, b.left), Math.min(a.right, b.right)];
    const [top, bottom] = [Math.max(a.top, b.top), Math.min(a.bottom, b.bottom)];
    if (right - left > 4 && bottom - top > 4) return { x: (left + right) / 2, y: (top + bottom) / 2, under: node.id || node.dataset.view };
  }
  return null;
}, [first, later]);

// Two presses at one point, the second as soon as the controls have changed places.
async function doublePress(page, at, view) {
  await page.evaluate(() => {
    window.__presses = [];
    window.__press ??= window.addEventListener('click', (event) => window.__presses.push(event.timeStamp), true) ?? true;
  });
  await page.mouse.click(at.x, at.y);
  await shows(page, view);
  await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(400);
  const [one, two] = await page.evaluate(() => window.__presses);
  return two - one;
}

test('two quick presses are one Watch, one Explore, and two presses of the serpent', { timeout: TIMEOUT }, () =>
  visit({ width: 1280, height: 800 }, null, async (page) => {
    await page.waitForSelector(ready, { state: 'attached', timeout: TIMEOUT });
    const root = page.locator(host);
    const frames = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const serpent = () => root.locator('#serpent').getAttribute('aria-pressed');
    const twice = () => root.locator('#serpent').evaluate((button) => { button.click(); button.click(); });
    const wrong = [];
    await twice();
    await frames();
    if (await serpent() !== 'true') wrong.push('two presses with the serpent on changed it once');
    await root.locator('#serpent').evaluate((button) => button.click());
    await frames();
    const off = await serpent();
    await twice();
    await frames();
    if (await serpent() !== off) wrong.push('two presses with the serpent off changed it once');
    await root.locator('#play').click();
    await shows(page, 'film');
    await root.locator('#explore').click();
    await shows(page, 'sword');
    const tried = { watch: 0, explore: 0 };
    for (const [width, height] of [[1280, 800], [1920, 1080], [390, 844], [568, 320], [740, 360]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(500);
      const size = `${width}x${height}`;
      const watch = await shared(page, '#play', '#pause, #explore');
      if (watch) {
        const gap = await doublePress(page, watch, 'film');
        assert.ok(gap < 500, `${size}: the presses were ${Math.round(gap)} ms apart, too slow to judge`);
        const state = await page.evaluate(() => {
          const node = document.getElementById('serpent-katana');
          return [node.dataset.view, node.shadowRoot.getElementById('pause').textContent];
        });
        if (`${state}` !== 'film,Pause') wrong.push(`${size}: a double press on Watch also pressed ${watch.under}: ${state}`);
        tried.watch++;
        await root.locator('#explore').evaluate((button) => button.click());
        await shows(page, 'sword');
        await page.waitForTimeout(600);
      }
      await root.locator('#play').evaluate((button) => button.click());
      await shows(page, 'film');
      await page.waitForTimeout(600);
      const explore = await shared(page, '#explore', '#explorebar button, #back');
      if (explore) {
        const before = await serpent();
        const url = page.url();
        const gap = await doublePress(page, explore, 'sword');
        assert.ok(gap < 500, `${size}: the presses were ${Math.round(gap)} ms apart, too slow to judge`);
        const state = await page.evaluate(() => {
          const node = document.getElementById('serpent-katana');
          return node && [node.dataset.view, node.shadowRoot.getElementById('panel').hidden];
        });
        if (`${state}` !== 'sword,true' || await serpent() !== before || page.url() !== url) {
          wrong.push(`${size}: a double press on Explore also pressed ${explore.under}`);
          if (page.url() !== url) break;
          if (!state?.[1]) await root.locator('#toggle').evaluate((button) => button.click());
          await root.locator('#explore').evaluate((button) => button.click());
        }
        tried.explore++;
      } else await root.locator('#explore').evaluate((button) => button.click());
      await shows(page, 'sword');
      await page.waitForTimeout(600);
    }
    assert.deepEqual(wrong, []);
    assert.ok(tried.watch > 0 && tried.explore > 0, `no size puts the controls in each other's place: ${JSON.stringify(tried)}`);
  }));

// One press of a mouse, a pen or a finger.
async function pressAt(page, pointer, { x, y }, clickCount = 1) {
  if (pointer === 'touch') return page.touchscreen.tap(x, y);
  if (pointer === 'pen') {
    const session = await page.context().newCDPSession(page);
    const send = (type, more) => session.send('Input.dispatchMouseEvent', { type, x, y, pointerType: 'pen', ...more });
    await send('mouseMoved');
    await send('mousePressed', { button: 'left', buttons: 1, clickCount });
    await send('mouseReleased', { button: 'left', clickCount });
    return session.detach();
  }
  await page.mouse.move(x, y, { steps: 3 });
  await page.mouse.down({ clickCount });
  await page.mouse.up({ clickCount });
}

// Notes every click from now on, and what was pressed for it. With `says`, the page finds that pointer type on
// the click instead of the true one; null is none at all.
const watchClicks = (page, says) => page.evaluate((says) => {
  window.__hits = [];
  window.__says = says;
  if (window.__watching) return;
  window.__watching = true;
  let down = null;
  window.addEventListener('pointerdown', (event) => { down = event.pointerType; }, true);
  window.addEventListener('click', (event) => {
    const says = window.__says;
    if (says !== undefined && says !== event.pointerType) Object.defineProperty(event, 'pointerType', { value: says ?? undefined });
    const control = event.composedPath().find((node) => node.matches?.('button, a'));
    window.__hits.push({ on: control?.id || control?.dataset.view, by: event.pointerType ?? null, down, at: event.timeStamp });
    down = null;
  }, true);
}, says);

// Presses `from`, waits for the controls to change places, and presses `to`. Returns what was hit.
async function pressPair(page, pointer, from, to, view, says = pointer) {
  await watchClicks(page, says);
  const near = Math.hypot(to.x - from.x, to.y - from.y) < 5;
  await pressAt(page, pointer, from);
  await shows(page, view);
  await pressAt(page, pointer, to, near ? 2 : 1);
  await page.waitForTimeout(300);
  const hits = await page.evaluate(() => window.__hits);
  assert.deepEqual(hits.map(({ by, down }) => [by, down]), [[says, pointer], [says, pointer]]);
  const gap = hits[1].at - hits[0].at;
  assert.ok(gap < 500, `the presses were ${Math.round(gap)} ms apart, too slow to judge`);
  return hits.map(({ on }) => on);
}

// The nearest two points at half height, at least so far apart, with the first on `first` and the second on `second`.
const apart = (page, first, second, least) => page.evaluate(([first, second, least]) => {
  const root = document.getElementById('serpent-katana').shadowRoot;
  const [a, b] = [first, second].map((id) => root.querySelector(id).getBoundingClientRect());
  let best = null;
  for (let from = Math.ceil(a.left) + 4; from <= a.right - 4; from++) {
    for (let to = Math.ceil(b.left) + 4; to <= b.right - 4; to++) {
      const px = Math.hypot(to - from, (b.top + b.height / 2) - (a.top + a.height / 2));
      if (px >= least && (!best || px < best.px)) best = { px, from: { x: from, y: a.top + a.height / 2 }, to: { x: to, y: b.top + b.height / 2 } };
    }
  }
  return best;
}, [first, second, least]);

// Runs `each` at every size with the shot already played once, so that no press waits for it to be prepared.
const pressing = (each, sizes = [[1280, 800], [740, 360]]) => visit({ width: 1280, height: 800 }, null, async (page) => {
  await page.waitForSelector(ready, { state: 'attached', timeout: TIMEOUT });
  const root = page.locator(host);
  // Script clicks are never guarded. The wait puts the last pointer press out of the guard's reach.
  const set = async (id, view) => {
    await root.locator(id).evaluate((button) => button.click());
    await shows(page, view);
    await page.waitForTimeout(600);
  };
  const state = () => root.evaluate((node) => {
    const get = (id) => node.shadowRoot.getElementById(id);
    return { view: node.dataset.view, pause: get('pause').textContent, specs: !get('panel').hidden, serpent: get('serpent').getAttribute('aria-pressed') };
  });
  await set('#play', 'film');
  await set('#explore', 'sword');
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(500);
    await each({ page, size: `${width}x${height}`, set, state });
  }
});

test('a double click and a double tap press Watch or Explore alone', { timeout: TIMEOUT }, async () => {
  const wrong = [];
  await pressing(async ({ page, size, set, state }) => {
    // The second press of a pair strays a little, a finger more than a mouse.
    for (const [pointer, stray] of [['mouse', 0], ['mouse', 3], ['touch', 0], ['touch', 12]]) {
      const how = `${size}, ${pointer} straying ${stray} px`;
      const watch = await shared(page, '#play', '#pause');
      const onto = await pressPair(page, pointer, watch, { x: watch.x + stray, y: watch.y }, 'film');
      assert.deepEqual(onto, ['play', 'pause'], how);
      const playing = await state();
      if (playing.view !== 'film' || playing.pause !== 'Pause') wrong.push(`${how}: Watch also pressed Pause`);
      await page.waitForTimeout(600);
      const explore = await shared(page, '#explore', '#explorebar button');
      const [, other] = await pressPair(page, pointer, explore, { x: explore.x + stray, y: explore.y }, 'sword');
      assert.ok(other && other !== 'explore', `${how}: the second press hit ${other}`);
      const exploring = await state();
      if (exploring.view !== 'sword' || exploring.specs || exploring.serpent !== 'true') wrong.push(`${how}: Explore also pressed ${other}`);
      if (exploring.specs) await set('#toggle', exploring.view);
      if (exploring.serpent !== 'true') await set('#serpent', exploring.view);
      await page.waitForTimeout(600);
    }
    // The keyboard and scripts are obeyed at once, whatever the pointer has just done.
    const { x, y } = await shared(page, '#play', '#pause');
    await page.mouse.click(x, y);
    await shows(page, 'film');
    await page.keyboard.press('Enter');
    if ((await state()).pause !== 'Resume') wrong.push(`${size}: Enter on Pause right after Watch did nothing`);
    await set('#pause', 'film');
    if ((await state()).pause !== 'Pause') wrong.push(`${size}: a script click on Resume did nothing`);
    await set('#explore', 'sword');
  });
  assert.deepEqual(wrong, []);
});

test('a press that has moved to another button is obeyed, however quick', { timeout: TIMEOUT }, async () => {
  const wrong = [];
  await pressing(async ({ page, size, set, state }) => {
    for (const [pointer, least] of [['mouse', 12], ['mouse', 30], ['mouse', 36], ['touch', 30]]) {
      const pause = await apart(page, '#play', '#pause', least);
      assert.deepEqual(await pressPair(page, pointer, pause.from, pause.to, 'film'), ['play', 'pause']);
      if ((await state()).pause !== 'Resume') wrong.push(`${size}, ${pointer}: Watch, then Pause ${pause.px} px away, did not pause`);
      await page.waitForTimeout(600);
      const specs = await apart(page, '#explore', '#toggle', least);
      assert.deepEqual(await pressPair(page, pointer, specs.from, specs.to, 'sword'), ['explore', 'toggle']);
      if ((await state()).specs) await set('#toggle', 'sword');
      else wrong.push(`${size}, ${pointer}: Explore, then Specs ${specs.px} px away, did not open Specs`);
      await page.waitForTimeout(600);
    }
  });
  assert.deepEqual(wrong, []);
});

// What presses, what its click says it was where that is not the truth, how far the second half of a double strays,
// and how far off a second press is meant.
const POINTERS = [
  { pointer: 'mouse', stray: 3, moved: 17 },
  { pointer: 'mouse', says: null, stray: 3, moved: 17 },
  { pointer: 'pen', stray: 3, moved: 17 },
  { pointer: 'touch', stray: 12, moved: 24 },
  { pointer: 'touch', says: 'mouse', stray: 12, moved: 24 },
];
const TRADES = [
  { first: 'play', second: 'pause', before: ['#explore', 'sword'], view: 'film', did: (state) => state.pause === 'Resume' },
  { first: 'explore', second: 'toggle', before: ['#play', 'film'], view: 'sword', did: (state) => state.specs },
  { first: 'explore', second: 'serpent', before: ['#play', 'film'], view: 'sword', did: (state) => state.serpent === 'false' },
];

// A pair that a loaded machine delivered too slowly says nothing: press it again.
async function inTime(pair) {
  for (let left = 5; ; left--) {
    try { return await pair(); } catch (error) { if (!left || !/too slow to judge/.test(error.message)) throw error; }
  }
}

test('a second press is a double by what really pressed, not by what its click says', { timeout: 3 * TIMEOUT }, async () => {
  const wrong = [];
  const judged = new Set();
  await pressing(async ({ page, size, set, state }) => {
    for (const { first, second, before, view, did } of TRADES) {
      for (const { pointer, says = pointer, stray, moved } of POINTERS) {
        for (const least of [stray, moved]) {
          const meant = least === moved;
          let points = await apart(page, `#${first}`, `#${second}`, least);
          // The two do not overlap at this size, so a double cannot reach the second.
          if (!meant && points.px > stray + 1) continue;
          // The pen press that was lost: from inside Watch to the middle of Pause.
          if (size === '740x360' && second === 'pause' && moved === 17 && meant) {
            points = { px: 17, from: { x: 69, y: 332 }, to: { x: 52, y: 332 } };
          }
          const name = `${size}, ${pointer}${says === pointer ? '' : ` whose click says ${says}`}: ${first}, then ${second} ${Math.round(points.px)} px away`;
          await inTime(async () => {
            await set(...before);
            assert.deepEqual(await pressPair(page, pointer, points.from, points.to, view, says), [first, second], name);
          });
          const after = await state();
          assert.equal(after.view, view, name);
          if (did(after) !== meant) wrong.push(`${name}, was ${meant ? 'dropped' : 'obeyed'}`);
          judged.add(`${size} ${second} ${meant ? 'moved' : 'same spot'}`);
        }
      }
    }
    // What a finger pressed last is not carried into anything that is not a finger.
    const { from, to } = await apart(page, '#play', '#pause', 17);
    const pause = page.locator(`${host} #pause`);
    for (const [name, press] of Object.entries({
      'the keyboard': () => page.keyboard.press('Enter'),
      'a script click': () => pause.evaluate((button) => button.click()),
      'a click without a pointerdown': () => pause.evaluate((button, { x, y }) => button.dispatchEvent(
        new MouseEvent('click', { detail: 1, clientX: x, clientY: y, bubbles: true, composed: true, cancelable: true })), to),
      'a mouse': () => pressAt(page, 'mouse', to),
    })) {
      await inTime(async () => {
        await set('#explore', 'sword');
        await watchClicks(page);
        await pressAt(page, 'touch', from);
        await shows(page, 'film');
        await press();
        const hits = await page.evaluate(() => window.__hits);
        assert.deepEqual(hits.map(({ on, down }) => [on, down]), [['play', 'touch'], ['pause', name === 'a mouse' ? 'mouse' : null]], `${size}, ${name}`);
        assert.ok(hits[1].at - hits[0].at < 500, 'too slow to judge');
      });
      if ((await state()).pause !== 'Resume') wrong.push(`${size}: Watch by touch, then Pause by ${name}, was dropped`);
    }
  }, [[1280, 800], [740, 360], [390, 844]]);
  assert.deepEqual(wrong, []);
  // Every pair that exists: at 390x844 Pause and Specs lie clear of the button before them.
  assert.deepEqual([...judged].sort(), ['1280x800 pause moved', '1280x800 pause same spot', '1280x800 serpent moved', '1280x800 serpent same spot',
    '1280x800 toggle moved', '390x844 pause moved', '390x844 serpent moved', '390x844 toggle moved', '740x360 pause moved',
    '740x360 pause same spot', '740x360 serpent moved', '740x360 serpent same spot', '740x360 toggle moved',
    '740x360 toggle same spot']);
});

// Chrome driven over its own pipe, without a driver that keeps every tab "visible" whatever is in front.
async function ownChrome() {
  const binary = process.env.CHROME ?? (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
  const profile = await mkdtemp(join(temporary, 'profile-'));
  const chrome = spawn(binary, ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--no-first-run',
    '--enable-gpu', '--enable-webgl', '--ignore-gpu-blocklist', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
    'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const exited = new Promise((resolve) => chrome.once('exit', resolve));
  const waiting = new Map();
  let buffer = '';
  let next = 0;
  chrome.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    const messages = (buffer + chunk).split('\0');
    buffer = messages.pop();
    for (const message of messages.map((text) => JSON.parse(text))) waiting.get(message.id)?.(message);
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++next;
    waiting.set(id, ({ error, result }) => (error ? reject(new Error(`${method}: ${error.message}`)) : resolve(result)));
    chrome.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });
  return { send, async close() { chrome.kill(); await exited; } };
}

// Longer than one wait below, so that a stuck step fails with its own name, also on a loaded machine.
test('the film clock keeps wall time on a cold first run and after a hidden tab', { timeout: 3 * TIMEOUT }, async () => {
  const chrome = await ownChrome();
  try {
    const { send } = chrome;
    const { targetInfos } = await send('Target.getTargets');
    const study = targetInfos.find((target) => target.type === 'page').targetId;
    const { sessionId } = await send('Target.attachToTarget', { targetId: study, flatten: true });
    const run = async (expression) => (await send('Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true }, sessionId)).result.value;
    const until = async (expression, what) => {
      const end = Date.now() + 120_000;
      while (!(await run(expression))) {
        assert.ok(Date.now() < end, what);
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    };
    await send('Page.navigate', { url: server.origin }, sessionId);
    await until(`!!document.querySelector('${ready}')`, 'the study did not load');
    // Each drawn frame of the shot: when the browser called for it, and the film's time then.
    await run(`(() => {
      const root = document.getElementById('serpent-katana').shadowRoot;
      const progress = root.getElementById('progress');
      const frame = window.requestAnimationFrame.bind(window);
      let entered = 0;
      window.requestAnimationFrame = (callback) => frame((time) => { entered = performance.now(); callback(time); });
      window.frames_ = [];
      window.marks = [];
      new MutationObserver(() => window.frames_.push([entered, progress.value])).observe(progress, { attributes: true });
      document.addEventListener('visibilitychange', () => window.marks.push([document.visibilityState, performance.now(), progress.value]));
      root.getElementById('play').click();
    })()`);
    await until('window.frames_.length >= 8', 'the shot did not start');
    const cold = (await run('window.frames_')).slice(0, 8);
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', newWindow: false });
    await send('Target.activateTarget', { targetId });
    await until("document.visibilityState === 'hidden'", 'the tab was not hidden');
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await send('Target.activateTarget', { targetId: study });
    await until("window.marks.some(([state]) => state === 'visible')", 'the tab did not come back');
    await until(`window.frames_.filter(([at]) => at >= window.marks.at(-1)[1]).length >= 6`, 'the shot did not go on');
    const { marks, frames } = await run('({ marks: window.marks, frames: window.frames_ })');
    const [[, , left], [, back]] = marks.slice(-2);
    const returned = [[back, left], ...frames.filter(([at]) => at >= back).slice(0, 6)];
    assert.equal(cold[0][1], 0, 'the first frame is the start of the shot');
    const wrong = [];
    for (const [name, samples] of [['cold load', cold], ['after a hidden tab', returned]]) {
      // Film seconds gained beyond the seconds that passed: at most the clock's rounding.
      const ahead = samples.slice(1).map(([at, film], index) => film - samples[index][1] - (at - samples[index][0]) / 1000);
      if (Math.max(...ahead) >= 0.02) wrong.push(`${name}: the film ran ahead of the clock by ${Math.max(...ahead).toFixed(3)} s, `
        + JSON.stringify(samples.map(([at, film]) => [Math.round(at - samples[0][0]), Number(film.toFixed(4))])));
    }
    assert.deepEqual(wrong, []);
    const span = (cold.at(-1)[0] - cold[0][0]) / 1000;
    const longest = Math.max(...cold.slice(1).map(([at], index) => at - cold[index][0])) / 1000;
    // It does not fall behind either, unless a frame took longer than the quarter second the clock allows one.
    if (longest <= 0.25) assert.ok(Math.abs(cold.at(-1)[1] - span) < 0.02, `${cold.at(-1)[1]} s of film in ${span} s`);
  } finally { await chrome.close(); }
});
