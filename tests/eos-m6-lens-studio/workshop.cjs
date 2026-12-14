// Runs through the gallery on dev and production. No private state or
// unbundled modules are used here. Keep GPU validation enabled in CI.
const assert = require('node:assert/strict');
const { root, launch } = require('./driver.cjs');
const host = '#eos-m6-lens-studio';
const route = '#/demo/eos-m6-lens-studio';

async function visit(browser, w, h) {
  const touch = w < 600;
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    serviceWorkers: 'block',
    hasTouch: touch,
    isMobile: touch,
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /THREE\.|GL_INVALID|WebGL|shader/i.test(msg.text()))
      errors.push(msg.text().slice(0, 120));
  });
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin === root.origin || ['blob:', 'data:'].includes(u.protocol)) return route.continue();
    errors.push('Unexpected external request');
    return route.abort();
  });
  const find = (s) => page.locator(host + ' ' + s);
  const press = async (s) => (touch ? find(s).tap() : find(s).click());
  const action = (k) => press('[data-do="' + k + '"]');
  const ready = async () =>
    page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))),
    );
  const expectText = async (s, label) => {
    const loc = find(s);
    await loc.waitFor({ state: 'visible' });
    await page.waitForFunction(([n, v]) => n.textContent.trim() === v, [await loc.elementHandle(), label]);
  };
  const actText = (id, label) => expectText('[data-do="' + id + '"] span', label);
  const tools = async (name) => {
    await press('#tools');
    await action(name);
  };
  const part = async (name) => {
    await tools('list');
    await press('[data-inspect="' + name + '"]');
    await find('#detail-image').waitFor();
    await ready();
  };
  const close = async () => {
    await action('close');
    await find('#panel').waitFor({ state: 'hidden' });
  };
  const ink = async (s) => {
    await ready();
    return find(s).evaluate((c) => {
      const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let occupied = 0,
        high = 0,
        low = 255,
        hash = 0;
      for (let i = 0; i < data.length; i += 28) {
        if (data[i + 3] < 80) continue;
        occupied++;
        high = Math.max(high, data[i + 1]);
        low = Math.min(low, data[i + 1]);
        hash = (Math.imul(hash, 31) + data[i] + 2 * data[i + 1] + data[i + 2]) >>> 0;
      }
      return { occupied, range: high - low, hash, w: c.width, h: c.height };
    });
  };
  const view = async (s) => {
    const v = await ink(s);
    assert.ok(v.occupied > 48 && v.range > 8, s + ' empty ' + JSON.stringify(v));
    return v.hash;
  };
  const verifyBounds = async () => {
    await ready();
    const overflow = await page.evaluate((id) => {
      const r = document.querySelector(id).shadowRoot;
      const visible = Array.from(
        r.querySelectorAll(
          '#sequence,#sequence button,#sequence select,#component,#table-commands,#table-commands button,header,footer,#extra,#panel',
        ),
      ).filter((n) => n.offsetWidth > 0 && getComputedStyle(n).visibility !== 'hidden');
      return visible
        .filter((n) => {
          const b = n.getBoundingClientRect();
          return b.left < -1 || b.right > innerWidth + 1 || b.top < -1 || b.bottom > innerHeight + 1;
        })
        .map((n) => [n.id || n.dataset.do || n.tagName, n.getBoundingClientRect().toJSON()]);
    }, host);
    assert.deepEqual(overflow, []);
  };
  async function missingLens() {
    await tools('viewer');
    await action('shutter');
    await ready();
    assert.equal(await find('#saved-frame canvas').count(), 0, 'A detached lens produced a photo');
    assert.ok(await find('#flower').isVisible());
    assert.notEqual(await find('#sr').textContent(), 'Shutter released');
    assert.equal(await find('#toast').textContent(), 'Mount a lens to take a photo');
    await action('close-extra');
  }
  async function verifyFraming(lens) {
    await press('[data-lens=' + lens + ']');
    await tools('viewer');
    await ready();
    // Measure the image that survives clipping, including CSS layout and
    // transforms. The 3:2 source layers should fill the same field as the JPEG.
    const preview = await find('#flower').evaluate((el) => {
      const screen = el.parentElement.getBoundingClientRect();
      const canvas = el.querySelector('canvas');
      const plane = canvas.getBoundingClientRect();
      return {
        width: screen.width,
        height: screen.height,
        cropX: plane.width / screen.width,
        cropY: plane.height / screen.height,
        dx: plane.left + plane.width / 2 - screen.left - screen.width / 2,
        dy: plane.top + plane.height / 2 - screen.top - screen.height / 2,
      };
    });
    assert.ok(
      Math.abs(preview.width - 1.5 * preview.height) < 1,
      'Preview is not a 3:2 sensor frame ' + JSON.stringify(preview),
    );
    const expected = lens === 'macro' ? 1.49 : 1.04;
    assert.ok(
      Math.abs(preview.cropX - expected) < 0.005 && Math.abs(preview.cropY - expected) < 0.005,
      lens + ' preview crop',
    );
    assert.ok(Math.abs(preview.dx) < 1 && Math.abs(preview.dy) < 1, lens + ' off-centre image');
    // Compare rendered pixels as well as the CSS bounds. A saved crop can
    // drift independently even if the preview has the expected aspect ratio.
    const visible = await find('#flower').locator('..').screenshot({
      style: '#aim, .finder-grid, #hud, #hud-name { visibility: hidden !important; }',
    });
    await action('shutter');
    const saved = await ink('#saved-frame canvas');
    const difference = await find('#saved-frame canvas').evaluate(async (shot, png) => {
      const live = new Image();
      live.src = 'data:image/png;base64,' + png;
      await live.decode();
      const c = document.createElement('canvas');
      c.width = 300;
      c.height = 200;
      const ctx = c.getContext('2d');
      const sample = (image) => {
        ctx.drawImage(image, 0, 0, c.width, c.height);
        return ctx.getImageData(3, 3, 294, 194).data;
      };
      const a = sample(live);
      const b = sample(shot);
      let error = 0;
      for (let i = 0; i < a.length; i++) if (i % 4 !== 3) error += Math.abs(a[i] - b[i]);
      return error / (a.length * 0.75);
    }, visible.toString('base64'));
    assert.ok(difference < 10, lens + ' mean channel difference ' + difference);
    assert.deepEqual([saved.w, saved.h], [1440, 960]);
    assert.ok(saved.range > 110);
    await action('close-extra');
    if (lens === 'macro') {
      await tools('viewer');
      await press('#plus');
      await page.waitForFunction(
        ([el, threshold]) => el.getBoundingClientRect().width > threshold,
        [await find('#flower').elementHandle(), preview.width * expected * 1.1],
      );
      // With reduced motion, the live field must match the new scale on
      // the very first render, even if a second zoom arrives immediately.
      const ratio = await find('#flower').evaluate(async (field) => {
        const before = field.getBoundingClientRect().width;
        field.getRootNode().getElementById('plus').click();
        await new Promise(requestAnimationFrame);
        return field.getBoundingClientRect().width / before;
      });
      assert.ok(ratio > 1.1, 'The first frame after zoom still shows the previous crop');
      await action('shutter');
      assert.equal((await ink('#saved-frame canvas')).hash, saved.hash, 'Magnification changed the exposure');
      await action('close-extra');
    }
  }
  try {
    await page.goto(new URL(route, root).href);
    await page.locator(host + '[data-ready=yes]').waitFor({ timeout: 26000 });
    await ready();
    await missingLens();
    await part('battery');
    const shut = await view('#detail-image');
    const lock = find('[data-input=interlock]');
    await lock.press('End');
    await actText('hatch', 'Close hatch');
    assert.notEqual(await view('#detail-image'), shut);
    await action('cell');
    await actText('cell', 'Insert battery');
    await action('card');
    await actText('card', 'Insert card');
    await action('hatch');
    await actText('hatch', 'Open hatch');
    await actText('card', 'Eject card');
    await actText('cell', 'Eject battery');
    await close();
    for (const [p, k] of [
      ['microphone', 'audio'],
      ['terminals', 'remote'],
      ['flash', 'pop'],
      ['power', 'power'],
      ['switches', 'af-switch'],
    ]) {
      await part(p);
      const before = await view('#detail-image');
      await action(k);
      assert.notEqual(await view('#detail-image'), before, p + ' did not move');
      if (p === 'terminals') await action('press-wifi');
      await action(k);
      await close();
    }
    await part('electronics');
    await view('#detail-image');
    await action('circuit');
    await expectText('#component-title', 'Logic board');
    await view('#component-image');
    await action('seq-exit');
    await part('base');
    await action('inspect-screw');
    await expectText('#component-title', 'Base screw 1');
    const fitted = await view('#component-image');
    await action('seq-toggle');
    await actText('seq-toggle', 'Install');
    assert.notEqual(await view('#component-image'), fitted);
    await action('seq-toggle');
    await actText('seq-toggle', 'Remove');
    assert.equal(await view('#component-image'), fitted);
    await action('seq-seat');
    await verifyBounds();
    await action('seq-exit');
    await tools('bench');
    await verifyBounds();
    const count = () => find('#playhead').textContent();
    const max = Number((await count()).split('/')[1]);
    assert.ok(max >= 450);
    assert.equal(await count(), '0 / ' + max);
    await action('seq-parts');
    await find('#piece-filter').fill('Iris leaf');
    await expectText('#component-title', 'Iris leaf 1');
    await view('#component-image');
    await action('seq-toggle');
    await actText('seq-toggle', 'Remove');
    assert.equal(await count(), '1 / ' + max);
    await action('seq-next-part');
    await expectText('#component-title', 'Iris leaf 2');
    await find('#piece-filter').fill('Nothing with this name');
    await expectText('#component-title', 'No matches');
    assert.ok(await find('[data-do=seq-toggle]').isDisabled());
    await find('#piece-filter').fill('base screw');
    assert.equal(await find('#piece-index option').count(), 6);
    await action('seq-dismiss');
    await action('seq-complete');
    await expectText('#playhead', max + ' / ' + max);
    await action('seq-parts');
    await find('#piece-filter').fill('sole plate');
    await expectText('#component-title', 'Sole plate');
    await action('seq-toggle');
    await expectText('#playhead', max - 7 + ' / ' + max);
    await find('#piece-filter').fill('base screw 6');
    await action('seq-toggle');
    await expectText('#playhead', max - 5 + ' / ' + max);
    await action('seq-dismiss');
    await action('seq-complete');
    await action('seq-previous');
    await expectText('#playhead', max - 1 + ' / ' + max);
    await action('seq-next');
    await expectText('#playhead', max + ' / ' + max);
    await action('seq-dismiss');
    await action('seq-reverse');
    await ready();
    await action('seq-reverse');
    assert.ok(+(await find('#scrub').inputValue()) < 41);
    await action('seq-loose');
    await action('seq-run');
    await ready();
    await action('seq-run');
    assert.ok(+(await find('#scrub').inputValue()) > 0);
    await page.keyboard.press('Escape');
    await find('#sequence').waitFor({ state: 'hidden' });
    await press('#mount');
    for (const lens of ['prime', 'kit', 'macro']) await verifyFraming(lens);
    await part('adapter');
    await action('press-lensKey');
    await actText('press-lensKey', 'Attach EF lens');
    await close();
    await missingLens();
    await part('adapter');
    await action('press-lensKey');
    await actText('press-lensKey', 'Release EF lens');
    await close();
    await part('controls');
    for (const key of ['ae', 'af', 'record', 'info', 'wheel', 'set', 'menu']) await action('press-' + key);
    await close();
    await part('shutter');
    await action('shutter');
    assert.equal(await find('#sr').textContent(), 'Shutter released');
    await action('photo');
    const frame = await ink('#saved-frame canvas');
    assert.deepEqual([frame.w, frame.h], [1440, 960]);
    assert.ok(frame.range > 110);
    if (w === 1440) {
      const [file] = await Promise.all([page.waitForEvent('download'), action('save')]);
      assert.equal(file.suggestedFilename(), 'EOS-M6-studio-simulation.jpg');
      const jpg = require('node:fs').readFileSync(await file.path());
      assert.ok(
        jpg.length > 10000 && jpg.readUInt16BE(0) === 0xffd8 && jpg.readUInt16BE(jpg.length - 2) === 0xffd9,
      );
      await file.delete();
    }
    await action('plus');
    await verifyBounds();
    await action('close-extra');
    await tools('viewer');
    await find('[data-input=view-focus]').press('End');
    await action('shutter');
    await find('#saved-frame canvas').waitFor();
    assert.notEqual((await ink('#saved-frame canvas')).hash, frame.hash);
    await action('close-extra');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await press('#tour');
    await action('seq-run');
    await verifyBounds();
    const jump = async (value) => {
      await find('#chapter').selectOption(String(value));
      await ready();
      assert.ok(Math.abs(+(await find('#scrub').inputValue()) - value) < 0.1);
    };
    for (const at of [7, 18.1, 26.1, 39.5, 41, 47.4, 54.3, 61, 67.9, 72.3, 74, 77.6, 2.5]) await jump(at);
    await action('seq-next');
    await action('seq-previous');
    await action('seq-run');
    await press('#tour');
    await find('#sequence').waitFor({ state: 'hidden' });
    await press('#tour');
    await press('[data-lens=prime]');
    await find('#sequence').waitFor({ state: 'hidden' });
    assert.equal(await find('[data-lens=prime]').getAttribute('aria-pressed'), 'true');
    await press('#tour');
    await page.keyboard.press('Escape');
    await find('#sequence').waitFor({ state: 'hidden' });
    assert.equal(await find('#tour').getAttribute('aria-label'), 'Play tour');
    if (w === 1440) {
      // Reload without a previous manual photograph. Emulate the first
      // frame after tab suspension landing beyond the end of the film.
      await page.goto('about:blank');
      const start = new Date('2026-01-01T00:00:00Z');
      await page.clock.install({ time: start });
      await page.goto(new URL(route, root).href);
      await page.locator(host + '[data-ready=yes]').waitFor({ timeout: 26000 });
      await page.clock.pauseAt(new Date(+start + 40000));
      const activate = (selector) => find(selector).evaluate((button) => button.click());
      await activate('#tour');
      await page.clock.fastForward(73050);
      assert.equal(await find('#tour').getAttribute('aria-label'), 'Stop tour');
      await page.clock.fastForward(10200);
      await page.clock.runFor(66);
      assert.equal(await find('#tour').getAttribute('aria-label'), 'Play tour');
      await activate('#tools');
      await page.clock.runFor(352);
      await activate('[data-do=photo]');
      assert.deepEqual(await find('#saved-frame canvas').evaluate((c) => [c.width, c.height]), [1440, 960]);
      assert.match(await find('#settings').textContent(), /^180 mm/);
      console.log('PASS photograph retained when the final frames of the tour are skipped');
    }
    assert.deepEqual(errors, []);
    console.log('PASS service controls, table, reverse, capture, chapters and cancel', w, h);
  } catch (error) {
    console.error(
      'While testing',
      w,
      h,
      'scene',
      await find('#room')
        .evaluate((n) => [
          n.dataset.work,
          n.dataset.exhibit,
          n.querySelector('#panel-title')?.textContent,
          n.querySelector('#playhead')?.textContent,
        ])
        .catch(() => null),
      errors.slice(0, 1),
    );
    throw error;
  } finally {
    await ctx.close();
  }
}
async function run() {
  const browser = await launch();
  try {
    for (const [w, h] of [
      [1440, 900],
      [1280, 800],
      [390, 844],
    ])
      await visit(browser, w, h);
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
