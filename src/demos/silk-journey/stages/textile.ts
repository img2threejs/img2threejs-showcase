import * as THREE from 'three';
import {
  backOut, canvasTexture, clamp01, elasticOut, glowDisc, kick, lerp, makeWave, rng, seg, smooth, smoother, tube, V,
} from '../kit';
import { drawFullPrint, drawScreen, drawTwill, GROUND, SCREENS } from '../pattern';
import type { Palette, StageDef } from '../types';

export const pal = (p: Partial<Palette> & Pick<Palette, 'sky' | 'halo' | 'accent'>): Palette => ({
  fog: p.sky[1],
  key: ['#fff1dc', 2.6],
  rim: ['#9fc6ff', 2.2],
  ...p,
});

let printTex: THREE.CanvasTexture | null = null;
function scarfPrint() {
  if (!printTex) printTex = canvasTexture(1024, 1024, (g) => drawFullPrint(g, 1024));
  return printTex;
}

/** Ripples a plane like silk lifting in a slow breeze. `amp` 0 = flat. */
function drape(geo: THREE.PlaneGeometry, base: Float32Array, time: number, amp: number, curl = 0) {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = base[i * 3];
    const y = base[i * 3 + 1];
    const hang = (1.1 - y) / 2.2; // 0 at the top edge, 1 at the bottom
    const z =
      amp * (0.2 * Math.sin(1.9 * x + 1.25 * time + y * 0.8) * (0.25 + hang) +
        0.11 * Math.sin(2.7 * y - 0.9 * time + x * 1.6) +
        0.05 * Math.sin(5.3 * x + 2.1 * time)) +
      curl * 0.35 * Math.pow(Math.max(0, Math.abs(x) - 0.4), 2) * Math.sign(x) * Math.sin(time * 0.7 + y);
    pos.setXYZ(i, x + amp * 0.03 * Math.sin(time + y * 2), y + amp * 0.04 * Math.sin(time * 0.8 + x * 2) * hang, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}

/* ============================================ 01 SCARF ============================================ */
const scarf: StageDef = {
  id: 'scarf',
  short: 'Scarf',
  kicker: 'Finished object',
  title: 'The Silk Scarf',
  caption: 'A 90 cm square of printed silk twill. Light slides across it because every fibre is a smooth protein prism.',
  facts: ['About 2,500 cocoons go into a large silk scarf', 'Silk twill: diagonal ribs give it drape and strength', 'Weighs only around 60–80 g'],
  scale: '≈ 90 cm',
  duration: 9,
  palette: pal({ sky: ['#1a0f16', '#2b1520', '#07050a'], halo: '#7a2a3c', accent: '#e8b46a', key: ['#ffe9d0', 2.8], rim: ['#ffb2a0', 2.4], bloom: 0.5 }),
  shot: { target: [0, 0.05, 0], dist: [6.6, 5.6], yaw: [-38, 12], pitch: [8, 14], fov: [32, 30] },
  build({ m }) {
    const root = new THREE.Group();
    const geo = new THREE.PlaneGeometry(2.2, 2.2, 96, 96);
    const base = Float32Array.from(geo.attributes.position.array as Float32Array);
    const mat = m.silk('#ffffff', { map: scarfPrint(), sheenColor: new THREE.Color('#ffd6d0'), roughness: 0.38 });
    const cloth = new THREE.Mesh(geo, mat);
    const holder = new THREE.Group();
    holder.add(cloth);
    holder.rotation.set(-0.12, 0, 0.06);
    root.add(holder);
    const pool = glowDisc('#ff9a7a', 1.8, 0.28, true);
    pool.position.y = -1.6;
    root.add(pool);
    return {
      root,
      update(_p, time) {
        drape(geo, base, time, 1, 1);
        cloth.rotation.y = Math.sin(time * 0.25) * 0.18;
        cloth.position.y = Math.sin(time * 0.6) * 0.04;
      },
    };
  },
};

/* ============================================ 02 HEM ============================================= */
const hem: StageDef = {
  id: 'hem',
  short: 'Hem',
  kicker: 'Finishing',
  title: 'The Hand-Rolled Hem',
  caption: 'The edge is rolled into a tiny tube and held with slip stitches, so the cut threads can never fray.',
  facts: ['Rolled towards the front, sewn from behind', 'Stitches a few millimetres apart', 'Done by hand, about an hour per scarf'],
  scale: '≈ 3 cm of edge',
  duration: 8.5,
  palette: pal({ sky: ['#160c12', '#2a1119', '#060406'], halo: '#8f2d3d', accent: '#f0c27a', key: ['#ffe6c8', 3], rim: ['#ff9f8c', 2.6] }),
  shot: { target: [0, -0.35, 0], targetEnd: [0.4, -0.45, 0], dist: [3.3, 2.5], yaw: [-55, -20], pitch: [24, 14], fov: [30, 28] },
  build({ m }) {
    const root = new THREE.Group();
    const tex = scarfPrint().clone();
    tex.repeat.set(0.35, 0.2);
    tex.offset.set(0.32, 0);
    tex.needsUpdate = true;
    const W = 3.2;
    const fabricGeo = new THREE.PlaneGeometry(W, 1.4, 80, 30);
    const fp = fabricGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < fp.count; i++) {
      const x = fp.getX(i);
      const y = fp.getY(i);
      fp.setZ(i, 0.06 * Math.sin(x * 2.2) + 0.08 * (y + 0.7) * (y + 0.7));
    }
    fabricGeo.computeVertexNormals();
    const fabricMat = m.silk('#ffffff', { map: tex, roughness: 0.4 });
    const fabric = new THREE.Mesh(fabricGeo, fabricMat);
    fabric.position.y = 0.05;
    const roll = new THREE.Group();
    roll.add(fabric);
    // rolled edge: a spiral of cloth around the edge axis
    const R = 0.075;
    const rollTex = scarfPrint().clone();
    rollTex.repeat.set(2, 0.05);
    rollTex.wrapS = rollTex.wrapT = THREE.RepeatWrapping;
    rollTex.needsUpdate = true;
    const rolled = new THREE.Mesh(new THREE.CylinderGeometry(R, R, W, 40, 1, true), m.silk(GROUND, { roughness: 0.45 }));
    rolled.rotation.z = Math.PI / 2;
    rolled.position.set(0, -0.68, 0.045);
    const core = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.55, R * 0.55, W, 24), m.silk('#5e1020'));
    core.rotation.z = Math.PI / 2;
    core.position.copy(rolled.position);
    roll.add(rolled, core);
    root.add(roll);

    // stitches: slanted wraps around the roll, catching a thread or two of the cloth above
    const threadMat = m.silk('#e2566a', { roughness: 0.3, sheenColor: new THREE.Color('#ffc0c8') });
    const N = 22;
    const stitches: THREE.Mesh[] = [];
    const stitchGroup = new THREE.Group();
    for (let k = 0; k < N; k++) {
      const x0 = -W / 2 + 0.2 + (k / (N - 1)) * (W - 0.4);
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= 14; s++) {
        const a = -Math.PI * 0.55 + (s / 14) * Math.PI * 1.55;
        const rr = R + 0.012;
        pts.push(V(x0 + (s / 14) * 0.09, -0.68 + Math.sin(a) * rr, 0.045 + Math.cos(a) * rr));
      }
      pts.push(V(x0 + 0.1, -0.54, 0.02));
      const st = new THREE.Mesh(tube(pts, 0.009, 40, 6), threadMat);
      stitches.push(st);
      stitchGroup.add(st);
    }
    root.add(stitchGroup);
    // needle and its trailing thread
    const needle = new THREE.Group();
    const steel = m.std('#d9dde3', { metalness: 1, roughness: 0.18 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.62, 10), steel);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.08, 10), steel);
    tip.position.y = -0.35;
    tip.rotation.x = Math.PI;
    const eye = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.004, 6, 16), steel);
    eye.position.y = 0.31;
    needle.add(shaft, tip, eye);
    needle.scale.setScalar(1.6);
    const needleHolder = new THREE.Group();
    needleHolder.add(needle);
    root.add(needleHolder);
    const pool = glowDisc('#ff8c6a', 1.5, 0.22, true);
    pool.position.y = -1.1;
    root.add(pool);
    return {
      root,
      update(p, time) {
        const sewn = clamp01(seg(p, 0.05, 0.92)) * N;
        stitches.forEach((st, k) => {
          const v = elasticOut(clamp01(sewn - k));
          st.scale.setScalar(Math.max(0.001, v));
          st.visible = v > 0.002;
        });
        const k = Math.min(N - 1, Math.floor(sewn));
        const x0 = -W / 2 + 0.2 + (k / (N - 1)) * (W - 0.4);
        const f = sewn - Math.floor(sewn);
        const a = -Math.PI * 0.55 + f * Math.PI * 1.55;
        needleHolder.position.set(x0 + f * 0.09, -0.68 + Math.sin(a) * (R + 0.09), 0.045 + Math.cos(a) * (R + 0.09));
        needle.rotation.set(-a - Math.PI / 2, 0, -0.5);
        roll.rotation.x = Math.sin(time * 0.5) * 0.03;
      },
    };
  },
};

