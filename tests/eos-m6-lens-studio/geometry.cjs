// Measure the actual stage in a fresh browser context. This test uses fixed poses
// and silhouette annotations from the references used for fitting the study.
// The viewer exposes no test API. The production bundle is checked by browser.cjs.
const assert = require('node:assert/strict');
const { launch, root } = require('./driver.cjs');
const input = require('./projections.json');
const base = root.origin;
const rows = {};
async function run() {
  const browser = await launch();
  try {
    const page = await browser.newPage({
      offline: false,
      serviceWorkers: 'block',
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 240)));

    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === base && url.pathname === '/__m6-fit')
        return route.fulfill({ contentType: 'text/plain', body: '' });
      if (url.origin === base || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
      errors.push('Unexpected remote request');
      return route.abort();
    });
    await page.goto(base + '/__m6-fit');
    const studio = await page.evaluateHandle(async () => {
      const [{ StudioDom }, { makeStage }, { Studio }] = await Promise.all([
        import('/src/eos-m6-lens-studio/dom.ts'),
        import('/src/eos-m6-lens-studio/stage.ts'),
        import('/src/eos-m6-lens-studio/studio.ts'),
      ]);
      const dom = new StudioDom();
      document.body.replaceChildren(dom.host);
      const app = new Studio(await makeStage(dom, new AbortController().signal));
      app.start();
      return app;
    });
    const mechanical = await studio.evaluate((a) => {
      const r = a.stage.rig;
      const out = {};
      for (const lens of ['macro', 'prime', 'kit']) {
        a.action('reset');
        a.lens(lens);
        a.action('mount');
        a.render();
        const vertices = r.cast.ray.origin.clone();
        let end = -Infinity,
          low = Infinity,
          high = -Infinity,
          radial = 0,
          count = 0;
        for (const c of r.components) {
          if (c.assembly !== lens || !c.mesh.visible || c.joint === 'adapter') continue;
          const pos = c.mesh.geometry.attributes.position;
          for (let j = 0; j < pos.count; j++) {
            vertices.fromBufferAttribute(pos, j).applyMatrix4(c.mesh.matrixWorld);
            end = Math.max(end, vertices.z);
            low = Math.min(low, vertices.x);
            high = Math.max(high, vertices.x);
          }
          radial = Math.max(radial, Math.hypot(c.mesh.position.x, c.mesh.position.y));
          count += pos.count;
        }
        const fixed = (n) => Math.round(n * 1000) / 1000;
        out[lens] = {
          vertices: count,
          frontFromCameraMm: fixed(end),
          widthMm: fixed(high - low),
          axisDriftMm: fixed(radial),
          adapters: r.components.filter((c) => c.mesh.visible && c.joint === 'adapter').length,
        };
      }
      return out;
    });
    const assemblies = {
      macro: [26 + 186.6, 82.5, 1],
      kit: [44.5 + 20.87, 60.9, 0],
      prime: [23.7, 60.9, 0],
    };
    for (const [key, [end, width, count]] of Object.entries(assemblies)) {
      const r = mechanical[key];
      assert.ok(Math.abs(r.frontFromCameraMm - end) < 0.1, key + ' flange length');
      assert.ok(Math.abs(r.widthMm - width) < 0.1, key + ' diameter');
      assert.equal(r.adapters, count);
      assert.equal(r.axisDriftMm, 0);
      console.log(key, r);
    }
    for (const [key, view] of Object.entries(input)) {
      rows[key] = await studio.evaluate(async (a, v) => {
        const {
          camera: { basis, depth, center, focalPixels },
          viewport: [width, height],
          samples,
        } = v;
        const rgba = Uint8Array.from(atob(v.maskDeflateBase64), (c) => c.charCodeAt(0));
        const mask = new Uint8Array(
          await new Response(
            new Blob([rgba]).stream().pipeThrough(new DecompressionStream('deflate')),
          ).arrayBuffer(),
        );
        if (mask.length !== width * height * samples * samples) throw Error('Reference size');
        const s = a.stage;
        a.action('reset');
        a.lens(v.lens || 'prime');
        if (v.lens) a.action('mount');
        a.action('finder');
        a.range('tilt', v.lcd);
        a.render();
        const camera = s.camera.clone();
        const optical = camera.position.clone().fromArray(basis[2]);
        camera.position.fromArray(center);
        camera.up.fromArray(basis[1]);
        camera.lookAt(camera.position.clone().sub(optical));
        camera.near = Math.max(16, depth - 105);
        camera.far = depth + 160;
        camera.fov = (Math.atan(height / focalPixels / 2) * 360) / Math.PI;
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        s.renderer.setSize(width * 2, height * 2, false);
        s.renderer.setClearColor(0, 0);
        s.ring.visible = false;
        if (!v.lens)
          for (const part of s.rig.components) if (part.assembly !== 'camera') part.mesh.visible = false;
        s.renderer.render(s.rig.scene, camera);
        const buf = document.createElement('canvas');
        buf.width = width * 2;
        buf.height = height * 2;
        const ctx = buf.getContext('2d');
        ctx.drawImage(s.canvas, 0, 0);
        const px = ctx.getImageData(0, 0, buf.width, buf.height).data;
        const occupied = (x, y) => Number(px[(y * buf.width + x) * 4 + 3] > 127);
        let union = 0,
          intersection = 0,
          area = 0,
          index = 0;
        for (let y = 0; y < height * samples; y++)
          for (let x = 0; x < width * samples; x++) {
            const target = mask[index++];
            const u = x * 2,
              h = y * 2;
            const actual =
              samples === 2
                ? occupied(x, y)
                : Number(
                    occupied(u, h) + occupied(u + 1, h) + occupied(u, h + 1) + occupied(u + 1, h + 1) >= 2,
                  );
            area += target;
            intersection += target & actual;
            union += target | actual;
          }
        return { targetArea: area, intersection, union, iou: +(intersection / union).toFixed(6) };
      }, view);
      assert.equal(rows[key].targetArea, view.targetArea);
      console.log(key, rows[key]);
      assert.ok(rows[key].iou >= view.previousIoU, 'The fit regressed on ' + key);
    }

    await studio.evaluate((a) => a.dispose());
    await studio.dispose();
    assert.deepEqual(errors, []);
    console.log('PASS optics and reference fit');
  } finally {
    await browser.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
