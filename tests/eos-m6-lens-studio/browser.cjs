// Exercise the real gallery, including the production bundle. No test hooks in the viewer.
const assert = require('node:assert/strict');
const { launch, root } = require('./driver.cjs');
const route = '#/demo/eos-m6-lens-studio';
const mount = '#eos-m6-lens-studio';
const ready = mount + '[data-ready="yes"]';
// Vite's "?import&url" module is a JS URL export. Intercept only the data transfer.
const assembly = /\/surfaces(?:-[^/?]+)?\.bin$/;
const id = 'eos-m6-lens-studio';
const archiveCard = `.archive-card[data-archive-id="${id}"]`;
const pathUrl = new URL(`/demo/${id}/`, root).href;

async function visit(browser, width, height, run) {
  const mobile = width < 600;
  const ctx = await browser.newContext({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    deviceScaleFactor: mobile ? 3 : 1,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await ctx.route('**/*', (request) => {
    const url = new URL(request.request().url());
    if (url.origin === root.origin || ['data:', 'blob:'].includes(url.protocol)) return request.continue();
    return request.abort();
  });
  try {
    if (process.env.DEBUG_CAMERA) {
      page.on('framenavigated', (frame) => console.debug('Navigated', frame.url().slice(0, 110)));
      page.on('pageerror', (error) => console.debug('Page error', error));
    }
    await run(page);
    assert.deepEqual(errors, []);
    console.log('PASS', run.name, width, height);
  } finally {
    await ctx.close();
  }
}

async function archiveNavigation(page) {
  let loads = 0;
  page.on('request', (request) => {
    if (assembly.test(request.url())) loads++;
  });
  await page.goto(root.href, { waitUntil: 'domcontentloaded' });
  const card = page.locator(archiveCard);
  await card.waitFor({ state: 'attached' });
  const title = await page.title();
  await page.locator('[data-archive-filter=character]').click();
  await card.waitFor({ state: 'hidden' });
  await page.locator('[data-archive-filter=object]').click();
  await card.scrollIntoViewIfNeeded();
  await card.locator('img').evaluate((image) => image.decode());
  assert.equal(loads, 0, 'the gallery should only request the preview');
  await card.click();
  await page.locator(ready).waitFor();
  assert.equal(page.url(), pathUrl);
  assert.equal(loads, 1);
  assert.match(await page.title(), /EOS M6/);
  assert.equal(await page.locator(mount + ' iframe').count(), 0);
  await page.goBack();
  await page.locator(archiveCard).waitFor({ state: 'attached' });
  assert.equal(await page.locator(mount).count(), 0);
  assert.equal(await page.title(), title);
  await page.goForward();
  await page.locator(ready).waitFor();
  assert.equal(page.url(), pathUrl);
  await page.locator(mount + ' .brand').click();
  await page.locator('#wb-open-palette').click();
  await page.locator('#pal-input').fill('EOS M6');
  await page.locator('#pal-option-eos-m6-lens-studio').waitFor();
  await page.keyboard.press('Enter');
  await page.locator(ready).waitFor();
  assert.equal(await page.locator(mount).count(), 1);
}

async function teardown(page) {
  await page.goto(root.href, { waitUntil: 'domcontentloaded' });
  await page.locator(archiveCard).waitFor({ state: 'attached' });
  const mark = await page.evaluate(() => (window.__lensTeardownMarker = Math.random()));
  await page.evaluate((route) => { location.hash = route; }, route);
  await page.locator(ready).waitFor();
  const gl = await page.locator(mount + ' #scene').evaluateHandle((canvas) => canvas.getContext('webgl2'));
  try {
    await page.locator(mount + ' #tour').click();
    await page.evaluate(() => { location.hash = '#/'; });
    await page.locator(mount).waitFor({ state: 'detached' });
    await page.waitForFunction((context) => context.isContextLost(), gl);
    assert.equal(await page.evaluate(() => window.__lensTeardownMarker), mark);
  } finally { await gl.dispose(); }
}

async function interact(page) {
  const touch = page.viewportSize().width < 600;
  const find = (selector) => page.locator(mount + ' ' + selector);
  const press = async (selector) => {
    const button = find(selector);
    if (touch) await button.tap();
    else await button.click();
  };
  const action = (key) => press('[data-do="' + key + '"]');
  const part = async (id) => {
    await press('#tools');
    await action('list');
    await press('[data-inspect="' + id + '"]');
    const canvas = await find('#detail-image').elementHandle();
    // A visible canvas alone misses a disabled depth pass and a blank crop.
    await page.waitForFunction(
      (c) => {
        const rgba = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let occupied = 0,
          low = 255,
          high = 0;
        for (let i = 0; i < rgba.length; i += 28) {
          if (rgba[i + 3] <= 171) continue;
          low = Math.min(low, rgba[i + 1]);
          high = Math.max(high, rgba[i + 1]);
          occupied++;
        }
        return occupied * 28 > rgba.length * 0.02 && high - low > 8;
      },
      canvas,
      { timeout: 5000 },
    );
    await canvas.dispose();
  };
  const close = async () => {
    await action('close');
    await find('#panel').waitFor({ state: 'hidden' });
  };
  await page.goto(new URL(route, root).href);
  await page.locator(ready).waitFor();
  const box = await find('#scene').boundingBox();
  for (const [key, value] of Object.entries(page.viewportSize())) assert.ok(Math.abs(box[key] - value) < 1);
  assert.equal(await find('#markers button:visible').count(), 3);
  assert.equal(await page.getByRole('group', { name: 'Detail markers' }).getByRole('button').count(), 3);
  assert.equal(await find('#dock canvas').count(), 3);
  assert.equal(await find('#panel').isVisible(), false);
  assert.equal(await find('#scan, #bloom').count(), 0);
  const scene = await find('#scene').elementHandle();
  const expectOpacity = (expected) =>
    page.waitForFunction(
      ({ node, value }) => getComputedStyle(node).opacity === value,
      { node: scene, value: expected },
      { timeout: 2000 },
    );
  await expectOpacity('1');
  const tools = await find('#tools').boundingBox();
  assert.ok(tools.x > box.width * 0.75, 'the utilities stay on the right');
  await press('#tools');
  const dissolve = find('[data-do=dissolve]');
  await action('dissolve');
  await dissolve.getByText('Restore').waitFor();
  await expectOpacity('0');
  await action('dissolve');
  await dissolve.getByText('Dissolve').waitFor();
  await expectOpacity('1');
  await action('dissolve');
  await dissolve.getByText('Restore').waitFor();
  await close();
  await expectOpacity('1');
  await scene.dispose();
  await press('[data-part=finder]');
  await action('finder');
  await close();
  await part('finder');
  await find('[data-do=finder]').getByText('Attach EVF').waitFor();
  await action('finder');
  await close();
  await press('#mount');
  await part('sensor');
  await action('more');
  await close();
  await page.getByRole('button', { name: 'Detach lens', exact: true }).waitFor();
  await part('hood');
  await action('hood');
  await close();
  for (const lens of ['kit', 'prime', 'macro']) {
    await press('[data-lens="' + lens + '"]');
    await find('[data-lens="' + lens + '"][aria-pressed=true]').waitFor();
    assert.equal(await find('[data-lens][aria-pressed=true]').count(), 1);
  }
  await part('hood');
  await find('[data-do=hood]').getByText('Remove hood').waitFor();
  await action('hood');
  await close();
  await press('#tools');
  await action('compare');
  await find('select[data-compare=B]').selectOption('prime');
  await find('#compare-name-1').filter({ hasText: /22mm/ }).waitFor();
  await action('close-extra');
  await press('#tools');
  await action('viewer');
  await find('[data-input=aperture]').focus();
  await page.keyboard.press('End');
  assert.ok(Number(await find('[data-input=aperture]').inputValue()) >= 16);
  await action('close-extra');
  await part('lcd');
  // Count illuminated red meter pixels in the actual off-screen render.
  // A dark LCD and the painted record button must not satisfy the check.
  const meter = async (on) => {
    const canvas = await find('#detail-image').elementHandle();
    await page.waitForFunction(
      ({ c, on }) => {
        const rgba = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let red = 0;
        for (let i = 0; i < rgba.length; i += 16) {
          if (rgba[i] > 155 && rgba[i] > 2 * rgba[i + 1] && rgba[i + 3] > 180) red++;
        }
        return red * 16 > rgba.length * 0.004 === on;
      },
      { c: canvas, on },
      { timeout: 5000 },
    );
    await canvas.dispose();
  };
  await meter(false);
  await action('tilt');
  await meter(true);
  await action('tilt');
  await meter(false);
  await close();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await press('#mount');
  await press('[data-lens=kit]');
  await press('[data-lens=prime]');
  await find('[data-lens=prime][aria-pressed=true]').waitFor();
  await press('#tour');
  await page.getByRole('button', { name: 'Stop tour' }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Play tour' }).waitFor({ timeout: 3000 });
}

async function abortDuringLoad(page) {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const started = page.waitForRequest(assembly);
  await page.route(
    assembly,
    async (request) => {
      await gate;
      await request.continue().catch(() => {});
    },
    { times: 1 },
  );
  try {
    await page.goto(new URL(route, root).href, { waitUntil: 'domcontentloaded' });
    await started;
    await page.locator(mount + ' .brand').click();
    await page.locator(mount).waitFor({ state: 'detached' });
  } finally {
    release();
  }
  const card = page.locator(archiveCard);
  await card.waitFor({ state: 'attached' });
  assert.equal(await page.locator(mount).count(), 0);
  await page.route(
    assembly,
    (request) => request.fulfill({ status: 503, body: 'Simulated missing asset' }),
    { times: 1 },
  );
  await card.click();
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.locator(ready).waitFor();
  assert.equal(await page.locator(mount).count(), 1);
}

(async () => {
  const browser = await launch();
  try {
    await visit(browser, 1440, 900, archiveNavigation);
    await visit(browser, 1440, 900, teardown);
    for (const [w, h] of [
      [1440, 900],
      [1280, 800],
      [390, 844],
    ])
      await visit(browser, w, h, interact);
    await visit(browser, 1280, 800, abortDuringLoad);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
