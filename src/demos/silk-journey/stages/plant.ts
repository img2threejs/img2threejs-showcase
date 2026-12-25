import * as THREE from 'three';
import {
  canvasTexture, cupLeaf, elasticOut, glowDisc, kick, leafShape, lerp, rng, seg, smooth, smoother, tube, V,
} from '../kit';
import type { StageDef } from '../types';
import { buildWorm } from './worm';
import { mergeGeos, pal, softDot } from './textile';

/* ========================================= LEAF CELLS =========================================== */
const cells: StageDef = {
  id: 'cells',
  short: 'Cells',
  kicker: 'Inside the leaf',
  title: 'Sunlight Into Protein',
  caption: 'Inside the leaf, palisade cells packed with chloroplasts turn light, water and CO₂ into sugars. With nitrogen from the soil, the tree builds the proteins the silkworm will eat.',
  facts: ['Most chloroplasts sit in the palisade layer', 'Stomata on the underside open to take in CO₂', 'Air spaces in the spongy layer let gases flow'],
  scale: '≈ 0.2 mm section · × 500',
  duration: 11,
  palette: pal({ sky: ['#050a05', '#0f2010', '#020402'], halo: '#1f5a22', accent: '#8aff7a', exposure: 0.85, key: ['#f4ffe8', 2.0], rim: ['#9affb0', 2.0], bloom: 0.45 }),
  shot: { target: [0, 0, 0], targetEnd: [0.2, -0.1, 0], dist: [7.4, 5.6], yaw: [-35, 25], pitch: [22, 10], fov: [30, 32], roll: [3, -3] },
  build({ m }) {
    const root = new THREE.Group();
    const W = 4.2;
    const D = 1.8;
    const layers: { g: THREE.Group; y: number }[] = [];
    const addLayer = (g: THREE.Group, y: number) => {
      g.position.y = y;
      root.add(g);
      layers.push({ g, y });
    };
    // cuticle
    const cut = new THREE.Group();
    cut.add(new THREE.Mesh(new THREE.BoxGeometry(W, 0.06, D), m.glass('#e8ffd0', { opacity: 0.35, roughness: 0.05 })));
    addLayer(cut, 1.25);
    // upper epidermis: flat, clear cells
    const epiGeo = new THREE.BoxGeometry(0.38, 0.22, 0.36, 2, 2, 2);
    const epiMat = m.glass('#d9f7c0', { opacity: 0.2, roughness: 0.2 });
    const epiU = new THREE.Group();
    const epiEdges = new THREE.LineBasicMaterial({ color: '#c8ffb0', transparent: true, opacity: 0.35 });
    const epiEdgeGeo = new THREE.EdgesGeometry(epiGeo);
    for (let i = 0; i < 11; i++)
      for (let k = 0; k < 5; k++) {
        const c = new THREE.Mesh(epiGeo, epiMat);
        c.position.set(-W / 2 + 0.19 + i * 0.382, 0, -D / 2 + 0.18 + k * 0.36);
        epiU.add(c);
        const e = new THREE.LineSegments(epiEdgeGeo, epiEdges);
        e.position.copy(c.position);
        epiU.add(e);
      }
    addLayer(epiU, 1.08);
    // palisade: tall columns, each with chloroplasts streaming around its wall
    const palGeo = new THREE.CapsuleGeometry(0.13, 0.62, 6, 16);
    const palCells = new THREE.InstancedMesh(palGeo, m.glass('#5fb34a', { opacity: 0.2, roughness: 0.25 }), 14 * 6);
    const palPos: THREE.Vector3[] = [];
    const d = new THREE.Object3D();
    let n = 0;
    for (let i = 0; i < 14; i++)
      for (let k = 0; k < 6; k++) {
        const p = V(-W / 2 + 0.15 + i * 0.29, 0, -D / 2 + 0.15 + k * 0.3);
        palPos.push(p);
        d.position.copy(p);
        d.updateMatrix();
        palCells.setMatrixAt(n++, d.matrix);
      }
    const pal1 = new THREE.Group();
    pal1.add(palCells);
    const CH = palPos.length * 7;
    const chloro = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), m.glow('#2fb82a', 0.6, { roughness: 0.4 }), CH);
    pal1.add(chloro);
    addLayer(pal1, 0.5);
    // spongy mesophyll: lumpy, loosely packed cells with air between
    const sp = new THREE.Group();
    const lump = new THREE.IcosahedronGeometry(0.16, 2);
    const lp = lump.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < lp.count; i++) {
      const v = V(lp.getX(i), lp.getY(i), lp.getZ(i));
      v.multiplyScalar(1 + 0.18 * Math.sin(v.x * 20) * Math.cos(v.y * 17 + v.z * 9));
      lp.setXYZ(i, v.x, v.y, v.z);
    }
    lump.computeVertexNormals();
    const SPN = 64;
    const sponge = new THREE.InstancedMesh(lump, m.glass('#86c06a', { opacity: 0.26, roughness: 0.3 }), SPN);
    const sr = rng(12);
    for (let i = 0; i < SPN; i++) {
      d.position.set((sr() - 0.5) * (W - 0.3), (sr() - 0.5) * 0.45, (sr() - 0.5) * (D - 0.3));
      d.rotation.set(sr() * 3, sr() * 3, sr() * 3);
      d.scale.set(1 + sr() * 0.6, 0.7 + sr() * 0.4, 1 + sr() * 0.5);
      d.updateMatrix();
      sponge.setMatrixAt(i, d.matrix);
    }
    sp.add(sponge);
    // a vein: xylem and phloem in a bundle sheath
    const vein = new THREE.Group();
    const sheath = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, D, 24, 1, true), m.glass('#cfeea0', { opacity: 0.3 }));
    sheath.rotation.x = Math.PI / 2;
    vein.add(sheath);
    for (let i = 0; i < 5; i++) {
      const xy = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 16), m.std('#e6d28a', { roughness: 0.5 }));
      xy.position.set(-0.12 + (i % 3) * 0.1, 0.06 - Math.floor(i / 3) * 0.1, 0);
      vein.add(xy);
      const xyTube = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, D, 10, 1, true), m.glass('#f0e0a0', { opacity: 0.25 }));
      xyTube.rotation.x = Math.PI / 2;
      xyTube.position.copy(xy.position);
      vein.add(xyTube);
    }
    vein.position.set(0.9, 0, 0);
    sp.add(vein);
    addLayer(sp, -0.12);
    // lower epidermis with stomata: pairs of kidney-shaped guard cells
    const epiL = new THREE.Group();
    for (let i = 0; i < 11; i++)
      for (let k = 0; k < 5; k++) {
        if ((i === 2 || i === 7) && k === 2) continue;
        const c = new THREE.Mesh(epiGeo, epiMat);
        c.position.set(-W / 2 + 0.19 + i * 0.382, 0, -D / 2 + 0.18 + k * 0.36);
        epiL.add(c);
      }
    const guardMat = m.std('#5fbf4a', { roughness: 0.35, clearcoat: 0.6 });
    const guards: THREE.Mesh[] = [];
    for (const i of [2, 7]) {
      for (const s of [-1, 1]) {
        const gc = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.055, 10, 24, Math.PI), guardMat);
        gc.rotation.x = Math.PI / 2;
        gc.rotation.z = s > 0 ? -Math.PI / 2 : Math.PI / 2;
        gc.position.set(-W / 2 + 0.19 + i * 0.382, 0, 0);
        gc.userData.side = s;
        guards.push(gc);
        epiL.add(gc);
      }
    }
    addLayer(epiL, -0.62);
    // gas exchange: CO2 drifting in through the stomata, O2 drifting out
    const GAS = 220;
    const gasPos = new Float32Array(GAS * 3);
    const gasCol = new Float32Array(GAS * 3);
    const gasGeo = new THREE.BufferGeometry();
    gasGeo.setAttribute('position', new THREE.BufferAttribute(gasPos, 3));
    gasGeo.setAttribute('color', new THREE.BufferAttribute(gasCol, 3));
    const gas = new THREE.Points(gasGeo, new THREE.PointsMaterial({ size: 0.08, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, map: softDot() }));
    root.add(gas);
    // sunlight from above
    const sun = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.3, 3), new THREE.MeshBasicMaterial({ map: canvasTexture(32, 128, (g) => {
      const grd = g.createLinearGradient(0, 0, 0, 128);
      grd.addColorStop(0, 'rgba(255,250,200,0.7)');
      grd.addColorStop(1, 'rgba(255,250,200,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 32, 128);
    }), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    sun.position.set(0, 2.7, 0);
    root.add(sun);
    const sunB = sun.clone();
    sunB.rotation.y = Math.PI / 2;
    sunB.scale.x = D / W;
    root.add(sunB);
    const chData = Array.from({ length: CH }, (_, i) => {
      const r = rng(2000 + i);
      return { cell: Math.floor(i / 7), ph: r() * Math.PI * 2, y: (r() - 0.5) * 0.6, sp: 0.4 + r() * 0.4 };
    });
    return {
      root,
      update(p, time) {
        // the section assembles layer by layer, top to bottom, each landing with a bounce
        layers.forEach((l, i) => {
          const k = elasticOut(seg(p, 0.04 + i * 0.06, 0.42 + i * 0.06));
          l.g.position.y = l.y + (1 - k) * (1.6 + i * 0.4);
          l.g.scale.setScalar(0.6 + 0.4 * Math.min(1.2, k));
          // and pulls apart a little so you can see each layer
          l.g.position.y += smooth(seg(p, 0.55, 0.8)) * (2 - i) * 0.12;
        });
        chData.forEach((c, i) => {
          const base = palPos[c.cell];
          const a = c.ph + time * c.sp; // cytoplasmic streaming
          d.position.set(base.x + Math.cos(a) * 0.1, c.y + Math.sin(time * c.sp + c.ph) * 0.15, base.z + Math.sin(a) * 0.1);
          d.rotation.set(a, 0, a * 0.5);
          d.scale.set(0.05, 0.028, 0.04);
          d.updateMatrix();
          chloro.setMatrixAt(i, d.matrix);
        });
        chloro.instanceMatrix.needsUpdate = true;
        const open = 0.5 + 0.5 * smooth(seg(p, 0.3, 0.6));
        guards.forEach((g) => (g.position.z = g.userData.side * 0.05 * open));
        for (let i = 0; i < GAS; i++) {
          const r = rng(3000 + i);
          const st = r() < 0.5 ? 2 : 7;
          const inbound = i % 2 === 0;
          const life = (time * (0.15 + r() * 0.1) + r()) % 1;
          const x0 = -W / 2 + 0.19 + st * 0.382;
          const y = inbound ? lerp(-1.6, 0.2, life) : lerp(0.2, -1.6, life);
          const spread = Math.abs(y + 0.62) * 0.8;
          gasPos[i * 3] = x0 + (r() - 0.5) * spread;
          gasPos[i * 3 + 1] = y;
          gasPos[i * 3 + 2] = (r() - 0.5) * spread;
          const c = inbound ? [0.55, 0.75, 1] : [0.6, 1, 0.75];
          const f = Math.sin(life * Math.PI) * smooth(seg(p, 0.3, 0.5));
          gasCol[i * 3] = c[0] * f;
          gasCol[i * 3 + 1] = c[1] * f;
          gasCol[i * 3 + 2] = c[2] * f;
        }
        gasGeo.attributes.position.needsUpdate = true;
        gasGeo.attributes.color.needsUpdate = true;
        (sun.material as THREE.MeshBasicMaterial).opacity = 0.25 + 0.1 * Math.sin(time * 0.7);
      },
    };
  },
};

/* =========================================== TREE =============================================== */
const tree: StageDef = {
  id: 'tree',
  short: 'Mulberry',
  kicker: 'The mulberry tree',
  title: 'Morus alba',
  caption: 'Every silk scarf begins as sunlight on white mulberry leaves. Growers keep the trees low and prune them hard so fresh leaves can be picked by hand.',
  facts: ['White mulberry: the silkworm’s only natural host', 'Silk farming in China goes back 5,000 years', 'Its berries ripen white, pink or purple'],
  scale: '≈ 3 m tree',
  duration: 11,
  palette: pal({ sky: ['#1a2a3a', '#5a7a6a', '#0a1208'], halo: '#d8f0a0', accent: '#d0ff8a', key: ['#fff4d8', 3.2], rim: ['#ffe0a0', 2.6], exposure: 1.05, bloom: 0.6 }),
  shot: { target: [0, 1.2, 0], targetEnd: [0, 1.5, 0], dist: [8.4, 6.6], yaw: [-40, 30], pitch: [6, 14], fov: [34, 32], roll: [-2, 2] },
  build({ m }) {
    const root = new THREE.Group();
    const r = rng(77);
    const branchGeos: THREE.BufferGeometry[] = [];
    const tips: { p: THREE.Vector3; d: THREE.Vector3; depth: number }[] = [];
    const grow = (start: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, depth: number) => {
      const pts = [start.clone()];
      let cur = start.clone();
      const dd = dir.clone();
      for (let i = 0; i < 4; i++) {
        dd.add(V((r() - 0.5) * 0.3, 0.06, (r() - 0.5) * 0.3)).normalize();
        cur = cur.clone().addScaledVector(dd, len / 4);
        pts.push(cur);
      }
      branchGeos.push(tube(pts, rad, 12, 7));
      if (depth >= 4) {
        tips.push({ p: cur, d: dd, depth });
        return;
      }
      const kids = depth === 0 ? 4 : 2 + Math.floor(r() * 2);
      for (let k = 0; k < kids; k++) {
        const a = (k / kids) * Math.PI * 2 + r();
        const nd = dd.clone().add(V(Math.cos(a) * 0.8, 0.25, Math.sin(a) * 0.8)).normalize();
        grow(cur, nd, len * (0.62 + r() * 0.12), rad * 0.62, depth + 1);
      }
      if (depth >= 2) tips.push({ p: cur, d: dd, depth });
    };
    // a pollarded trunk: short and thick, branching into a dome
    grow(V(0, -0.6, 0), V(0, 1, 0), 1.5, 0.16, 0);
    const bark = canvasTexture(128, 256, (g) => {
      g.fillStyle = '#6a5a48';
      g.fillRect(0, 0, 128, 256);
      const br = rng(4);
      for (let i = 0; i < 160; i++) {
        g.fillStyle = `rgba(${40 + br() * 40},${32 + br() * 30},${24 + br() * 20},${0.3 + br() * 0.4})`;
        g.fillRect(br() * 128, br() * 256, 1 + br() * 3, 8 + br() * 30);
      }
    });
    bark.wrapS = bark.wrapT = THREE.RepeatWrapping;
    bark.repeat.set(1, 4);
    const wood = new THREE.Mesh(mergeGeos(branchGeos), m.std('#ffffff', { map: bark, roughness: 0.85 }));
    const treeG = new THREE.Group();
    treeG.add(wood);
    // leaves: clustered around branch tips, swaying in the breeze
    const leafGeo = cupLeaf(new THREE.ShapeGeometry(leafShape(0.3, 20, 0.05), 6), 0.4, 0.5);
    leafGeo.translate(0, 0.2, 0);
    const LEAVES = 1500;
    const leaves = new THREE.InstancedMesh(leafGeo, m.std('#4f9a3a', { roughness: 0.5, clearcoat: 0.5, clearcoatRoughness: 0.3, side: THREE.DoubleSide, sheen: 0.4, sheenColor: new THREE.Color('#d0ff9a') }), LEAVES);
    const lc = new THREE.Color();
    const leafData = Array.from({ length: LEAVES }, (_, i) => {
      const t = tips[i % tips.length];
      const o = V((r() - 0.5) * 0.9, (r() - 0.3) * 0.6, (r() - 0.5) * 0.9);
      lc.setHSL(0.26 + r() * 0.06, 0.45 + r() * 0.2, 0.28 + r() * 0.14);
      leaves.setColorAt(i, lc);
      return { p: t.p.clone().add(o), rx: r() * Math.PI, ry: r() * Math.PI * 2, s: 0.7 + r() * 0.6, ph: r() * 6, delay: r() };
    });
    treeG.add(leaves);
    // berries: little clusters of drupelets, white through purple
    const drupe = new THREE.SphereGeometry(0.018, 8, 6);
    const bGeos: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 14; k++) {
      const g = drupe.clone();
      g.translate(Math.cos(k * 2.4) * 0.025, (k / 14) * 0.09, Math.sin(k * 2.4) * 0.025);
      bGeos.push(g);
    }
    const berryGeo = mergeGeos(bGeos);
    const BERRIES = 90;
    const berries = new THREE.InstancedMesh(berryGeo, m.std('#ffffff', { roughness: 0.2, clearcoat: 1 }), BERRIES);
    const berryCols = ['#f2ead8', '#e8a0b0', '#a8325a', '#4a1430'];
    const berryData = Array.from({ length: BERRIES }, (_, i) => {
      const t = tips[Math.floor(r() * tips.length)];
      berries.setColorAt(i, lc.set(berryCols[Math.floor(r() * berryCols.length)]));
      return { p: t.p.clone().add(V((r() - 0.5) * 0.5, -0.1 - r() * 0.2, (r() - 0.5) * 0.5)), delay: r() };
    });
    treeG.add(berries);
    root.add(treeG);
    // ground and grass
    const ground = new THREE.Mesh(new THREE.CircleGeometry(5, 64), m.std('#2f4a22', { roughness: 0.95 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.6;
    root.add(ground);
    const GR = 900;
    const grassGeo = new THREE.ConeGeometry(0.012, 0.22, 3);
    grassGeo.translate(0, 0.11, 0);
    const grass = new THREE.InstancedMesh(grassGeo, m.std('#5f8a3a', { roughness: 0.8 }), GR);
    const grassData = Array.from({ length: GR }, () => {
      const a = r() * Math.PI * 2;
      const rad = 0.4 + Math.sqrt(r()) * 4.4;
      return { x: Math.cos(a) * rad, z: Math.sin(a) * rad, s: 0.5 + r() * 1.2, ph: r() * 6 };
    });
    root.add(grass);
    // god rays through the canopy
    const rayTex = canvasTexture(64, 256, (g) => {
      const grd = g.createLinearGradient(0, 0, 0, 256);
      grd.addColorStop(0, 'rgba(255,245,210,0.9)');
      grd.addColorStop(1, 'rgba(255,245,210,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 256);
    });
    const rays = new THREE.Group();
    for (let i = 0; i < 7; i++) {
      const ray = new THREE.Mesh(new THREE.PlaneGeometry(0.4 + r() * 0.5, 6), new THREE.MeshBasicMaterial({ map: rayTex, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      ray.position.set(-1.5 + i * 0.55, 1.8, -0.6 + (r() - 0.5));
      ray.rotation.z = 0.45;
      ray.rotation.y = (r() - 0.5) * 0.6;
      ray.userData.ph = r() * 6;
      rays.add(ray);
    }
    root.add(rays);
    // a basket of picked leaves at the foot of the tree
    const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.32, 0.38, 24, 3, true), m.std('#9a7444', { roughness: 0.9, side: THREE.DoubleSide }));
    basket.position.set(1.6, -0.41, 0.9);
    root.add(basket);
    const pile = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), m.std('#4f9a3a', { roughness: 0.6 }));
    pile.scale.y = 0.35;
    pile.position.set(1.6, -0.24, 0.9);
    root.add(pile);
    const dummy = new THREE.Object3D();
    const pollen = new Float32Array(160 * 3);
    const pollenGeo = new THREE.BufferGeometry();
    pollenGeo.setAttribute('position', new THREE.BufferAttribute(pollen, 3));
    root.add(new THREE.Points(pollenGeo, new THREE.PointsMaterial({ color: '#fff4c0', size: 0.05, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending, map: softDot() })));
    return {
      root,
      update(p, time) {
        const g = elasticOut(seg(p, 0.0, 0.45));
        wood.scale.set(lerp(0.55, 1, g), lerp(0.3, 1, g), lerp(0.55, 1, g));
        wood.position.y = 0;
        const wind = Math.sin(time * 0.9) * 0.5 + Math.sin(time * 2.3) * 0.2;
        leafData.forEach((l, i) => {
          const s = elasticOut(seg(p, 0.15 + l.delay * 0.4, 0.45 + l.delay * 0.4)) * l.s;
          dummy.position.set(l.p.x * lerp(0.55, 1, g), l.p.y * lerp(0.3, 1, g) - 0.6 * (1 - lerp(0.3, 1, g)), l.p.z * lerp(0.55, 1, g));
          dummy.rotation.set(l.rx + Math.sin(time * 3 + l.ph) * 0.15 * (0.6 + wind), l.ry, Math.sin(time * 2.2 + l.ph) * 0.2);
          dummy.scale.setScalar(Math.max(0.0001, s));
          dummy.updateMatrix();
          leaves.setMatrixAt(i, dummy.matrix);
        });
        leaves.instanceMatrix.needsUpdate = true;
        berryData.forEach((b, i) => {
          const s = elasticOut(seg(p, 0.45 + b.delay * 0.3, 0.7 + b.delay * 0.3));
          dummy.position.copy(b.p);
          dummy.rotation.set(Math.PI + Math.sin(time * 2 + i) * 0.1, 0, 0);
          dummy.scale.setScalar(Math.max(0.0001, s));
          dummy.updateMatrix();
          berries.setMatrixAt(i, dummy.matrix);
        });
        berries.instanceMatrix.needsUpdate = true;
        grassData.forEach((gd, i) => {
          dummy.position.set(gd.x, -0.6, gd.z);
          dummy.rotation.set(Math.sin(time * 1.5 + gd.ph + gd.x) * 0.25, gd.ph, 0);
          dummy.scale.setScalar(gd.s);
          dummy.updateMatrix();
          grass.setMatrixAt(i, dummy.matrix);
        });
        grass.instanceMatrix.needsUpdate = true;
        treeG.rotation.z = Math.sin(time * 0.7) * 0.012;
        rays.children.forEach((ray) => (((ray as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.08 + 0.06 * Math.sin(time * 0.6 + ray.userData.ph)));
        for (let i = 0; i < 160; i++) {
          const rr = rng(9000 + i);
          pollen[i * 3] = (rr() - 0.5) * 6 + Math.sin(time * 0.3 + i) * 0.4;
          pollen[i * 3 + 1] = ((rr() * 4 + time * 0.1 * (0.5 + rr())) % 4) - 0.4;
          pollen[i * 3 + 2] = (rr() - 0.5) * 4 + Math.cos(time * 0.4 + i) * 0.4;
        }
        pollenGeo.attributes.position.needsUpdate = true;
        pile.scale.y = 0.35 * (1 + 0.1 * kick(seg(p, 0.6, 0.9)));
      },
    };
  },
};

/* ======================================== MOTH & EGGS =========================================== */
const moth: StageDef = {
  id: 'moth',
  short: 'Moth',
  kicker: 'Where it all begins',
  title: 'The Silk Moth and Her Eggs',
  caption: 'The adult moth does not eat and cannot fly. She mates, lays a few hundred eggs, and dies within days. Each egg holds the next silkworm.',
  facts: ['A female lays about 300–500 eggs', 'Each egg is about 1 mm across', 'Eggs turn from yellow to slate grey as the embryo grows'],
  scale: '≈ 4 cm wingspan',
  duration: 12,
  palette: pal({ sky: ['#0c0b0a', '#24201c', '#050404'], halo: '#c8b896', accent: '#fff0c8', key: ['#fff8ea', 2.2], rim: ['#c8d8ff', 2.2], bloom: 0.5 }),
  shot: { target: [-0.2, 0.3, 0], targetEnd: [0.9, 0, 0.3], dist: [7.2, 4.8], yaw: [30, -35], pitch: [22, 34], fov: [32, 30], roll: [-4, 2] },
  build({ m }) {
    const root = new THREE.Group();
    const fur = canvasTexture(256, 256, (g) => {
      g.fillStyle = '#f2eee4';
      g.fillRect(0, 0, 256, 256);
      const r = rng(6);
      for (let i = 0; i < 2600; i++) {
        g.strokeStyle = `rgba(${200 + r() * 55},${195 + r() * 55},${180 + r() * 60},${0.3 + r() * 0.4})`;
        g.lineWidth = 0.8;
        const x = r() * 256;
        const y = r() * 256;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + (r() - 0.5) * 4, y + 4 + r() * 6);
        g.stroke();
      }
    });
    const mothG = new THREE.Group();
    // body: thorax and banded abdomen
    const bodyMat = m.silk('#ffffff', { map: fur, roughness: 0.9, sheen: 1, sheenRoughness: 0.8 });
    const abdomen = new THREE.Mesh(new THREE.LatheGeometry(Array.from({ length: 30 }, (_, i) => {
      const t = i / 29;
      return new THREE.Vector2(Math.max(0.002, Math.sin(Math.pow(t, 0.7) * Math.PI) * 0.17 * (1 - 0.06 * Math.pow(Math.abs(Math.sin(t * Math.PI * 7)), 6))), -0.55 + t * 0.6);
    }), 32), bodyMat);
    abdomen.rotation.x = Math.PI / 2;
    abdomen.position.z = -0.12;
    const thorax = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 16), bodyMat);
    thorax.scale.set(1, 0.95, 1.2);
    thorax.position.z = 0.12;
    const headM = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 14), bodyMat);
    headM.position.z = 0.33;
    const eyeMat = m.std('#1a1a1c', { roughness: 0.1, clearcoat: 1 });
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 10), eyeMat);
      eye.position.set(s * 0.07, 0.01, 0.38);
      mothG.add(eye);
    }
    mothG.add(abdomen, thorax, headM);
    // feathery (bipectinate) antennae
    const antMat = m.std('#6a5a48', { roughness: 0.6 });
    const barbGeo = new THREE.CylinderGeometry(0.004, 0.002, 0.09, 4);
    barbGeo.translate(0, 0.045, 0);
    for (const s of [-1, 1]) {
      const pts = [V(s * 0.04, 0.06, 0.4), V(s * 0.12, 0.18, 0.5), V(s * 0.22, 0.26, 0.52), V(s * 0.3, 0.3, 0.48)];
      const curve = new THREE.CatmullRomCurve3(pts);
      mothG.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.008, 5), antMat));
      const B = 40;
      const barbs = new THREE.InstancedMesh(barbGeo, antMat, B);
      const dd = new THREE.Object3D();
      for (let i = 0; i < B; i++) {
        const t = 0.1 + ((i >> 1) / (B / 2)) * 0.88;
        dd.position.copy(curve.getPointAt(t));
        dd.rotation.set(i % 2 ? 0.9 : -0.9, 0, s * 0.5 - 0.3);
        dd.scale.setScalar(1 - t * 0.5);
        dd.updateMatrix();
        barbs.setMatrixAt(i, dd.matrix);
      }
      mothG.add(barbs);
    }
    // wings: creamy with faint brown lines, forewing hooked at the tip
    const wingTex = canvasTexture(256, 256, (g) => {
      g.fillStyle = '#f1ebdd';
      g.fillRect(0, 0, 256, 256);
      g.strokeStyle = 'rgba(140,115,85,0.45)';
      g.lineWidth = 3;
      for (const y of [90, 160]) {
        g.beginPath();
        g.moveTo(0, y);
        g.bezierCurveTo(80, y - 20, 170, y + 25, 256, y - 10);
        g.stroke();
      }
      g.strokeStyle = 'rgba(160,140,110,0.25)';
      g.lineWidth = 1.2;
      for (let i = 0; i < 9; i++) {
        g.beginPath();
        g.moveTo(0, 128);
        g.lineTo(256, i * 32);
        g.stroke();
      }
    });
    const wingMat = m.silk('#efe4cc', { map: wingTex, roughness: 0.85, sheen: 0.4, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.7, side: THREE.DoubleSide });
    const fore = new THREE.Shape();
    fore.moveTo(0, 0);
    fore.bezierCurveTo(0.3, 0.12, 0.75, 0.2, 0.95, 0.12);
    fore.bezierCurveTo(1.02, 0.05, 0.9, -0.05, 0.86, -0.1);
    fore.bezierCurveTo(0.7, -0.35, 0.35, -0.42, 0, -0.18);
    const hind = new THREE.Shape();
    hind.moveTo(0, 0);
    hind.bezierCurveTo(0.35, 0.02, 0.62, -0.1, 0.62, -0.3);
    hind.bezierCurveTo(0.55, -0.52, 0.25, -0.55, 0, -0.25);
    const wingGeo = (sh: THREE.Shape) => {
      const g = new THREE.ShapeGeometry(sh, 24);
      g.computeBoundingBox();
      const bb = g.boundingBox!;
      const uv = g.attributes.uv as THREE.BufferAttribute;
      const pa = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (pa.getX(i) - bb.min.x) / (bb.max.x - bb.min.x), (pa.getY(i) - bb.min.y) / (bb.max.y - bb.min.y));
      // gentle camber
      for (let i = 0; i < pa.count; i++) pa.setZ(i, 0.06 * Math.sin(pa.getX(i) * 2.5) * (1 + pa.getY(i)));
      g.computeVertexNormals();
      return g;
    };
    const fGeo = wingGeo(fore);
    const hGeo = wingGeo(hind);
    const wings: THREE.Group[] = [];
    for (const s of [-1, 1]) {
      const hinge = new THREE.Group();
      const fw = new THREE.Mesh(fGeo, wingMat);
      fw.rotation.x = -Math.PI / 2;
      fw.rotation.z = s > 0 ? 0 : Math.PI;
      fw.scale.y = s > 0 ? 1 : -1;
      fw.position.z = 0.06;
      const hw = new THREE.Mesh(hGeo, wingMat);
      hw.rotation.x = -Math.PI / 2;
      hw.rotation.z = s > 0 ? 0 : Math.PI;
      hw.scale.y = s > 0 ? 1 : -1;
      hw.position.set(0, -0.01, -0.08);
      hinge.add(fw, hw);
      hinge.position.set(s * 0.1, 0.06, 0.1);
      hinge.scale.setScalar(1.35);
      hinge.userData.side = s;
      wings.push(hinge);
      mothG.add(hinge);
    }
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
      const leg = new THREE.Mesh(tube([V(s * 0.08, -0.08, 0.15 - k * 0.1), V(s * 0.22, -0.12, 0.2 - k * 0.13), V(s * 0.3, -0.3, 0.22 - k * 0.16)], 0.012, 10, 5), antMat);
      mothG.add(leg);
    }
    mothG.position.set(-1.1, 0.3, -0.5);
    mothG.rotation.y = 0.7;
    mothG.scale.setScalar(1.15);
    root.add(mothG);
    // the egg card: eggs laid in a loose, flat cluster
    const card = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.04, 2.6), m.std('#9c8b6c', { roughness: 0.95 }));
    card.position.y = -0.02;
    root.add(card);
    const EGGS = 420;
    const eggGeo = new THREE.SphereGeometry(0.05, 14, 10);
    eggGeo.scale(1, 0.55, 0.82);
    const eggs = new THREE.InstancedMesh(eggGeo, m.std('#ffffff', { roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.2 }), EGGS);
    root.add(eggs);
    const er = rng(55);
    const eggData = Array.from({ length: EGGS }, (_, i) => {
      // a spiral, like the order she lays them in
      const a = i * 0.32;
      const rad = 0.08 * Math.sqrt(i) + er() * 0.03;
      return { x: 0.9 + Math.cos(a) * rad, z: 0.25 + Math.sin(a) * rad * 0.8, ry: er() * Math.PI, order: i / EGGS, tint: er() };
    });
    const yellow = new THREE.Color('#f4d65a');
    const grey = new THREE.Color('#5d6470');
    const ec = new THREE.Color();
    // one egg, enlarged and cut open, with the embryo curled inside
    const big = new THREE.Group();
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.5, 40, 24, 0, Math.PI * 1.5), m.glass('#f8f0d0', { opacity: 0.42, roughness: 0.15, iridescence: 0.4 }));
    shell.scale.set(1, 0.6, 0.85);
    big.add(shell);
    const embryo = buildWorm(m, { rings: 70 });
    embryo.group.scale.setScalar(0.28);
    big.add(embryo.group);
    const yolk = glowDisc('#ffd060', 0.5, 0.35, true);
    yolk.rotation.x = 0;
    big.add(yolk);
    big.position.set(1.9, 0.5, -0.8);
    root.add(big);
    const dummy = new THREE.Object3D();
    const pool = glowDisc('#fff0c8', 2.4, 0.22, true);
    pool.position.y = 0.01;
    root.add(pool);
    return {
      root,
      update(p, time) {
        // she fans her wings but cannot take off
        const flutter = Math.sin(time * 18) * 0.5 + 0.5;
        const burst = smooth(seg(Math.sin(time * 0.9), 0.2, 0.6));
        wings.forEach((w) => (w.rotation.z = w.userData.side * (-0.08 + 0.45 * flutter * burst)));
        mothG.position.y = 0.3 + 0.03 * flutter * burst;
        const lay = smoother(seg(p, 0.05, 0.7));
        const age = smooth(seg(p, 0.5, 0.95));
        eggData.forEach((e, i) => {
          const s = elasticOut(clamp((lay - e.order) * 6));
          dummy.position.set(e.x, 0.03, e.z);
          dummy.rotation.set(0, e.ry, 0);
          dummy.scale.setScalar(Math.max(0.0001, s));
          dummy.updateMatrix();
          eggs.setMatrixAt(i, dummy.matrix);
          // older eggs darken first, as a soft wave through the clutch
          const k = clamp(age * 1.6 - e.order * 0.6 + (e.tint - 0.5) * 0.1);
          eggs.setColorAt(i, ec.copy(yellow).lerp(grey, k));
        });
        eggs.instanceMatrix.needsUpdate = true;
        if (eggs.instanceColor) eggs.instanceColor.needsUpdate = true;
        const reveal = elasticOut(seg(p, 0.55, 0.85));
        big.scale.setScalar(Math.max(0.0001, reveal * 0.8));
        big.rotation.y = time * 0.3;
        embryo.pose((t) => {
          const a = lerp(-0.5, 4.6, t);
          return V(Math.cos(a) * 1.0, Math.sin(t * Math.PI * 2 + time) * 0.08, Math.sin(a) * 0.9);
        });
      },
    };
  },
};

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export const PLANT_STAGES: StageDef[] = [cells, tree, moth];