/* ======================================== 03 PRINT LAYERS ======================================== */
const print: StageDef = {
  id: 'print',
  short: 'Print',
  kicker: 'Screen printing',
  title: 'One Screen per Colour',
  caption: 'The design is separated into colours. Each one is pushed through its own fine mesh screen, layer by layer.',
  facts: ['5 screens on this design; luxury carrés can use 30 or more', 'Each colour must dry before the next', 'Printed onto cloth already dyed crimson'],
  scale: '≈ 90 cm',
  duration: 10,
  palette: pal({ sky: ['#120c14', '#22131f', '#050307'], halo: '#5a3a6e', accent: '#d9a441', key: ['#fff0dc', 2.6], rim: ['#c8a8ff', 2.4], bloom: 0.6 }),
  shot: { target: [0, 0.6, 0], targetEnd: [0, 0.75, 0], dist: [5.8, 5.6], yaw: [30, -24], pitch: [34, 26], fov: [32, 34] },
  build({ m, fx }) {
    const root = new THREE.Group();
    const S = 1024;
    const ground = canvasTexture(S, S, (g) => {
      g.fillStyle = GROUND;
      g.fillRect(0, 0, S, S);
      drawTwill(g, S, 0.12);
    });
    const base = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2, 1, 1), m.silk('#ffffff', { map: ground }));
    base.rotation.x = -Math.PI / 2;
    const baseGroup = new THREE.Group();
    baseGroup.add(base);
    root.add(baseGroup);
    const layers: { mesh: THREE.Mesh; frame: THREE.Mesh; mat: THREE.MeshPhysicalMaterial; frameMat: THREE.MeshPhysicalMaterial }[] = [];
    const layerGroup = new THREE.Group();
    SCREENS.forEach((_, i) => {
      const tex = canvasTexture(S, S, (g) => drawScreen(g, i, S));
      const mat = m.std('#ffffff', { map: tex, transparent: true, alphaTest: 0.02, side: THREE.DoubleSide, roughness: 0.5, depthWrite: true });
      mat.userData.ownOpacity = true;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), mat);
      mesh.rotation.x = -Math.PI / 2;
      // the screen itself: a thin frame with a faint mesh
      const frameMat = m.std('#c9ccd4', { metalness: 0.8, roughness: 0.35, transparent: true });
      frameMat.userData.ownOpacity = true;
      const frameGeo = new THREE.BufferGeometry();
      const bars: THREE.BufferGeometry[] = [];
      for (const [w, d, x, z] of [[2.5, 0.06, 0, 1.22], [2.5, 0.06, 0, -1.22], [0.06, 2.5, 1.22, 0], [0.06, 2.5, -1.22, 0]]) {
        const b = new THREE.BoxGeometry(w, 0.05, d);
        b.translate(x, 0, z);
        bars.push(b);
      }
      const frame = new THREE.Mesh(mergeGeos(bars, frameGeo), frameMat);
      const holder = new THREE.Group();
      holder.add(mesh, frame);
      layerGroup.add(holder);
      layers.push({ mesh, frame, mat, frameMat });
    });
    root.add(layerGroup);
    const pool = glowDisc('#d9a441', 2.2, 0.25, true);
    pool.position.y = -0.05;
    root.add(pool);
    return {
      root,
      update(p, time) {
        const alive = 1 - fx.uDissolve.value;
        layers.forEach((L, i) => {
          const holder = L.mesh.parent!;
          const rise = elasticOut(seg(p, 0.08 + i * 0.07, 0.42 + i * 0.07));
          const leave = smooth(seg(p, 0.68 + i * 0.04, 0.9 + i * 0.02));
          holder.position.y = 0.006 * (i + 1) + rise * (0.34 * (i + 1)) + leave * 1.6;
          holder.rotation.y = rise * (i - 2) * 0.04 + Math.sin(time * 0.6 + i) * 0.015 * rise;
          holder.rotation.z = Math.sin(time * 0.5 + i * 1.3) * 0.02 * rise;
          L.mat.opacity = (1 - leave) * alive;
          L.frameMat.opacity = smooth(seg(p, 0.12 + i * 0.07, 0.3 + i * 0.07)) * (1 - leave) * alive;
          L.frame.visible = L.frameMat.opacity > 0.01;
          L.mat.emissive.set(SCREENS[i].color);
          L.mat.emissiveIntensity = 0.25 * kick(seg(p, 0.1 + i * 0.07, 0.4 + i * 0.07)) + 0.05;
        });
        baseGroup.position.y = -0.02 * Math.sin(time);
      },
    };
  },
};

