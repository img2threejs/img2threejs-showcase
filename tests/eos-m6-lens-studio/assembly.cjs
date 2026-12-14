// Run on a local Vite server. Like geometry.cjs, load the real GPU assets,
// retrieve the actual index ranges and test without a published debug API.
const assert = require('node:assert/strict');
const { launch, root } = require('./driver.cjs');
async function run() {
  const browser = await launch();
  try {
    const page = await browser.newPage({
      serviceWorkers: 'block',
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === root.origin && url.pathname === '/__assembly')
        return route.fulfill({ body: '', contentType: 'text/html' });
      if (url.origin === root.origin || ['blob:', 'data:'].includes(url.protocol)) return route.continue();
      errors.push('Unexpected external request');
      return route.abort();
    });
    await page.goto(new URL('/__assembly', root).href);
    const result = await page.evaluate(async () => {
      const [
        { StudioDom },
        { makeStage },
        { neutralPose },
        { fasteners },
        { lenses },
        { assemblyLength, approach, lastAssemblyShot },
        { moveArticle },
      ] = await Promise.all([
        import('/src/eos-m6-lens-studio/dom.ts'),
        import('/src/eos-m6-lens-studio/stage.ts'),
        import('/src/eos-m6-lens-studio/rig.ts'),
        import('/src/eos-m6-lens-studio/fasteners.ts'),
        import('/src/eos-m6-lens-studio/parts.ts'),
        import('/src/eos-m6-lens-studio/assembly-plan.ts'),
        import('/src/eos-m6-lens-studio/workbench.ts'),
      ]);
      const dom = new StudioDom();
      document.body.replaceChildren(dom.host);
      const stage = await makeStage(dom, new AbortController().signal),
        rig = stage.rig,
        bench = stage.bench;
      const V = () => rig.cast.ray.origin.clone().set(0, 0, 0);
      const ok = (v, message) => {
        if (!v) throw Error(message);
      };
      const fixes = [],
        assemblies = {};
      // Recover two circles from the vertices, independently of the transform
      // that generated the screw. Deduplicate the seam and bevel triangles.
      function circle(c, a, seat, axis, r, height, inner, outer) {
        const g = c.mesh.geometry,
          verts = g.attributes.position;
        const points = new Map(),
          delta = V();
        for (let k = a.start; k < a.start + a.count; k++) {
          const index = g.index.getX(k);
          delta.fromBufferAttribute(verts, index).sub(seat);
          if (Math.abs(delta.dot(axis) - r * height) > 0.00004) continue;
          delta.projectOnPlane(axis);
          if (delta.length() < r * inner || delta.length() > r * outer) continue;
          const id = delta
            .toArray()
            .map((x) => Math.round(x * 10000))
            .join('/');
          if (!points.has(id)) points.set(id, delta.clone());
        }
        ok(points.size >= 40, a.name + ' incomplete circle ' + points.size);
        const centre = V();
        for (const p of points.values()) centre.add(p);
        centre.divideScalar(points.size);
        const radii = [...points.values()].map((p) => p.distanceTo(centre));
        ok(Math.max(...radii) - Math.min(...radii) < 0.001, a.name + ' eccentric contour');
        return centre.add(seat);
      }
      try {
        for (const c of rig.components) {
          let offset = 0;
          for (const a of c.articles) {
            ok(
              offset === a.start && a.count > 0 && a.count % 3 === 0 && !a.bounds.isEmpty(),
              'Invalid index span ' + a.name,
            );
            offset += a.count;
          }
          ok(offset === c.mesh.geometry.index.count, c.mesh.name + ' incomplete article coverage');
        }
        for (const lens of lenses) {
          const t = bench.start(lens, true, true, true);
          const pieces = t.plan.length;
          for (const {
            item: { screw, step },
          } of bench.fixtures) {
            ok(
              step.start >= 0 && step.start < step.end && step.end <= lastAssemblyShot,
              step.id + ' outside assembly',
            );
            if (!screw) continue;
            const host = t.plan.find(
              (q) => q.component === step.component && q.article.name === screw.carrier,
            );
            ok(
              host && host.end + 0.05 <= step.start + approach * (step.end - step.start),
              step.id + ' driven before seat settled',
            );
          }
          ok(new Set(t.plan.map((p) => p.id)).size === pieces, 'Repeated item id');
          const optical = t.plan.filter((s) => /^Element \d+$/.test(s.article.name));
          const n = { prime: 7, kit: 10, macro: 14 }[lens];
          ok(new Set(optical.map((s) => s.article.name)).size === n, 'Incorrect optic count ' + lens);
          ok(
            t.plan.filter((s) => s.article.name.startsWith('Iris leaf')).length ===
              (lens === 'macro' ? 8 : 7),
            'Missing aperture blade',
          );
          const base = { ...neutralPose(), mount: 1, hood: 1 };
          rig.arrange(lens, base);
          let minGap = Infinity;
          for (const [w, h] of [
            [1440, 900],
            [1280, 800],
            [390, 844],
          ]) {
            t.seek(0);
            bench.update(w, h, { x: 20, y: 72, w: w - 40, h: h - 188 }, false);
            for (const [i, a] of bench.fixtures.entries()) {
              const u = a.item;
              const touch = u.center.clone().applyMatrix4(a.hit.matrixWorld);
              ok(Math.abs(touch.z - u.size.z / 2) < 0.0001, 'Floating on tray ' + u.step.id);
              for (let j = 0; j < i; j++) {
                const b = bench.fixtures[j].item;
                const dist = Math.max(
                  Math.abs(b.x - u.x) - (b.w + u.w) / 2,
                  Math.abs(b.y - u.y) - (b.h + u.h) / 2,
                );
                if (dist < minGap) minGap = dist;
                ok(dist > 3.999, 'Tray overlap ' + u.step.id + ' / ' + b.step.id);
              }
            }
          }
          const rect = { x: 20, y: 72, w: 1400, h: 700 };
          t.seek(assemblyLength);
          bench.update(1440, 900, rect, false);
          ok(t.count === pieces, 'Incomplete final position');
          const target = bench.fixtures.map((f) => f.hit.matrixWorld.clone());
          for (const [i, f] of bench.fixtures.entries()) {
            const wanted = bench.rack.clone().multiply(f.item.step.component.mesh.matrixWorld);
            ok(wanted.equals(target[i]), 'Reassembly drift ' + f.item.step.id);
            t.seek(assemblyLength);
            t.toggle(i, true);
            ok(t.fraction(i) === 0, 'Not removable ' + f.item.step.id);
            for (const j of f.item.step.fasteners ?? [])
              ok(t.fraction(j) === 0, 'Screw left hanging ' + f.item.step.id);
            t.toggle(i, true);
            ok(t.fraction(i) === 1, 'Cannot refit ' + f.item.step.id);
          }
          t.seek(assemblyLength * 0.37);
          bench.update(1440, 900, rect, false);
          t.seek(0);
          bench.update(1440, 900, rect, false);
          t.seek(assemblyLength);
          bench.update(1440, 900, rect, false);
          for (const [i, f] of bench.fixtures.entries())
            ok(f.hit.matrixWorld.equals(target[i]), 'Reverse drift ' + f.item.step.id);
          const screws = bench.fixtures.filter((f) => f.item.screw);
          for (const f of screws) {
            const s = f.item.screw;
            if (s.assembly === 'camera' && lens !== 'prime') continue;
            const c = f.item.step.component;
            const a = c.articles.find((x) => x.name === s.carrier);
            const r = s.radius,
              axis = V()
                .set(...s.normal)
                .normalize(),
              seat = V().set(...s.seat);
            const prefix = s.assembly + '/' + s.name;
            ok(!!a, 'Missing host ' + prefix);
            const head = circle(c, f.item.step.article, seat, axis, r, 0.115, 0.97, 1.01);
            const bore = circle(c, a, seat, axis, r, 0.073, 1.136, 1.16);
            let error = Math.max(head.distanceTo(bore), bore.distanceTo(seat));
            rig.cast.firstHitOnly = false;
            const fixture = bench.fixtures.find((b) => b.item.step.article === a);
            t.seek(0);
            t.toggle(f.item.step.index, true);
            ok(t.fraction(fixture.item.step.index) === 1, prefix + ' installed in mid-air');
            t.seek(assemblyLength);
            // The driver must see the head; after removal the same ray must
            // enter the receiving recess, not a painted disk on the surface.
            for (const p of [
              base,
              {
                ...base,
                split: 0.76,
                tilt: 63,
                mount: 0.37,
                flash: 1,
                door: 1,
                access: 0.62,
                ef: 0.87,
                focal: 43,
              },
            ]) {
              rig.arrange(lens, p);
              const centre = head.clone().applyMatrix4(c.mesh.matrixWorld),
                dir = axis.clone().transformDirection(c.mesh.matrixWorld);
              const eye = centre.clone().addScaledVector(dir, 2);
              rig.cast.set(eye, dir.negate());
              const hits = rig.cast.intersectObject(c.mesh, false);
              const belongs = (hit, x) =>
                hit.faceIndex * 3 >= x.start && hit.faceIndex * 3 < x.start + x.count;
              ok(
                hits.length > 0 && belongs(hits[0], f.item.step.article) && hits[0].distance < 2,
                prefix + ' has a missing or obstructed head',
              );
              const wall = hits.find((h) => belongs(h, a));
              ok(
                wall && wall.distance > 2.2,
                prefix + ' solid seat or displaced socket at ' + wall?.distance,
              );
            }
            rig.arrange(lens, base);
            for (const fraction of [0.72, 0.82, 0.91, 0.989, 1]) {
              moveArticle(f, bench.rack, fraction);
              const fixed = bore.clone().applyMatrix4(fixture.hit.matrixWorld);
              const normal = axis.clone().transformDirection(fixture.hit.matrixWorld);
              const centre = head.clone().applyMatrix4(f.hit.matrixWorld);
              error = Math.max(error, centre.sub(fixed).projectOnPlane(normal).length());
              ok(
                axis.clone().transformDirection(f.hit.matrixWorld).dot(normal) > 0.999999,
                prefix + ' axis tilted on insertion',
              );
            }
            ok(error < 0.001, prefix + ' offset ' + error + ' mm');
            fixes.push({ id: prefix, error });
          }
          assemblies[lens] = { pieces, screws: screws.length, elements: n, minGapMm: +minGap.toFixed(3) };
        }
        return { assemblies, fixes };
      } finally {
        stage.dispose();
      }
    });
    assert.equal(result.fixes.length, 45);
    assert.equal(new Set(result.fixes.map((s) => s.id)).size, 45);
    assert.deepEqual(errors, []);
    console.log(result.assemblies);
    console.log(
      'PASS 45 fastener centres, inward seats, final drive and reversible fits. Max radial offset',
      Math.max(...result.fixes.map((s) => s.error)).toFixed(7),
      'mm',
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
