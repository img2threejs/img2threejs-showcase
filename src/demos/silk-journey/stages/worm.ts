import * as THREE from 'three';
import {
  canvasTexture, cupLeaf, glowDisc, kick, leafShape, lerp, rng, seg, smooth, smoother, tube, V,
} from '../kit';
import type { MaterialKit } from '../kit';
import type { StageDef } from '../types';
import { figure8 } from './cocoon';
import { pal } from './textile';

/* ------------------------------------------ worm kit -------------------------------------------- */

const SEGMENTS = 13; // 3 thoracic + 10 abdominal

let skinTex: THREE.CanvasTexture | null = null;
/** Pale larval skin with the Bombyx markings: eye-spots, crescents and star spots. u runs tail → head. */
function skinTexture() {
  if (!skinTex) {
    skinTex = canvasTexture(1024, 256, (g) => {
      g.fillStyle = '#e6e1d3';
      g.fillRect(0, 0, 1024, 256);
      const r = rng(3);
      for (let k = 0; k < 2600; k++) {
        g.fillStyle = `rgba(110,105,95,${0.04 + r() * 0.08})`;
        g.fillRect(r() * 1024, r() * 256, 1 + r() * 2, 1 + r() * 2);
      }
      const segU = (j: number) => 1024 * (1 - (j - 0.5) / SEGMENTS) * 0.94; // j = 1 at the head end
      // segment lines
      for (let j = 0; j <= SEGMENTS; j++) {
        const u = 1024 * (1 - j / SEGMENTS) * 0.94;
        g.fillStyle = 'rgba(120,110,95,0.35)';
        g.fillRect(u - 2, 0, 4, 256);
      }
      const mark = (u: number, w: number, h: number, col: string, crescent: boolean) => {
        for (const v of [40, 216]) {
          g.fillStyle = col;
          g.beginPath();
          g.ellipse(u, v, w, h, 0, 0, Math.PI * 2);
          g.fill();
          if (crescent) {
            g.fillStyle = '#e6e1d3';
            g.beginPath();
            g.ellipse(u + w * 0.45, v, w * 0.8, h * 0.8, 0, 0, Math.PI * 2);
            g.fill();
          }
        }
      };
      mark(segU(2), 22, 30, '#4a4038', true); // eye-spots on the 2nd thoracic segment
      mark(segU(5), 16, 26, '#7a5e48', true); // crescents on A2
      mark(segU(8), 9, 12, '#7a5e48', false); // star spots on A5
      // dorsal line
      g.fillStyle = 'rgba(120,110,95,0.25)';
      g.fillRect(0, 0, 1024, 6);
      g.fillRect(0, 250, 1024, 6);
    });
    skinTex.wrapS = THREE.RepeatWrapping;
  }
  return skinTex;
}

export interface Worm {
  group: THREE.Group;
  /** Body material, for x-ray fades. */
  skin: THREE.MeshPhysicalMaterial;
  /** Reposes the worm along a spine defined in local space, t = 0 tail … 1 head. */
  pose(spine: (t: number) => THREE.Vector3): void;
  frame(t: number): { pos: THREE.Vector3; tan: THREE.Vector3; up: THREE.Vector3; side: THREE.Vector3 };
  radius(t: number): number;
  head: THREE.Group;
  legs: THREE.Mesh[];
}