function mergeGeos(geos: THREE.BufferGeometry[], target = new THREE.BufferGeometry()) {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  for (const g of geos) {
    const gi = g.index ? g.toNonIndexed() : g;
    pos.push(...(gi.attributes.position.array as Float32Array));
    nor.push(...(gi.attributes.normal.array as Float32Array));
    if (gi.attributes.uv) uv.push(...(gi.attributes.uv.array as Float32Array));
  }
  target.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  target.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (uv.length) target.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return target;
}
export { mergeGeos };

/* ========================================== 04 DYE BATH ========================================== */
const dye: StageDef = {
  id: 'dye',
  short: 'Dye',
  kicker: 'Piece dyeing',
  title: 'The Dye Bath',
  caption: 'Hot, mildly acidic water carries crimson dye into the degummed cloth, where it bonds to the silk protein.',
  facts: ['Acid dyes bind to charged amino groups in fibroin', 'Bath held around 85–90 °C, pH 4–5', 'Run in reverse here: the colour drains away'],
  scale: '≈ 1.5 m vat',
  duration: 10,
  palette: pal({ sky: ['#140910', '#2c0d18', '#060205'], halo: '#b0213e', accent: '#ff5c7a', key: ['#ffe2cc', 2.4], rim: ['#ff6d86', 3], bloom: 0.75 }),
  shot: { target: [0, 0.25, 0], targetEnd: [0, 0.6, 0], dist: [6.2, 5.2], yaw: [-20, 28], pitch: [22, 12], fov: [32, 32] },
  build({ m }) {
    const root = new THREE.Group();
    // stainless vat
    const steel = m.std('#9aa2ad', { metalness: 0.95, roughness: 0.28 });
    const vatGeo = new THREE.LatheGeometry(
      [V(0, -1.05), V(1.18, -1.05), V(1.22, -0.95), V(1.22, 0.2), V(1.28, 0.22), V(1.28, 0.27), V(1.17, 0.27), V(1.17, -0.98)].map((v) => new THREE.Vector2(v.x, v.y)),
      72,
    );
    const vat = new THREE.Mesh(vatGeo, steel);
    const vatGroup = new THREE.Group();
    vatGroup.add(vat);
    // liquid
    const liquidGeo = new THREE.CircleGeometry(1.17, 72, 0, Math.PI * 2);
    liquidGeo.rotateX(-Math.PI / 2);
    const liquidBase = Float32Array.from(liquidGeo.attributes.position.array as Float32Array);
    const liquid = new THREE.Mesh(
      liquidGeo,
      m.std('#7a0f26', { roughness: 0.08, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05, emissive: new THREE.Color('#3a0412'), emissiveIntensity: 0.6 }),
    );
    liquid.position.y = 0.02;
    vatGroup.add(liquid);
    root.add(vatGroup);

    // cloth folded over a rod, being lifted out of the bath
    const rodGroup = new THREE.Group();
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.2, 16), m.std('#6b4a2c', { roughness: 0.55 }));
    rod.rotation.z = Math.PI / 2;
    rodGroup.add(rod);
    const L = 3.2;
    const clothGeo = new THREE.PlaneGeometry(1.5, L, 30, 120);
    const cp = clothGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cp.count; i++) {
      const x = cp.getX(i);
      const s = (cp.getY(i) + L / 2) / L; // 0..1 along the cloth
      // drape: down one side, over the rod, down the other
      const arc = 0.12;
      const half = 0.5;
      let y: number;
      let z: number;
      const d = (s - half) * L;
      if (Math.abs(d) < arc * Math.PI * 0.5) {
        const a = d / arc;
        y = Math.cos(a) * arc;
        z = Math.sin(a) * arc;
      } else {
        const sign = Math.sign(d);
        const rest = Math.abs(d) - arc * Math.PI * 0.5;
        y = -rest;
        z = sign * (arc + rest * 0.12);
      }
      cp.setXYZ(i, x, y, z + 0.02 * Math.sin(x * 6 + s * 20));
    }
    clothGeo.computeVertexNormals();
    const wave = makeWave('#f2e6cf', [0, -1, 0]);
    wave.uWaveMix.value = 1;
    wave.uWaveGlow.value = 1.6;
    wave.uWaveWidth.value = 0.05;
    const clothMat = m.silk('#9a1530', { roughness: 0.4 }, wave);
    const cloth = new THREE.Mesh(clothGeo, clothMat);
    rodGroup.add(cloth);
    root.add(rodGroup);

    // dye molecules leaving the cloth (the reverse of dyeing)
    const COUNT = 420;
    const mol = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.022, 0), m.glow('#ff2d55', 3), COUNT);
    const seeds = Array.from({ length: COUNT }, (_, i) => {
      const r = rng(900 + i);
      return { x: (r() - 0.5) * 1.4, side: r() < 0.5 ? -1 : 1, ph: r(), sp: 0.15 + r() * 0.2, sw: r() * 6 };
    });
    root.add(mol);
    // steam
    const steamPts = new Float32Array(160 * 3);
    const steamGeo = new THREE.BufferGeometry();
    steamGeo.setAttribute('position', new THREE.BufferAttribute(steamPts, 3));
    const steam = new THREE.Points(steamGeo, new THREE.PointsMaterial({ color: '#ffd8d8', size: 0.28, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, map: softDot() }));
    root.add(steam);
    const dummy = new THREE.Object3D();
    let frontY = 1;
    const pool = glowDisc('#ff3355', 2, 0.35, true);
    pool.position.y = -1.08;
    root.add(pool);
    return {
      root,
      update(p, time) {
        const lift = smoother(seg(p, 0.0, 1.0));
        rodGroup.position.y = lerp(1.05, 1.35, lift) + 0.03 * Math.sin(time * 1.4);
        rodGroup.rotation.z = 0.03 * Math.sin(time * 0.8);
        const surface = liquid.position.y;
        // reverse time: the colour drains from the top of the cloth down into the bath
        const yFront = lerp(rodGroup.position.y + 0.25, surface - 0.05, smoother(seg(p, 0.12, 0.85)));
        wave.uWaveFront.value = -yFront;
        frontY = yFront;
        const lp = liquidGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < lp.count; i++) {
          const x = liquidBase[i * 3];
          const z = liquidBase[i * 3 + 2];
          const r = Math.hypot(x, z);
          lp.setY(i, 0.015 * Math.sin(r * 9 - time * 3) * (1 - r / 1.2) + 0.01 * Math.sin(x * 4 + time));
        }
        lp.needsUpdate = true;
        liquidGeo.computeVertexNormals();
        seeds.forEach((s, i) => {
          const life = (time * s.sp + s.ph) % 1;
          const startY = Math.max(surface + 0.02, frontY);
          const y = lerp(startY, surface - 0.9, smooth(life));
          const spiral = life * 4 + s.sw;
          dummy.position.set(s.x + Math.sin(spiral) * 0.25 * life, y, s.side * (0.16 + life * 0.5) + Math.cos(spiral) * 0.2 * life);
          dummy.scale.setScalar(Math.max(0.001, Math.sin(life * Math.PI)) * (0.6 + lift));
          dummy.updateMatrix();
          mol.setMatrixAt(i, dummy.matrix);
        });
        mol.instanceMatrix.needsUpdate = true;
        for (let i = 0; i < 160; i++) {
          const r = rng(4000 + i);
          const life = (time * (0.08 + r() * 0.05) + r()) % 1;
          const a = r() * Math.PI * 2;
          const rad = r() * 1.0;
          steamPts[i * 3] = Math.cos(a) * rad + Math.sin(time + i) * 0.1 * life;
          steamPts[i * 3 + 1] = surface + life * 2.2;
          steamPts[i * 3 + 2] = Math.sin(a) * rad;
        }
        steamGeo.attributes.position.needsUpdate = true;
      },
    };
  },
};

