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
      // Independent top-view registration. In the store photograph the
      // flash spans about a quarter of the body. Its front outer corner is
      // rounder than the inner one. The deck, not the lid, receives this cut.
      function checkFlash() {
        const c = rig.piece('flashHead'),
          deck = rig.piece('deck');
        const cap = c.articles.find((a) => a.name === 'Flash cap');
        const size = cap.bounds.getSize(V());
        const mid = cap.bounds.getCenter(V());
        const top = (part, x, z) => {
          rig.cast.set(V().set(x, 80, z), V().set(0, -1, 0));
          const h = rig.cast.intersectObject(part.mesh, false)[0];
          return (
            h && {
              y: h.point.y,
              article: part.articles.find(
                (a) => h.faceIndex * 3 >= a.start && h.faceIndex * 3 < a.start + a.count,
              )?.name,
            }
          );
        };
        const set = (flash) => rig.arrange('macro', { ...neutralPose(), flash, finder: 1 });
        set(0);
        ok(
          size.x > 27 && size.x < 29 && size.z > 18 && size.z < 21 && Math.abs(mid.x - 29.1) < 0.8,
          'Flash outline does not match the original M6',
        );
        ok(
          top(c, 42.25, -8.35)?.article !== 'Flash cap' && top(c, 16.6, -8.75)?.article === 'Flash cap',
          'Incorrect handedness of flash corners',
        );
        const rim = [
          [14.7, -16],
          [29, -6.8],
          [43.8, -15],
          [40, -26.81],
          [42.6, -8.24],
        ];
        const height = top(c, mid.x, mid.z).y;
        for (const [x, z] of rim) {
          const neighbour = top(deck, x, z);
          ok(
            neighbour && Math.abs(neighbour.y - height) < 0.07,
            'Gap at flash corner ' + [x, z] + ' ' + neighbour?.y,
          );
        }
        for (const [x, z] of [
          [16, -16],
          [40, -24],
          [39, -8.3],
          [42.4, -15],
          [27, -25.9],
        ]) {
          ok(top(c, x, z)?.article === 'Flash cap', 'Missing cap at ' + [x, z]);
          ok((top(deck, x, z)?.y ?? 0) < 28, 'Uncut silver beneath flash ' + [x, z]);
        }
        // No remnant of the old rectangular lid's baked shadow on the
        // exposed shoulder. Check the final GPU attributes, including cuts.
        const a = deck.articles.find((a) => a.name === 'Magnesium deck');
        const g = deck.mesh.geometry;
        for (let i = a.start; i < a.start + a.count; i++) {
          const k = g.index.getX(i);
          const p = V().fromBufferAttribute(g.attributes.position, k);
          if (p.y > 35.34 && p.x > 14.5 && p.z < -6.4 && g.attributes.normal.getY(k) > 0.98)
            ok(g.attributes.treatment.getY(k) > 220, 'Stale flash shadow at ' + p.toArray());
        }
        const shut = c.mesh.matrixWorld.clone();
        const tab = rig.piece('flashArm'),
          leg = rig.piece('flashLeg');
        const axisOf = (n) => {
          const [left, right] = ['L', 'R'].map((side) =>
            leg.articles.find((a) => a.name === 'Flash link ' + side + ' pin ' + n).bounds.getCenter(V()),
          );
          return left.lerp(right, 0.5);
        };
        const root = axisOf(1),
          elbow = axisOf(2);
        // The far shaft is part of the yoke. Locate it from the two
        // journal centres in the closed assembly.
        const wrist = V().set(mid.x, 28.28, -20.71);
        const gapAt = (point, a, b) =>
          point
            .clone()
            .applyMatrix4(a.mesh.matrixWorld)
            .distanceTo(point.clone().applyMatrix4(b.mesh.matrixWorld));
        for (let i = 0; i <= 60; i++) {
          set(i / 60);
          ok(gapAt(root, leg, rig.piece('flashBase')) < 0.0001, 'Loose flash pivot at ' + i);
          ok(gapAt(elbow, tab, leg) < 0.0001, 'Detached centre hinge at ' + i);
          ok(gapAt(wrist, tab, c) < 0.0001, 'Detached flash head at ' + i);
          if (c.mesh.position.y < 7.2)
            ok(Math.abs(c.mesh.position.z) < 0.15, 'Head moves into front lip before clearing deck');
        }
        ok(c.mesh.position.y > 16 && c.mesh.position.z > 7, 'Flash did not rise and unfold towards the lens');
        ok(top(rig.piece('flashBase'), mid.x, mid.z)?.y < 28, 'Missing flash pocket');
        set(0.36);
        set(0);
        ok(shut.equals(c.mesh.matrixWorld), 'Lid drift on retraction');
        const shoe = rig.piece('shoe');
        for (const x of [-8.98, 8.98]) {
          const rail = top(shoe, x, -16.8);
          ok(rail && rail.y - height > 1.22 && rail.y - height < 1.56, 'Wrong shoe height ' + rail?.y);
        }
        ok(
          shoe.articles.filter((a) => a.name.startsWith('Shoe screw ')).length === 2,
          'Missing shoe fasteners',
        );
        ok(!deck.articles.some((a) => a.name.startsWith('Shoe screw ')), 'False screw at sensor plane mark');
      }
      try {
        checkFlash();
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
    assert.equal(result.fixes.length, 47);
    assert.equal(new Set(result.fixes.map((s) => s.id)).size, 47);
    assert.deepEqual(errors, []);
    console.log(result.assemblies);
    console.log(
      'PASS 47 fastener centres, inward seats, final drive and reversible fits. Max radial offset',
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
