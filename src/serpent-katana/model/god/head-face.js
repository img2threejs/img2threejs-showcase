// The face: eyes, gullet, fangs, cheek skin and tongue. Each piece is built once and posed by
// the head's pose() function.
import * as THREE from 'three';
import { V, lerp, ss, PI } from '../lib/math.js';
import { sweep, fixNormals } from '../lib/geo.js';
import { EYE, HINGE, FANG_AT, LIP } from './sculpt-profile.js';
import { fangGeo, sheathGeo, tongueGeos } from '../spirit/head.js';
import { as, blank, spin, lipAt, addMesh } from './head-geo.js';

// The ice-blue eyes, each in a group that looks along the eye's own direction.
export function makeEyes(up, M) {
  return [1, -1].map(side => {
    const h = new THREE.Group();
    const n = V(EYE.n[0] + .3, EYE.n[1] - .06, EYE.n[2] * side).normalize();
    h.position.set(EYE.p[0], EYE.p[1], EYE.p[2] * side);
    up.add(h); h.lookAt(h.position.clone().add(n));
    addMesh(h, new THREE.SphereGeometry(EYE.r, 56, 40), M.eye, false);
    return h;
  });
}

// The gullet behind the jaws: an open mouth ends in dark wet folds, not in a hole.
export function makeGullet(group, M) {
  const gul = new THREE.SphereGeometry(1, 40, 28);
  const gp = gul.attributes.position;
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i), y = gp.getY(i), z = gp.getZ(i), a = Math.atan2(y, z), k = 1 + .09 * Math.sin(a * 9 + x * 3);
    gp.setXYZ(i, x * 1.45 + .5, y * 1.35 * k - .45, z * 2.0 * k);
  }
  gul.computeVertexNormals();
  gul.setAttribute('aS', new THREE.Float32BufferAttribute(new Float32Array(gp.count * 4).fill(0).map((_, i) => i % 4 === 3 ? 3 : 0), 4));
  return addMesh(group, gul, M.gullet, false);
}

// Folding fangs in their sheaths, one pair in the upper jaw.
export function makeFangs(up, M) {
  return [1, -1].map(side => {
    const h = new THREE.Group();
    h.position.set(FANG_AT[0], LIP(FANG_AT[0]) + .16, side * FANG_AT[1]);
    up.add(h);
    addMesh(h, as(fangGeo(side), (u, v) => [v / 3.6, u, 0, 0]), M.fang);
    addMesh(h, as(sheathGeo(side), (u, v) => [v / 1.55, u, 0, 1]), M.flesh);
    return h;
  });
}

// Cheek skin stretched between the jaws, with two muscle straps inside it.
export function makeWeb(group, M, gullet) {
  const WX = 44, WY = 26;
  const webs = [1, -1].map(side => {
    const g = new THREE.PlaneGeometry(1, 1, WX, WY);
    as(g, (u, v) => [u, 1 - v, 0, 2]);
    return { side, g, o: addMesh(group, g, M.web) };
  });
  const straps = [1, -1].flatMap(side => [].map(([x, r]) => ({ side, x, r, o: addMesh(group, blank(), M.flesh) })));
  let webKey = null;
  const setWeb = gape => {
    const on = gape > .05;
    for (const w of [...webs, ...straps]) w.o.visible = on;
    gullet.visible = on;
    if (!on || webKey === gape) return;
    webKey = gape;
    const shorten = 1 - .17 * Math.min(1, gape / .5);
    const U = x => spin(lipAt(x, true), gape * .38);
    const L = x => { const q = lipAt(x, false); q.x = HINGE.x + (q.x - HINGE.x) * shorten; return spin(q, -gape * .62); };
    for (const { side, g } of webs) {
      const p = g.attributes.position;
      for (let j = 0, k = 0; j <= WY; j++) {
        for (let i = 0; i <= WX; i++, k++) {
          const u = i / WX, v = j / WY;
          const x = lerp(-.9, 6.2 - 3.3 * Math.pow(Math.sin(PI * v), .75), u), q = L(x).lerp(U(x), 1 - v);
          const fold = (Math.sin(v * PI * 7 + u * 3.5 + Math.sin(u * 5)) * .075
            + Math.sin(v * PI * 17 - u * 6) * .03) * Math.sin(PI * v) * (.3 + u);
          const z = q.z * (1 - .16 * Math.sin(PI * v)) - .1 + fold;
          p.setXYZ(k, q.x, q.y, z * side);
        }
      }
      p.needsUpdate = true;
      g.computeVertexNormals(); fixNormals(g);
    }
    for (const s of straps) {
      const a = U(s.x), b = L(s.x + .5), m = a.clone().lerp(b, .5);
      m.z *= .8; m.x -= .3;
      for (const q of [a, b, m]) q.z = (q.z - .22) * s.side;
      const g = as(sweep([a, m, b], {
        n: 26, m: 14, a: t => s.r * (.5 + .9 * Math.pow(Math.abs(t - .5) * 2, 2)),
      }), (u, v) => [v, u, 0, 1]);
      s.o.geometry.dispose();
      s.o.geometry = g;
    }
  };
  return { webs, straps, setWeb };
}

// The forked tongue, rebuilt whenever it is out.
export function makeTongue(jawIn, M) {
  const tongue = new THREE.Group(); jawIn.add(tongue);
  const parts = [0, 1, 2].map(() => addMesh(tongue, blank(), M.tongue));
  let key = '';
  const setTongue = (
    ext, time, gape,
  ) => {
    tongue.visible = ext > .02;
    if (!tongue.visible) return;
    const open = ss(.1, .7, gape), k = ext.toFixed(3) + ':' + time.toFixed(4) + ':' + open.toFixed(3);
    if (k === key) return;
    key = k;
    tongueGeos(ext, time, open).forEach((g, i) => {
      parts[i].geometry.dispose();
      parts[i].geometry = as(g, (u, v) => [v, u, i, 0]);
    });
  };
  return { tongue, setTongue };
}