let dotTex: THREE.CanvasTexture | null = null;
export function softDot() {
  if (!dotTex)
    dotTex = canvasTexture(64, 64, (g) => {
      const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0, 'rgba(255,255,255,1)');
      grd.addColorStop(0.4, 'rgba(255,255,255,0.35)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 64);
    });
  return dotTex;
}

/** Fine filament streaks along a thread's length, used as a colour map on yarn tubes. */
let fibreTex: THREE.CanvasTexture | null = null;
export function fibreTexture() {
  if (!fibreTex) {
    fibreTex = canvasTexture(256, 64, (g) => {
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, 256, 64);
      const r = rng(77);
      for (let k = 0; k < 120; k++) {
        g.strokeStyle = `rgba(120,95,60,${0.05 + r() * 0.12})`;
        g.lineWidth = 0.6 + r() * 1.2;
        const y = r() * 64;
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(256, y + (r() - 0.5) * 24);
        g.stroke();
      }
    });
    fibreTex.wrapS = fibreTex.wrapT = THREE.RepeatWrapping;
  }
  return fibreTex;
}

/* ========================================== 05 TWILL ============================================= */
const twill: StageDef = {
  id: 'twill',
  short: 'Weave',
  kicker: '× 40 magnification',
  title: 'Inside the Twill',
  caption: 'Zoom in and the cloth becomes threads: each weft passes over two warps and under two, stepping one along every row.',
  facts: ['2/2 twill: the step makes the diagonal rib', 'Warp runs the length, weft runs across', 'Woven “in the gum”: raw silk, still stiff with sericin'],
  scale: '≈ 2 mm',
  duration: 10,
  palette: pal({ sky: ['#0d0c12', '#1d1a24', '#050407'], halo: '#6a5a3a', accent: '#f1d49a', key: ['#fff3e0', 2.8], rim: ['#a8c4ff', 2.6], bloom: 0.55 }),
  shot: { target: [0, 0, 0], dist: [4.6, 3.6], yaw: [35, -10], pitch: [48, 30], fov: [30, 32], roll: [-4, 2] },
  build({ m }) {
    const root = new THREE.Group();
    const N = 14;
    const SP = 0.2;
    const A = 0.055;
    const R = 0.075;
    const tex = fibreTexture().clone();
    tex.repeat.set(6, 1);
    tex.needsUpdate = true;
    const warpMat = m.silk('#ecd6a4', { map: tex, roughness: 0.55, sheenColor: new THREE.Color('#fff0cc'), sheen: 0.6 });
    const weftMat = m.silk('#e3c98f', { map: tex, roughness: 0.58, sheenColor: new THREE.Color('#ffeec4'), sheen: 0.6 });
    const warps: THREE.Mesh[] = [];
    const wefts: THREE.Mesh[] = [];
    const weave = new THREE.Group();
    for (let j = 0; j < N; j++) {
      const w = new THREE.Mesh(new THREE.BufferGeometry(), warpMat);
      warps.push(w);
      weave.add(w);
      const f = new THREE.Mesh(new THREE.BufferGeometry(), weftMat);
      wefts.push(f);
      weave.add(f);
    }
    root.add(weave);
    const over = (i: number, j: number) => ((i + j) % 4 < 2 ? 1 : -1); // +1: warp j over weft i
    const build = (spread: number, pulled: number[]) => {
      const sp = SP * spread;
      const half = ((N - 1) * sp) / 2;
      for (let j = 0; j < N; j++) {
        const pts: THREE.Vector3[] = [];
        const x = j * sp - half;
        pts.push(V(x, 0, -half - sp));
        for (let i = 0; i < N; i++) pts.push(V(x, A * over(i, j) * (2 - spread) * 0.9, i * sp - half));
        pts.push(V(x, 0, half + sp));
        warps[j].geometry.dispose();
        warps[j].geometry = tube(pts, R, N * 8, 10);
      }
      for (let i = 0; i < N; i++) {
        const pts: THREE.Vector3[] = [];
        const z = i * sp - half;
        const slide = pulled[i];
        pts.push(V(-half - sp + slide, 0, z));
        for (let j = 0; j < N; j++) pts.push(V(j * sp - half + slide, -A * over(i, j) * (2 - spread) * 0.9, z));
        pts.push(V(half + sp + slide, 0, z));
        wefts[i].geometry.dispose();
        wefts[i].geometry = tube(pts, R * 0.95, N * 8, 10);
      }
    };
    const pulled = new Array(N).fill(0);
    build(1, pulled);
    let lastKey = '';
    const pool = glowDisc('#f1d49a', 2.4, 0.18, true);
    pool.position.y = -0.4;
    root.add(pool);
    return {
      root,
      update(p, time) {
        const spread = 1 + 0.55 * elasticOut(seg(p, 0.25, 0.6));
        for (let i = 0; i < N; i++) pulled[i] = 6 * backOut(seg(p, 0.62 + i * 0.022, 0.8 + i * 0.022)) * (i % 2 ? 1 : -1);
        const key = spread.toFixed(3) + pulled.map((v) => v.toFixed(2)).join(',');
        if (key !== lastKey) {
          build(spread, pulled);
          lastKey = key;
        }
        weave.rotation.y = time * 0.04;
        weave.position.y = Math.sin(time * 0.7) * 0.03;
      },
    };
  },
};

