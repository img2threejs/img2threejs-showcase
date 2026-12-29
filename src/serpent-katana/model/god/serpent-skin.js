// The body meshes: one skin tube, then the scales, belly plates and dorsal spines as instances.
// Every instance carries two vec4 attributes: iA is where it sits and how big it is, iB is its randoms.
import * as THREE from 'three';
import { ss, rng, PI, TAU } from '../lib/math.js';
import { radius, LANES, SIDE } from './serpent-form.js';
import { scaleGeo, plateGeo, spineGeo } from './parts.js';
import { U0, DU, NS } from './mats-spine.js';

// One instanced draw: the base geometry's vertices, plus two vec4 attributes per instance.
function instanced(base, A, B) {
  const g = new THREE.InstancedBufferGeometry();
  for (const k of ['position', 'normal', 'aS']) g.setAttribute(k, base.attributes[k]);
  g.setIndex(base.index);
  g.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
  g.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(B), 4));
  g.instanceCount = A.length / 4;
  return g;
}

function trimBatch(geometry) {
  const u = geometry.attributes.iA;
  const suffix = new Float32Array(u.count);
  let min = Infinity;
  for (let i = u.count - 1; i >= 0; --i) {
    // A row's random offsets can put its instances out of order.
    suffix[i] = min = Math.min(min, u.getX(i));
  }
  return limit => {
    let lo = 0, hi = suffix.length;
    if (suffix[hi - 1] <= limit) lo = hi;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (suffix[mid] <= limit) lo = mid + 1;
      else hi = mid;
    }
    geometry.instanceCount = lo;
  };
}

export function growBody(group, M, maxU, seed, detail) {
  const R = rng(seed);
  const trims = [];
  const add = (g, m, cast) => {
    const o = new THREE.Mesh(g, m);
    o.frustumCulled = false; o.receiveShadow = true; o.castShadow = !!cast;
    if (cast && m.userData.depth) o.customDepthMaterial = m.userData.depth;
    group.add(o); return o;
  };
  const trim = (g, m, cast) => {
    add(g, m, cast);
    trims.push(trimBatch(g));
  };

  // Skin: u runs along the body, angle runs around it. position = (u, angle, 0).
  {
    const nu = Math.round(maxU * 3.4), nm = 56, pos = [], idx = [];
    for (let j = 0; j <= nu; j++) for (let i = 0; i <= nm; i++) pos.push(1.0 + (maxU - 1.0) * Math.pow(j / nu, 1.05), i / nm * TAU - PI, 0);
    for (let j = 0; j < nu; j++) for (let i = 0; i < nm; i++) { const a = j * (nm + 1) + i, b = a + 1, c = a + nm + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
    g.setIndex(idx);
    const o = add(g, M.under, true);
    o.userData.part = 'body';
  }

  // Scales: rows of LANES lanes, staggered on odd rows, finer detail near the head.
  const near = [[], []], far = [[], []];
  const belly = [[], []];
  for (let u = .95, row = 0; u < maxU - 2; row++) {  // rows of scales
    const r = Math.max(.42, radius(u));
    const true_ = radius(u), L = .50 * r / true_;
    const [A, B] = u < detail ? near : far;
    const last = (LANES - 1) / 2 + (row % 2 ? 0 : -1);
    for (let i = -(LANES - 1) / 2; i <= last; i++) {
      const x = (i + (row % 2 ? 0 : .5)) / ((LANES - 1) / 2);
      const a = Math.sign(x) * SIDE * Math.pow(Math.abs(x), .96) + (R() - .5) * .016;
      const big = 1 + .22 * ss(.6, 1, Math.abs(x))
        - .1 * Math.exp(-((x / .12) ** 2));
      A.push(u + (R() - .5) * .05 * r, a, L * big * (1 + (R() - .5) * .1), .232 * big);
      B.push(R(), R(), R(), 0);
    }
    u += .205 * r;
  }
  // Belly plates: one wide strap every .4 r along the underside.
  for (let u = 1.1; u < maxU - 2;) {
    const r = Math.max(.35, radius(u));
    belly[0].push(u, 0, .62 * r / radius(u), 0);
    belly[1].push(R(), R(), R(), 0);
    u += .4 * r;
  }
  trim(instanced(scaleGeo(true), ...near), M.scale);
  trim(instanced(scaleGeo(false), ...far), M.scale);
  trim(instanced(plateGeo(), ...belly), M.plate);

  // Dorsal spines: a main row of uneven size, with smaller ones breaking through alongside.
  const sA = [], sB = [], SPINES = [];
  const end = Math.min(maxU, 172);
  for (let u = 3.4, i = 0; u < end; i++) {
    const r = Math.max(.3, radius(u));
    const h = (1.02 + .3 * Math.sin(i * 2.4) * .8 + (R() - .5) * .5)
      * ss(1.5, 11, u) * (i % 3 === 1 ? .66 : 1);
    sA.push(u, (R() - .5) * .07, h, 1.0 + R() * .5);
    sB.push(R(), .28 + (R() - .5) * .3, R(), 0);
    SPINES.push({ u, h });
    if (R() < .7) for (const s of [1, -1]) if (R() < .72) {
      sA.push(u + r * (.3 + .3 * R()), s * (.27 + .1 * R()), h * (.3 + .25 * R()), 1.1);
      sB.push(R(), (R() - .3) * .3, R(), 0);
    }
    u += r * (.7 + .42 * R()) * (i % 3 === 1 ? .85 : 1.05);  // uneven spacing
  }
  trim(instanced(spineGeo(), sA, sB), M.spine, true);  // casts a shadow
  return {
    SPINES,
    trimHidden(data) {
      let last = NS - 1;
      while (last >= 0 && data[last * 4 + 3] === 0) last--;
      // In both colour and depth, these shaders collapse every vertex of an
      // instance to one point when spAt(u).vis is zero. Keep its interpolation
      // neighbour and one extra texel for GLSL rounding. Don't trim the tube:
      // its depth shader doesn't discard the hidden surface.
      const limit = last < 0 ? -Infinity
        : last >= NS - 2 ? Infinity
          : U0 + (last + 2) * DU;
      for (const trim of trims) trim(limit);
    },
  };
}
