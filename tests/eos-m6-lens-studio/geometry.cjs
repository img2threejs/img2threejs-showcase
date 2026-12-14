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

    // A silhouette cannot detect a crushed letter or the old shadow
    // baked into the metal behind it. Sample the actual rendered ink in
    // its local print plane. Use known physical widths, no automatic fit.
    const results = await studio.evaluate(async (a) => {
      const { neutralPose } = await import('/src/eos-m6-lens-studio/rig.ts');
      const s = a.stage,
        rig = s.rig,
        cam = s.camera.clone();
      rig.arrange('macro', { ...neutralPose(), finder: 1 });
      for (const c of rig.components) if (c.assembly !== 'camera') c.mesh.visible = false;
      s.ring.visible = false;
      cam.clearViewOffset();
      const buffer = document.createElement('canvas'),
        W = (buffer.width = 1440),
        H = (buffer.height = 960);
      const ctx = buffer.getContext('2d', { willReadFrequently: true });
      const w = 900,
        h = 208;
      ctx.save();
      ctx.scale(4, 4);
      ctx.fill(new Path2D(s.dom.get('wordmark').getAttribute('d')), 'evenodd');
      ctx.restore();
      const source = ctx.getImageData(0, 0, w, h).data;
      s.renderer.setSize(W, H, false);
      s.renderer.setClearColor(0x999999, 1);
      cam.aspect = W / H;
      cam.near = 100;
      cam.far = 1300;
      cam.zoom = 1;
      const report = [];
      for (const [joint, x, y, z, width, incline] of [
        ['deck', 27.88, 30.9, -3.73, 21.1, -0.166],
        ['finder', -0.205, 54.059, -4.49, 13.05, 0],
      ]) {
        const centre = rig.point(joint, [x, y, z]);
        const p = centre.clone();
        cam.fov = (2 * Math.atan((width * 0.801) / 1600) * 180) / Math.PI;
        cam.updateProjectionMatrix();
        for (const [yaw, pitch] of [
          [0, 0],
          [39, 32],
          [-35, 8],
        ]) {
          const u = (yaw * Math.PI) / 180,
            v = (pitch * Math.PI) / 180;
          cam.position
            .set(Math.sin(u) * Math.cos(v), Math.sin(v), Math.cos(u) * Math.cos(v))
            .multiplyScalar(800)
            .add(centre);
          cam.lookAt(centre);
          cam.updateMatrixWorld(true);
          s.renderer.render(rig.scene, cam);
          ctx.drawImage(s.canvas, 0, 0);
          const frame = ctx.getImageData(0, 0, W, H).data;
          let intersection = 0,
            union = 0,
            dark = 0,
            samples = 0;
          for (let j = 0; j < h; j++) {
            const silver = [];
            const dy = ((h / 2 - j - 0.5) * width) / w;
            for (let i = 0; i < w; i++) {
              p.set(((i + 0.5 - w / 2) * width) / w, dy, incline * dy)
                .add(centre)
                .project(cam);
              const col = Math.floor(((1 + p.x) * W) / 2),
                row = Math.floor(((1 - p.y) * H) / 2);
              const g = frame[(row * W + col) * 4 + 1];
              const ink = joint === 'deck' ? g < 65 : g > 150;
              const ref = source[(j * w + i) * 4 + 3] >= 128;
              if (ink || ref) union++;
              if (ink && ref) intersection++;
              if (joint === 'deck' && !ref && !ink) silver.push(g);
            }
            // Compare nearby metal in the same scan line. The studio
            // reflection sweeps across the shoulder as the camera turns.
            if (silver.length) {
              silver.sort((a, b) => a - b);
              const median = silver[Math.floor(silver.length / 2)];
              for (const g of silver) if (g < 0.73 * median) dark++;
              samples += silver.length;
            }
          }
          report.push({
            joint,
            yaw,
            iou: +(intersection / union).toFixed(4),
            shadow: +(dark / Math.max(1, samples)).toFixed(5),
          });
        }
      }
      return report;
    });
    console.log('Printed marks', results);
    for (const row of results) {
      assert.ok(row.iou > 0.93, 'Logo detached or distorted ' + JSON.stringify(row));
      assert.ok(row.shadow < 0.01, 'Dent visible under logo ' + JSON.stringify(row));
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