/* ============================================ 06 LOOM ============================================ */
const loom: StageDef = {
  id: 'loom',
  short: 'Loom',
  kicker: 'Weaving',
  title: 'The Loom',
  caption: 'Shafts lift alternate warp threads to open a shed, the shuttle carries the weft through, and the reed beats it home.',
  facts: ['Thousands of warp ends for a scarf-width cloth', 'Each pass of the shuttle is one “pick”', 'Shed → pick → beat, repeated row after row'],
  scale: '≈ 1.6 m loom',
  duration: 11,
  palette: pal({ sky: ['#120d09', '#241912', '#060403'], halo: '#8a5a2a', accent: '#e9b872', key: ['#ffe2bc', 3], rim: ['#8fb4ff', 2.2], bloom: 0.5 }),
  shot: { target: [0, 0.2, 0], targetEnd: [0.2, 0.1, 0.2], dist: [6.4, 4.6], yaw: [58, 18], pitch: [22, 28], fov: [32, 30] },
  build({ m }) {
    const root = new THREE.Group();
    const wood = m.std('#7b5233', { roughness: 0.62 });
    const darkWood = m.std('#4b311f', { roughness: 0.7 });
    const frame = new THREE.Group();
    const post = (x: number, z: number, h: number) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.12, h, 0.12), wood);
      b.position.set(x, h / 2 - 1.2, z);
      frame.add(b);
    };
    for (const x of [-1.25, 1.25]) {
      post(x, -1.7, 2.2);
      post(x, 0.9, 1.5);
      post(x, -0.45, 3.0);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 2.7), wood);
      rail.position.set(x, -0.25, -0.4);
      frame.add(rail);
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.9), wood);
      top.position.set(x, 1.78, -0.45);
      frame.add(top);
    }
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.1, 0.1), wood);
    topBar.position.set(0, 1.78, -0.45);
    frame.add(topBar);
    const beam = (z: number, y: number, r: number, mat: THREE.Material) => {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 2.5, 28), mat);
      c.rotation.z = Math.PI / 2;
      c.position.set(0, y, z);
      frame.add(c);
      return c;
    };
    beam(-1.7, 0.1, 0.12, darkWood); // warp beam
    const warpRoll = beam(-1.7, 0.1, 0.2, m.silk('#e8d09a'));
    warpRoll.scale.set(1, 0.92, 1);
    beam(0.9, 0.25, 0.07, wood); // breast beam
    const clothRoll = beam(0.75, -0.25, 0.17, m.silk('#e6cd96', { roughness: 0.5 }));
    root.add(frame);

    // warp threads: back beam → heddle eye → fell line, split into two shafts
    const ENDS = 72;
    const warpMat = m.silk('#ead39f', { roughness: 0.5 });
    const segGeo = new THREE.CylinderGeometry(0.006, 0.006, 1, 5, 1, true);
    segGeo.translate(0, 0.5, 0);
    segGeo.rotateX(Math.PI / 2);
    const warpA = new THREE.InstancedMesh(segGeo, warpMat, ENDS);
    const warpB = new THREE.InstancedMesh(segGeo, warpMat, ENDS);
    const threads = new THREE.Group();
    threads.add(warpA, warpB);
    root.add(threads);
    // shafts (harnesses) with heddle wires
    const metal = m.std('#b8bec7', { metalness: 0.9, roughness: 0.3 });
    const shafts = [0, 1].map((k) => {
      const g = new THREE.Group();
      for (const y of [-0.5, 0.5]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.05, 0.05), wood);
        bar.position.y = y;
        g.add(bar);
      }
      const heddles = new THREE.InstancedMesh(new THREE.BoxGeometry(0.004, 1, 0.004), metal, ENDS / 2);
      const d = new THREE.Object3D();
      for (let i = 0; i < ENDS / 2; i++) {
        d.position.set(-1.05 + ((i * 2 + k) / (ENDS - 1)) * 2.1, 0, 0);
        d.updateMatrix();
        heddles.setMatrixAt(i, d.matrix);
      }
      g.add(heddles);
      g.position.set(0, 0.35, -0.55 - k * 0.14);
      return g;
    });
    const shaftGroup = new THREE.Group();
    shaftGroup.add(...shafts);
    root.add(shaftGroup);
    // reed / beater
    const beater = new THREE.Group();
    const reedDents = new THREE.InstancedMesh(new THREE.BoxGeometry(0.008, 0.5, 0.03), metal, 90);
    const d = new THREE.Object3D();
    for (let i = 0; i < 90; i++) {
      d.position.set(-1.1 + (i / 89) * 2.2, 0.32, 0);
      d.updateMatrix();
      reedDents.setMatrixAt(i, d.matrix);
    }
    const bTop = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.07, 0.09), wood);
    bTop.position.y = 0.6;
    const bBot = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 0.16), wood);
    bBot.position.y = 0.05;
    beater.add(reedDents, bTop, bBot);
    const beaterPivot = new THREE.Group();
    beaterPivot.position.set(0, -1.15, 0.2);
    beater.position.y = 1.0;
    beaterPivot.add(beater);
    root.add(beaterPivot);
    // shuttle
    const shuttle = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.1, 24, 12), m.std('#a0612f', { roughness: 0.35, clearcoat: 0.6 }));
    body.scale.set(2.6, 0.45, 0.6);
    const tipL = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.14, 12), metal);
    tipL.rotation.z = Math.PI / 2;
    tipL.position.x = -0.3;
    const tipR = tipL.clone();
    tipR.rotation.z = -Math.PI / 2;
    tipR.position.x = 0.3;
    const bobbin = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.26, 12), m.silk('#ecd6a4'));
    bobbin.rotation.z = Math.PI / 2;
    bobbin.position.y = 0.035;
    shuttle.add(body, tipL, tipR, bobbin);
    root.add(shuttle);
    // cloth from fell line to the breast beam, with a twill texture
    const clothTex = canvasTexture(512, 512, (g) => {
      g.fillStyle = '#e9d3a0';
      g.fillRect(0, 0, 512, 512);
      drawTwill(g, 512, 0.22);
    });
    clothTex.wrapS = clothTex.wrapT = THREE.RepeatWrapping;
    clothTex.repeat.set(3, 1);
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.7), m.silk('#ffffff', { map: clothTex }));
    cloth.rotation.x = -Math.PI / 2 + 0.25;
    cloth.position.set(0, 0.18, 0.55);
    const weft = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 1, 6), m.silk('#ecd6a4'));
    weft.rotation.z = Math.PI / 2;
    const clothGroup = new THREE.Group();
    clothGroup.add(cloth, weft);
    root.add(clothGroup);
    const pool = glowDisc('#e9b872', 2.6, 0.25, true);
    pool.position.y = -1.2;
    root.add(pool);

    const dummy = new THREE.Object3D();
    const back = new THREE.Vector3();
    const eye = new THREE.Vector3();
    const fell = new THREE.Vector3();
    const place = (mesh: THREE.InstancedMesh, i: number, a: THREE.Vector3, b: THREE.Vector3) => {
      dummy.position.copy(a);
      dummy.lookAt(b);
      dummy.scale.set(1, 1, a.distanceTo(b));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    };
    return {
      root,
      update(p, time) {
        const PICK = 1.7;
        const phase = (time % PICK) / PICK;
        const pick = Math.floor(time / PICK);
        const dir = pick % 2 ? 1 : -1;
        // shed: shafts swap at the start of each pick, with a springy settle
        const swap = elasticOut(seg(phase, 0, 0.28));
        const up = pick % 2 ? swap : 1 - swap;
        const h = 0.16;
        shafts[0].position.y = 0.35 + lerp(-h, h, up);
        shafts[1].position.y = 0.35 + lerp(h, -h, up);
        for (let i = 0; i < ENDS; i++) {
          const x = -1.05 + (i / (ENDS - 1)) * 2.1;
          const k = i % 2;
          back.set(x, 0.28, -1.62);
          eye.set(x, shafts[k].position.y, shafts[k].position.z);
          fell.set(x, 0.27, 0.22);
          const mesh = k ? warpB : warpA;
          place(mesh, (i - k) / 2 * 2 + 0, back, eye);
          place(mesh, (i - k) / 2 * 2 + 1, eye, fell);
        }
        warpA.instanceMatrix.needsUpdate = true;
        warpB.instanceMatrix.needsUpdate = true;
        // shuttle flies through the open shed
        const fly = smoother(seg(phase, 0.24, 0.66));
        shuttle.position.set(dir * lerp(-1.7, 1.7, fly), 0.3, -0.05);
        shuttle.rotation.y = Math.sin(fly * Math.PI) * 0.05 * dir;
        const fromX = dir * -1.15;
        const toX = shuttle.position.x;
        weft.position.set((fromX + toX) / 2, 0.3, -0.05);
        weft.scale.y = Math.max(0.001, Math.abs(toX - fromX));
        weft.visible = fly > 0.02 && fly < 0.999 && phase < 0.75;
        // beat: the reed swings forward to the fell line and back
        const beat = Math.sin(seg(phase, 0.7, 0.95) * Math.PI);
        beaterPivot.rotation.x = 0.16 * beat - 0.12;
        clothRoll.rotation.x = time * 0.05;
        warpRoll.rotation.x = time * 0.05;
        void p;
      },
    };
  },
};

export const TEXTILE_STAGES: StageDef[] = [scarf, hem, print, dye, twill, loom];