/** A Bombyx caterpillar, about 2 units long, built on a bendable spine. */
export function buildWorm(m: MaterialKit, opts: { rings?: number } = {}): Worm {
  const RINGS = opts.rings ?? 140;
  const RAD = 28;
  const group = new THREE.Group();
  const radius = (t: number) => {
    let r = 0.16;
    r *= smooth(Math.min(1, t / 0.1)) * 0.55 + 0.45;
    r *= 1 - 0.45 * smooth(Math.max(0, (t - 0.9) / 0.1));
    r *= 1 + 0.12 * Math.exp(-Math.pow((t - 0.82) / 0.05, 2)); // swollen thorax with the eye-spots
    const s = (1 - t) / 0.94;
    r *= 1 - 0.09 * Math.pow(Math.abs(Math.cos(s * SEGMENTS * Math.PI)), 14);
    return r;
  };
  const N = (RINGS + 1) * (RAD + 1);
  const pos = new Float32Array(N * 3);
  const uv = new Float32Array(N * 2);
  const idx: number[] = [];
  for (let i = 0; i <= RINGS; i++) {
    for (let j = 0; j <= RAD; j++) {
      const k = i * (RAD + 1) + j;
      uv[k * 2] = i / RINGS;
      uv[k * 2 + 1] = j / RAD;
      if (i < RINGS && j < RAD) {
        const a = k;
        const b = k + RAD + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const skin = m.std('#ffffff', { map: skinTexture(), roughness: 0.48, clearcoat: 0.35, clearcoatRoughness: 0.4, sheen: 0.5, sheenColor: new THREE.Color('#ffffff'), side: THREE.DoubleSide });
  const body = new THREE.Mesh(geo, skin);
  group.add(body);
  // head capsule with mandibles
  const head = new THREE.Group();
  const capsule = new THREE.Mesh(new THREE.SphereGeometry(0.085, 24, 16), m.std('#8c8170', { roughness: 0.25, clearcoat: 1 }));
  capsule.scale.set(1, 0.95, 1.1);
  head.add(capsule);
  for (const s of [-1, 1]) {
    const mand = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.05, 8), m.std('#3a2a1c', { roughness: 0.3 }));
    mand.position.set(0.07, -0.035, s * 0.025);
    mand.rotation.z = -Math.PI / 2;
    head.add(mand);
    const ocelli = new THREE.Mesh(new THREE.SphereGeometry(0.01, 8, 6), m.std('#111', { roughness: 0.1, clearcoat: 1 }));
    ocelli.position.set(0.04, 0.02, s * 0.07);
    head.add(ocelli);
  }
  group.add(head);
  // legs: 3 pairs of jointed true legs, then prolegs on A3–A6 and the anal claspers on A10
  const legMat = m.std('#6c5f50', { roughness: 0.4 });
  const proMat = m.std('#d8d0be', { roughness: 0.55 });
  const legs: THREE.Mesh[] = [];
  const legT: { t: number; side: number; pro: boolean }[] = [];
  const segT = (j: number) => 1 - ((j - 0.5) / SEGMENTS) * 0.94;
  for (const j of [1, 2, 3]) for (const s of [-1, 1]) legT.push({ t: segT(j), side: s, pro: false });
  for (const j of [6, 7, 8, 9, 13]) for (const s of [-1, 1]) legT.push({ t: segT(j), side: s, pro: true });
  const trueLeg = new THREE.ConeGeometry(0.022, 0.09, 8);
  trueLeg.translate(0, -0.045, 0);
  const proLeg = new THREE.CylinderGeometry(0.035, 0.045, 0.07, 12);
  proLeg.translate(0, -0.035, 0);
  for (const l of legT) {
    const mesh = new THREE.Mesh(l.pro ? proLeg : trueLeg, l.pro ? proMat : legMat);
    legs.push(mesh);
    group.add(mesh);
  }
  // caudal horn on A8
  const hornGeo = new THREE.ConeGeometry(0.025, 0.14, 10);
  hornGeo.translate(0, 0.07, 0);
  const horn = new THREE.Mesh(hornGeo, m.std('#a08a6a', { roughness: 0.4 }));
  group.add(horn);
  const tmpA = V();
  const tmpB = V();
  const WORLD_UP = V(0, 1, 0);
  let spineFn: (t: number) => THREE.Vector3 = (t) => V(lerp(-1, 1, t), 0, 0);
  const frame = (t: number) => {
    const p0 = spineFn(Math.max(0, t - 0.004));
    const p1 = spineFn(Math.min(1, t + 0.004));
    const tan = tmpA.subVectors(p1, p0).normalize().clone();
    const side = tmpB.crossVectors(tan, WORLD_UP).normalize().clone();
    if (side.lengthSq() < 1e-6) side.set(0, 0, 1);
    const up = V().crossVectors(side, tan).normalize();
    return { pos: spineFn(t), tan, up, side };
  };
  const q = new THREE.Quaternion();
  const mtx = new THREE.Matrix4();
  const pose = (spine: (t: number) => THREE.Vector3) => {
    spineFn = spine;
    for (let i = 0; i <= RINGS; i++) {
      const t = i / RINGS;
      const f = frame(t);
      const r = radius(t);
      for (let j = 0; j <= RAD; j++) {
        const a = (j / RAD) * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const flat = c < 0 ? 0.84 : 1; // flatter belly
        const k = (i * (RAD + 1) + j) * 3;
        pos[k] = f.pos.x + (f.up.x * c * flat + f.side.x * s) * r;
        pos[k + 1] = f.pos.y + (f.up.y * c * flat + f.side.y * s) * r;
        pos[k + 2] = f.pos.z + (f.up.z * c * flat + f.side.z * s) * r;
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const hf = frame(1);
    head.position.copy(hf.pos).addScaledVector(hf.tan, 0.03);
    mtx.makeBasis(hf.tan, hf.up, hf.side);
    head.quaternion.setFromRotationMatrix(mtx);
    legT.forEach((l, i) => {
      const f = frame(l.t);
      const r = radius(l.t);
      const mesh = legs[i];
      mesh.position.copy(f.pos).addScaledVector(f.up, -r * 0.62).addScaledVector(f.side, l.side * r * 0.55);
      mtx.makeBasis(f.tan, f.up, f.side);
      q.setFromRotationMatrix(mtx);
      mesh.quaternion.copy(q);
      mesh.rotateX(l.side * 0.35);
      if (!l.pro) mesh.rotateZ(-0.4);
    });
    const hf8 = frame(segT(11));
    horn.position.copy(hf8.pos).addScaledVector(hf8.up, radius(segT(11)) * 0.9);
    mtx.makeBasis(hf8.tan, hf8.up, hf8.side);
    horn.quaternion.setFromRotationMatrix(mtx);
    horn.rotateZ(0.6);
  };
  pose(spineFn);
  return { group, skin, pose, frame, radius, head, legs };
}

/** Silk glands, gut and dorsal vessel inside a worm, rebuilt along its current spine. */
function buildInnards(m: MaterialKit, worm: Worm) {
  const g = new THREE.Group();
  const glandMat = m.glow('#ffcf6a', 2.2, { roughness: 0.4, transparent: true, opacity: 0.95 });
  const gutMat = m.glow('#5fbf5a', 0.9, { roughness: 0.5, transparent: true, opacity: 0.7 });
  const vesselMat = m.glow('#ff4a5a', 2, { roughness: 0.4 });
  const meshes = {
    glandL: new THREE.Mesh(new THREE.BufferGeometry(), glandMat),
    glandR: new THREE.Mesh(new THREE.BufferGeometry(), glandMat),
    gut: new THREE.Mesh(new THREE.BufferGeometry(), gutMat),
    vessel: new THREE.Mesh(new THREE.BufferGeometry(), vesselMat),
  };
  Object.values(meshes).forEach((x) => g.add(x));
  const at = (t: number, up: number, side: number) => {
    const f = worm.frame(t);
    const r = worm.radius(t);
    return f.pos.clone().addScaledVector(f.up, up * r).addScaledVector(f.side, side * r);
  };
  const rebuild = (time: number) => {
    for (const s of [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      // anterior duct from the spinneret, the thick S-shaped middle gland, then the coiled posterior gland
      pts.push(at(0.99, -0.3, 0));
      pts.push(at(0.9, -0.35, s * 0.2));
      for (let i = 0; i <= 10; i++) {
        const t = 0.82 - i * 0.03;
        pts.push(at(t, -0.1 + 0.25 * Math.sin(i * 1.3), s * (0.45 + 0.15 * Math.cos(i * 1.3))));
      }
      for (let i = 0; i <= 26; i++) {
        const t = 0.5 - i * 0.015;
        const a = i * 1.1 + time * 0.3 * s;
        pts.push(at(t, 0.1 + 0.25 * Math.sin(a), s * (0.4 + 0.2 * Math.cos(a))));
      }
      const mesh = s < 0 ? meshes.glandL : meshes.glandR;
      mesh.geometry.dispose();
      mesh.geometry = tube(pts, 0.024, 200, 8);
    }
    const gut: THREE.Vector3[] = [];
    for (let i = 0; i <= 16; i++) gut.push(at(0.96 - i * 0.058, 0.05, 0));
    meshes.gut.geometry.dispose();
    meshes.gut.geometry = tube(gut, 0.06, 80, 10);
    const vessel: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) vessel.push(at(0.9 - i * 0.07, 0.72, 0));
    meshes.vessel.geometry.dispose();
    meshes.vessel.geometry = tube(vessel, 0.01, 60, 5);
  };
  return { group: g, rebuild, glandMat, gutMat };
}

/* ========================================== SPINNING ============================================ */
const spinning: StageDef = {
  id: 'spinning',
  short: 'Spin',
  kicker: 'Spinning the cocoon',
  title: 'Liquid Silk, Drawn Solid',
  caption: 'The full-grown caterpillar sways its head in figures of eight. Liquid silk from two glands is pulled through one spinneret and hardens as it is drawn out.',
  facts: ['Spinning takes about 2–3 days', 'Sericin is added in the middle part of each gland', 'Silk sets by stretching, not by drying'],
  scale: '≈ 3 cm caterpillar',
  duration: 11,
  palette: pal({ sky: ['#0a0907', '#1d1a12', '#040302'], halo: '#8a7a3a', accent: '#ffd88a', key: ['#fff4de', 2.8], rim: ['#ffd18a', 2.6], bloom: 0.5 }),
  shot: { target: [0, 0.1, 0], targetEnd: [0.05, 0.15, 0], dist: [5.6, 4.4], yaw: [-110, -40], pitch: [10, 16], fov: [32, 30], roll: [5, -3] },
  build({ m }) {
    const root = new THREE.Group();
    const worm = buildWorm(m);
    worm.skin.transparent = true;
    worm.skin.depthWrite = true;
    worm.skin.userData.ownOpacity = true;
    const holder = new THREE.Group();
    holder.add(worm.group);
    holder.scale.setScalar(1.15);
    root.add(holder);
    const inn = buildInnards(m, worm);
    holder.add(inn.group);
    // the cocoon wall: many figure-8 loops, revealed in the order they were spun
    const r = rng(21);
    const strokes: THREE.Vector3[] = [];
    for (let i = 0; i < 70; i++) {
      const loop = figure8(V(0, 0.05, 0), 1.0, 1.45, 1.0, r() * Math.PI * 2, (r() - 0.5) * 1.2, 22);
      strokes.push(...loop.slice(0, 22));
    }
    const wallGeo = tube(strokes, 0.0035, strokes.length * 3, 3);
    const wallMat = m.glow('#fff3d4', 0.16, { roughness: 0.5 });
    const wall = new THREE.Mesh(wallGeo, wallMat);
    const total = wallGeo.index!.count;
    const wallCurve = new THREE.CatmullRomCurve3(strokes, false, 'centripetal');
    holder.add(wall);
    const thread = new THREE.Mesh(new THREE.BufferGeometry(), m.glow('#fff8e6', 2.2));
    holder.add(thread);
    const spark = glowDisc('#fff2c0', 0.12, 0.9, true);
    spark.rotation.x = 0;
    holder.add(spark);
    const pool = glowDisc('#ffd88a', 2, 0.2, true);
    pool.position.y = -1.6;
    root.add(pool);
    const tip = V();
    return {
      root,
      update(p, time) {
        const sway = time * 3.2;
        const hx = Math.sin(sway) * 0.28;
        const hy = Math.sin(sway * 2) * 0.12;
        // folded U posture: tail curled under, front raised to reach the wall
        worm.pose((t) => {
          const a = lerp(-2.3, 0.55, t);
          const lift = smooth(Math.max(0, (t - 0.6) / 0.4));
          return V(Math.cos(a) * 0.55 + lift * 0.1, Math.sin(a) * 0.75 + lift * (0.35 + hy), lift * hx);
        });
        inn.rebuild(time);
        const xray = smooth(seg(p, 0.15, 0.4));
        worm.skin.opacity = 1 - 0.62 * xray;
        inn.group.visible = xray > 0.02;
        inn.glandMat.opacity = xray;
        inn.gutMat.opacity = xray * 0.6;
        const grow = 0.08 + 0.92 * smoother(seg(p, 0, 1));
        const count = Math.floor((total * grow) / 3) * 3;
        wall.geometry.setDrawRange(0, count);
        const end = wallCurve.getPoint(grow);
        const hf = worm.frame(1);
        tip.copy(hf.pos).addScaledVector(hf.tan, 0.1);
        const mid = V().lerpVectors(tip, end, 0.5).addScaledVector(hf.up, -0.04);
        thread.geometry.dispose();
        thread.geometry = tube([tip.clone(), mid, end], 0.006, 16, 4);
        spark.position.copy(end);
        spark.lookAt(spark.position.clone().multiplyScalar(2));
        spark.scale.setScalar(0.8 + 0.4 * Math.sin(time * 20));
        holder.rotation.y = Math.sin(time * 0.2) * 0.2;
      },
    };
  },
};

/* ========================================== ANATOMY ============================================= */
const anatomy: StageDef = {
  id: 'anatomy',
  short: 'Worm',
  kicker: 'The silkworm',
  title: 'Bombyx mori, Fifth Instar',
  caption: 'A head and thirteen body segments. Inside, two silk glands fill much of the body, waiting for the day it starts to spin.',
  facts: ['3 pairs of true legs, 5 pairs of prolegs', 'Moults four times over about 4 weeks', 'Weight grows roughly 10,000-fold'],
  scale: '≈ 7 cm caterpillar',
  duration: 11,
  palette: pal({ sky: ['#070a0c', '#121c20', '#030405'], halo: '#3a7a6a', accent: '#ffcf6a', key: ['#f4fbff', 2.8], rim: ['#7affd8', 2.6], bloom: 0.7 }),
  shot: { target: [0, 0.05, 0], targetEnd: [0.4, 0.05, 0], dist: [5.8, 4.4], yaw: [-20, 45], pitch: [18, 8], fov: [30, 32], roll: [-3, 3] },
  build({ m }) {
    const root = new THREE.Group();
    const worm = buildWorm(m, { rings: 180 });
    worm.skin.transparent = true;
    worm.skin.userData.ownOpacity = true;
    const holder = new THREE.Group();
    holder.add(worm.group);
    holder.scale.setScalar(1.7);
    root.add(holder);
    const inn = buildInnards(m, worm);
    holder.add(inn.group);
    // a scanning ring that sweeps the body and switches on the x-ray
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.006, 8, 96), m.glow('#7affd8', 3));
    holder.add(ring);
    const leaf = new THREE.Mesh(cupLeaf(new THREE.ShapeGeometry(leafShape(2.2), 24), 0.05, 0.08), m.std('#2f6a2a', { roughness: 0.55, side: THREE.DoubleSide }));
    leaf.rotation.x = -Math.PI / 2;
    leaf.rotation.z = -Math.PI / 2;
    leaf.position.y = -0.42;
    root.add(leaf);
    return {
      root,
      update(p, time) {
        // a peristaltic wave rolls forward from the tail, like a real crawl
        worm.pose((t) => {
          const wave = Math.pow(Math.max(0, Math.sin(t * 9 - time * 3.2)), 3) * 0.06;
          return V(lerp(-1.05, 1.05, t) + Math.sin(t * 9 - time * 3.2) * 0.012, wave + 0.02 * Math.sin(t * 3 + time), Math.sin(t * 2.4 + time * 0.6) * 0.06);
        });
        worm.head.rotateY(Math.sin(time * 1.6) * 0.25);
        const scan = smoother(seg(p, 0.2, 0.55));
        const f = worm.frame(scan);
        ring.position.copy(f.pos);
        ring.lookAt(f.pos.clone().add(f.tan));
        ring.visible = scan > 0.01 && scan < 0.99;
        ring.scale.setScalar(1 + 0.3 * Math.sin(time * 6));
        inn.rebuild(time);
        const xray = smooth(seg(p, 0.25, 0.55));
        worm.skin.opacity = 1 - 0.68 * xray;
        inn.group.visible = xray > 0.02;
        inn.glandMat.opacity = xray;
        inn.gutMat.opacity = xray * 0.7;
        // legs flex with a springy pop as the scan passes them
        worm.legs.forEach((l, i) => {
          const s = 1 + 0.5 * kick(seg(p, 0.3 + i * 0.012, 0.55 + i * 0.012));
          l.scale.setScalar(s);
        });
      },
    };
  },
};

/* ========================================== FEEDING ============================================= */
const feeding: StageDef = {
  id: 'feeding',
  short: 'Feed',
  kicker: 'Feeding',
  title: 'Leaf Into Silk',
  caption: 'Silkworms eat only mulberry leaves, almost without pause. The leaf protein they digest is rebuilt in their glands as fibroin.',
  facts: ['Feeding lasts about 25–30 days', 'Most of the food is eaten in the final instar', 'Hungry worms can strip a leaf in hours'],
  scale: '≈ 15 cm leaf',
  duration: 10,
  palette: pal({ sky: ['#070b06', '#132112', '#030502'], halo: '#4a8a3a', accent: '#b8f07a', key: ['#f7ffe8', 2.8], rim: ['#c8ff9a', 2.4], bloom: 0.55 }),
  shot: { target: [0, 0, 0], targetEnd: [0.1, 0, 0.1], dist: [5.4, 4.3], yaw: [30, -20], pitch: [42, 30], fov: [32, 30] },
  build({ m }) {
    const root = new THREE.Group();
    const SIZE = 1.9;
    const geo = cupLeaf(new THREE.ShapeGeometry(leafShape(SIZE), 48), 0.06, 0.1);
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const posA = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (posA.getX(i) - bb.min.x) / (bb.max.x - bb.min.x), (posA.getY(i) - bb.min.y) / (bb.max.y - bb.min.y));
    }
    const leafTex = canvasTexture(512, 512, (g) => {
      const grd = g.createLinearGradient(0, 0, 512, 512);
      grd.addColorStop(0, '#3f8a33');
      grd.addColorStop(1, '#2a6a24');
      g.fillStyle = grd;
      g.fillRect(0, 0, 512, 512);
      g.strokeStyle = 'rgba(200,240,150,0.55)';
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(256, 512);
      g.lineTo(256, 20);
      g.stroke();
      g.lineWidth = 2.5;
      for (let i = 0; i < 7; i++) {
        const y = 440 - i * 58;
        for (const s of [-1, 1]) {
          g.beginPath();
          g.moveTo(256, y);
          g.quadraticCurveTo(256 + s * 90, y - 30, 256 + s * (200 - i * 18), y - 90);
          g.stroke();
        }
      }
    });
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    const alpha = new THREE.CanvasTexture(canvas);
    const leafMat = m.std('#ffffff', { map: leafTex, alphaMap: alpha, alphaTest: 0.5, roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.3, side: THREE.DoubleSide });
    const leaf = new THREE.Mesh(geo, leafMat);
    leaf.rotation.x = -Math.PI / 2;
    root.add(leaf);
    const stalk = new THREE.Mesh(tube([V(0, -0.02, SIZE * 0.6), V(0.05, -0.05, SIZE * 0.85), V(0.15, -0.12, SIZE * 1.1)], 0.03, 20, 8), m.std('#5a7a2a'));
    root.add(stalk);
    // three worms chewing in from the leaf's edge, each with its own bite
    const outline = leafShape(SIZE).getPoints(200).map((q) => new THREE.Vector2((q.x - bb.min.x) / (bb.max.x - bb.min.x), (q.y - bb.min.y) / (bb.max.y - bb.min.y)));
    const centre = new THREE.Vector2(0.5, 0.55);
    const bites = [Math.PI * 0.95, 0.15, -Math.PI * 0.62].map((ang) => {
      let best = outline[0];
      let bd = 1e9;
      for (const q of outline) {
        const a = Math.atan2(q.y - centre.y, q.x - centre.x);
        const d = Math.abs(Math.atan2(Math.sin(a - ang), Math.cos(a - ang)));
        if (d < bd) {
          bd = d;
          best = q;
        }
      }
      const inward = centre.clone().sub(best).normalize();
      return { edge: best.clone(), inward };
    });
    const worms = bites.map(() => {
      const w = buildWorm(m, { rings: 90 });
      w.group.scale.setScalar(0.5);
      root.add(w.group);
      return w;
    });
    const uvToWorld = (u: number, v: number) => V(bb.min.x + u * (bb.max.x - bb.min.x), 0.06, -(bb.min.y + v * (bb.max.y - bb.min.y)));
    const frass = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.02, 0), m.std('#2e3a1e', { roughness: 0.9 }), 40);
    root.add(frass);
    const dummy = new THREE.Object3D();
    let lastKey = -1;
    const biteCentre = (i: number, eat: number) => {
      const b = bites[i];
      return b.edge.clone().addScaledVector(b.inward, eat * (0.16 + i * 0.03));
    };
    return {
      root,
      update(p, time) {
        const eat = smoother(seg(p, 0.05, 0.95));
        const key = Math.round(eat * 400);
        if (key !== lastKey) {
          lastKey = key;
          ctx.globalCompositeOperation = 'source-over';
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, 256, 256);
          ctx.globalCompositeOperation = 'destination-out';
          ctx.fillStyle = '#000';
          bites.forEach((b, i) => {
            // a scalloped bite that grows inward from the edge
            const c = biteCentre(i, eat);
            const perp = new THREE.Vector2(-b.inward.y, b.inward.x);
            for (let k = 0; k < 9; k++) {
              const t = k / 8 - 0.5;
              const rad = (0.035 + 0.05 * eat) * (1 - Math.abs(t) * 0.9);
              const along = t * (0.06 + 0.22 * eat);
              const x = c.x + perp.x * along - b.inward.x * Math.abs(t) * 0.08;
              const y = c.y + perp.y * along - b.inward.y * Math.abs(t) * 0.08;
              ctx.beginPath();
              ctx.arc(x * 256, (1 - y) * 256, rad * 256, 0, Math.PI * 2);
              ctx.fill();
            }
            // and the channel back to the edge
            ctx.beginPath();
            ctx.lineWidth = (0.05 + 0.2 * eat) * 256;
            ctx.strokeStyle = '#000';
            ctx.moveTo(b.edge.x * 256 - b.inward.x * 20, (1 - b.edge.y) * 256 + b.inward.y * 20);
            ctx.lineTo(c.x * 256, (1 - c.y) * 256);
            ctx.stroke();
          });
          alpha.needsUpdate = true;
        }
        worms.forEach((w, i) => {
          const b = bites[i];
          const c = biteCentre(i, eat);
          const mouth = uvToWorld(c.x, c.y);
          const dir = V(b.inward.x, 0, -b.inward.y).normalize(); // body lies outward of the mouth
          const side = V(-dir.z, 0, dir.x);
          const chew = Math.sin(time * 9 + i * 2);
          const reach = 0.07 + 0.03 * chew;
          w.pose((t) => {
            const back = (1 - t) * 1.0;
            const lift = Math.pow(Math.max(0, t - 0.7) / 0.3, 2);
            return mouth
              .clone()
              .addScaledVector(dir, -back - reach * 0.2)
              .addScaledVector(side, Math.sin(t * 5 + i + time * 0.8) * 0.05)
              .add(V(0, 0.08 + lift * (0.04 + 0.03 * chew), 0))
              .multiplyScalar(2);
          });
        });
        for (let i = 0; i < 40; i++) {
          const r = rng(90 + i);
          const show = smooth(seg(eat, r() * 0.8, r() * 0.8 + 0.1));
          dummy.position.set((r() - 0.5) * 3.2, 0.02, (r() - 0.5) * 3);
          dummy.rotation.set(r() * 3, r() * 3, 0);
          dummy.scale.setScalar(show * (0.8 + r()));
          dummy.updateMatrix();
          frass.setMatrixAt(i, dummy.matrix);
        }
        frass.instanceMatrix.needsUpdate = true;
        leaf.position.y = Math.sin(time * 0.8) * 0.015;
      },
    };
  },
};

export const WORM_STAGES: StageDef[] = [spinning, anatomy, feeding];
