import * as THREE from 'three';
import {
  canvasTexture, elasticOut, glowDisc, kick, lerp, makeWave, rng, seg, smooth, smoother, smoothLathe, tube, V,
} from '../kit';
import type { MaterialKit } from '../kit';
import type { StageDef } from '../types';
import { fibreTexture, pal, softDot } from './textile';

/* ------------------------------------------ cocoon kit ------------------------------------------ */

let cocoonTex: THREE.CanvasTexture | null = null;
/** Creamy shell covered in tiny overlapping figure-8 loops of filament. */
export function cocoonTexture() {
  if (!cocoonTex) {
    cocoonTex = canvasTexture(512, 512, (g) => {
      g.fillStyle = '#f4ecd9';
      g.fillRect(0, 0, 512, 512);
      const r = rng(5);
      for (let k = 0; k < 900; k++) {
        const x = r() * 512;
        const y = r() * 512;
        const s = 6 + r() * 14;
        const a = r() * Math.PI;
        g.strokeStyle = `rgba(${150 + r() * 40},${130 + r() * 30},${95 + r() * 20},${0.12 + r() * 0.2})`;
        g.lineWidth = 0.6 + r() * 0.8;
        g.save();
        g.translate(x, y);
        g.rotate(a);
        g.beginPath();
        for (let i = 0; i <= 24; i++) {
          const t = (i / 24) * Math.PI * 2;
          const px = Math.sin(t) * s;
          const py = Math.sin(t * 2) * s * 0.35;
          if (i === 0) g.moveTo(px, py);
          else g.lineTo(px, py);
        }
        g.stroke();
        g.restore();
      }
    });
    cocoonTex.wrapS = cocoonTex.wrapT = THREE.RepeatWrapping;
  }
  return cocoonTex;
}

/** Peanut-shaped Bombyx cocoon, long axis on Y, about 1 unit long. */
export function cocoonGeometry(len = 1, width = 0.5, segments = 40) {
  const ctrl: [number, number][] = [];
  const N = 24;
  for (let i = 0; i <= N; i++) {
    const y = -1 + (2 * i) / N;
    const env = Math.sqrt(Math.max(0, 1 - y * y));
    const waist = 1 - 0.13 * Math.exp(-Math.pow(y / 0.28, 2));
    ctrl.push([Math.max(0.001, env * waist * width * 0.5), (y * len) / 2]);
  }
  const geo = smoothLathe(ctrl, 60, segments);
  return geo;
}

export function cocoonMaterial(m: MaterialKit, opts: Partial<THREE.MeshPhysicalMaterialParameters> = {}) {
  const tex = cocoonTexture().clone();
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  return m.silk('#ffffff', { map: tex, roughness: 0.78, sheen: 0.7, sheenRoughness: 0.6, sheenColor: new THREE.Color('#fff3d6'), side: THREE.FrontSide, ...opts });
}

/* ========================================= 05 DEGUMMING ========================================= */
const degum: StageDef = {
  id: 'degum',
  short: 'Degum',
  kicker: 'Degumming',
  title: 'Washing Away the Gum',
  caption: 'Before dyeing, the silk is simmered in soapy water. The sticky sericin coat dissolves and the true lustre appears.',
  facts: ['Sericin is 19–28 % of the raw fibre', 'Silk loses about a quarter of its weight', 'Reverse time: the golden gum creeps back'],
  scale: '≈ 30 cm skein · inset × 2,000',
  duration: 10,
  palette: pal({ sky: ['#0f0d09', '#221c10', '#050403'], halo: '#8a6a2a', accent: '#e8c06a', key: ['#fff0d0', 2.6], rim: ['#a9c8ff', 2.4], bloom: 0.6 }),
  shot: { target: [0.3, 0.3, 0], targetEnd: [0.5, 0.35, 0], dist: [5.8, 4.8], yaw: [-30, 18], pitch: [10, 16], fov: [32, 30] },
  build({ m }) {
    const root = new THREE.Group();
    // skein: many loose closed loops hanging from a rod
    const wave = makeWave('#d7ae5c', [0, 1, 0]);
    wave.uWaveMix.value = 1;
    wave.uWaveGlow.value = 1.2;
    const tex = fibreTexture().clone();
    tex.repeat.set(10, 1);
    tex.needsUpdate = true;
    const mat = m.silk('#f7f0e2', { map: tex, roughness: 0.28, sheen: 1, sheenColor: new THREE.Color('#ffffff') }, wave);
    const skein = new THREE.Group();
    const r = rng(31);
    for (let k = 0; k < 70; k++) {
      const pts: THREE.Vector3[] = [];
      const ox = (r() - 0.5) * 0.28;
      const oz = (r() - 0.5) * 0.12;
      const len = 1.65 + r() * 0.12;
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        const y = 0.85 - len * (0.5 - 0.5 * Math.cos(a));
        const bulge = Math.sin(a) * (0.12 + 0.06 * Math.sin(a * 0.5));
        pts.push(V(ox + bulge * 0.5 + 0.02 * Math.sin(a * 3 + k), y, oz + bulge));
      }
      skein.add(new THREE.Mesh(tube(pts, 0.011, 90, 5, true), mat));
    }
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.6, 16), m.std('#3b3f46', { metalness: 0.8, roughness: 0.35 }));
    rod.rotation.z = Math.PI / 2;
    rod.position.y = 0.88;
    const hang = new THREE.Group();
    hang.add(skein, rod);
    root.add(hang);

    // the bath beneath, with soap bubbles
    const bath = new THREE.Group();
    const basin = new THREE.Mesh(smoothLathe([[0.01, -1.25], [0.9, -1.25], [1.05, -1.0], [1.1, -0.7], [1.1, -0.68]], 30, 64), m.std('#8f979f', { metalness: 0.9, roughness: 0.3, side: THREE.DoubleSide }));
    const water = new THREE.Mesh(new THREE.CircleGeometry(1.08, 64), m.std('#cfd8d6', { roughness: 0.05, transparent: true, opacity: 0.55, clearcoat: 1 }));
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.74;
    bath.add(basin, water);
    root.add(bath);
    const BUB = 140;
    const bubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), m.glass('#ffffff', { opacity: 0.35, iridescence: 1, iridescenceIOR: 1.3 }), BUB);
    root.add(bubbles);

    // inset: the fibre cross-section, sericin coat growing back around two fibroin brins
    const inset = new THREE.Group();
    const tri = (rot: number) => {
      const sh = new THREE.Shape();
      for (let i = 0; i < 3; i++) {
        const a = rot + (i / 3) * Math.PI * 2;
        const b = rot + ((i + 1) / 3) * Math.PI * 2;
        const p0 = new THREE.Vector2(Math.cos(a) * 0.2, Math.sin(a) * 0.2);
        const p1 = new THREE.Vector2(Math.cos(b) * 0.2, Math.sin(b) * 0.2);
        if (i === 0) sh.moveTo(p0.x * 0.9 + p1.x * 0.1, p0.y * 0.9 + p1.y * 0.1);
        sh.lineTo(p0.x * 0.1 + p1.x * 0.9, p0.y * 0.1 + p1.y * 0.9);
        sh.quadraticCurveTo(p1.x, p1.y, p1.x * 0.9 + Math.cos(rot + ((i + 2) / 3) * Math.PI * 2) * 0.02, p1.y * 0.9 + Math.sin(rot + ((i + 2) / 3) * Math.PI * 2) * 0.02);
      }
      return new THREE.ExtrudeGeometry(sh, { depth: 0.9, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2 });
    };
    const brinMat = m.silk('#fbf6ea', { roughness: 0.22, clearcoat: 0.6 });
    const b1 = new THREE.Mesh(tri(0.3), brinMat);
    b1.position.set(-0.13, 0, -0.45);
    const b2 = new THREE.Mesh(tri(Math.PI + 0.1), brinMat);
    b2.position.set(0.13, 0.02, -0.45);
    const coatMat = m.std('#d6a94e', { roughness: 0.75, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
    const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.8, 48, 1, true), coatMat);
    coat.rotation.x = Math.PI / 2;
    const coatCap = new THREE.Mesh(new THREE.RingGeometry(0.0, 0.36, 48), coatMat);
    coatCap.position.z = 0.4;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.006, 6, 96), m.glow('#e8c06a', 2));
    inset.add(b1, b2, coat, coatCap, ring);
    inset.position.set(1.65, 0.55, 0.2);
    inset.rotation.set(0.35, -0.7, 0);
    const insetHolder = new THREE.Group();
    insetHolder.add(inset);
    root.add(insetHolder);

    const dummy = new THREE.Object3D();
    const pool = glowDisc('#e8c06a', 2, 0.25, true);
    pool.position.y = -1.25;
    root.add(pool);
    return {
      root,
      update(p, time) {
        // reverse time: the bath drops away and the gum front climbs the skein
        const k = smoother(seg(p, 0.1, 0.85));
        wave.uWaveFront.value = lerp(-1.4, 1.2, k);
        hang.position.y = lerp(-0.25, 0.05, k) + Math.sin(time * 0.9) * 0.02;
        hang.rotation.y = Math.sin(time * 0.3) * 0.25;
        // the sericin coat grows back in the inset with a springy settle
        const g = elasticOut(seg(p, 0.25, 0.75));
        coat.scale.set(0.55 + 0.45 * g, 1, 0.55 + 0.45 * g);
        coatCap.scale.setScalar(0.55 + 0.45 * g);
        coatMat.opacity = (0.15 + 0.7 * smooth(seg(p, 0.2, 0.6)));
        inset.rotation.y = -0.7 + time * 0.2;
        insetHolder.position.y = Math.sin(time * 0.8) * 0.04;
        b1.scale.setScalar(1 + 0.06 * kick(seg(p, 0.25, 0.7)));
        b2.scale.copy(b1.scale);
        for (let i = 0; i < BUB; i++) {
          const rr = rng(700 + i);
          const life = (time * (0.12 + rr() * 0.18) + rr()) % 1;
          const a = rr() * Math.PI * 2;
          const rad = Math.sqrt(rr()) * 0.95;
          dummy.position.set(Math.cos(a) * rad, -0.74 + life * 0.25 * (1 - k * 0.8), Math.sin(a) * rad);
          dummy.scale.setScalar((0.015 + rr() * 0.04) * Math.sin(life * Math.PI) * (1 - k * 0.7));
          dummy.updateMatrix();
          bubbles.setMatrixAt(i, dummy.matrix);
        }
        bubbles.instanceMatrix.needsUpdate = true;
      },
    };
  },
};

/* ========================================= 08 THROWING ========================================== */
const throwing: StageDef = {
  id: 'throwing',
  short: 'Twist',
  kicker: 'Throwing',
  title: 'Twisting the Thread',
  caption: 'Raw silk is twisted, then plied and twisted back the other way. The opposing twists lock the filaments into a strong yarn.',
  facts: ['Organzine: the warp yarn, twisted, plied and twisted again', 'A single raw thread holds several cocoon filaments', 'Watch the twist unwind back to parallel filaments'],
  scale: '≈ 0.3 mm thread · × 150',
  duration: 10,
  palette: pal({ sky: ['#0c0b10', '#1b1823', '#040306'], halo: '#6a5a8a', accent: '#e6cf9a', key: ['#fff3dc', 2.8], rim: ['#b0a0ff', 2.6], bloom: 0.55 }),
  shot: { target: [0, 0, 0], targetEnd: [0, -0.2, 0], dist: [4.6, 3.9], yaw: [70, 20], pitch: [6, -4], fov: [30, 32], roll: [8, -4] },
  build({ m }) {
    const root = new THREE.Group();
    const PLIES = 2;
    const FIL = 6;
    const tex = fibreTexture().clone();
    tex.repeat.set(8, 1);
    tex.needsUpdate = true;
    const colors = ['#eedcaf', '#e2c88e'];
    const mats = colors.map((c) => m.silk(c, { map: tex, roughness: 0.45 }));
    const meshes: THREE.Mesh[][] = [];
    const yarn = new THREE.Group();
    for (let k = 0; k < PLIES; k++) {
      const row: THREE.Mesh[] = [];
      for (let f = 0; f < FIL; f++) {
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mats[k]);
        row.push(mesh);
        yarn.add(mesh);
      }
      meshes.push(row);
    }
    yarn.rotation.z = Math.PI / 2;
    root.add(yarn);
    // bobbins at each end
    const bobbinMat = m.std('#6e4a2c', { roughness: 0.5 });
    const woundMat = m.silk('#ead39f', { roughness: 0.5 });
    const bobbins = [-1, 1].map((s) => {
      const g = new THREE.Group();
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.9, 24), bobbinMat);
      const flangeA = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.04, 32), bobbinMat);
      flangeA.position.y = 0.43;
      const flangeB = flangeA.clone();
      flangeB.position.y = -0.43;
      const wound = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.82, 32), woundMat);
      g.add(core, flangeA, flangeB, wound);
      g.position.set(s * 2.55, 0, 0);
      g.rotation.x = Math.PI / 2;
      root.add(g);
      return g;
    });
    const Y0 = -2.2;
    const Y1 = 2.2;
    const build = (plyTwist: number, filTwist: number, spread: number) => {
      for (let k = 0; k < PLIES; k++) {
        for (let f = 0; f < FIL; f++) {
          const pts: THREE.Vector3[] = [];
          for (let i = 0; i <= 120; i++) {
            const y = Y0 + ((Y1 - Y0) * i) / 120;
            const fade = Math.sin((i / 120) * Math.PI); // ends pinch into the bobbins
            const rp = (0.085 + spread * 0.32) * fade;
            const ap = plyTwist * y + k * Math.PI;
            const cx = Math.cos(ap) * rp;
            const cz = Math.sin(ap) * rp;
            const rf = (0.045 + spread * 0.09) * (0.3 + 0.7 * fade);
            const af = -filTwist * y + (f / FIL) * Math.PI * 2;
            pts.push(V(cx + Math.cos(af) * rf, y, cz + Math.sin(af) * rf));
          }
          const mesh = meshes[k][f];
          mesh.geometry.dispose();
          mesh.geometry = tube(pts, 0.022, 240, 6);
        }
      }
    };
    let last = '';
    const pool = glowDisc('#e6cf9a', 2.4, 0.2, true);
    pool.position.y = -1.3;
    root.add(pool);
    return {
      root,
      update(p, time) {
        // untwist the ply first, then the singles, each settling with a spring
        const a = elasticOut(seg(p, 0.15, 0.5));
        const b = elasticOut(seg(p, 0.5, 0.85));
        const plyTwist = lerp(3.4, 0, a);
        const filTwist = lerp(7.5, 0, b);
        const spread = 0.25 * a + 0.35 * b;
        const key = `${plyTwist.toFixed(3)}|${filTwist.toFixed(3)}|${spread.toFixed(3)}`;
        if (key !== last) {
          build(plyTwist, filTwist, spread);
          last = key;
        }
        yarn.rotation.x = time * 0.12;
        bobbins.forEach((bb, i) => (bb.rotation.y = time * (i ? 0.9 : -0.9)));
      },
    };
  },
};

/* ========================================== 09 REELING ========================================== */
const reeling: StageDef = {
  id: 'reeling',
  short: 'Reel',
  kicker: 'Silk reeling',
  title: 'Many Cocoons, One Thread',
  caption: 'Filaments from several softened cocoons are drawn up together. As the warm sericin cools, it glues them into one raw-silk thread.',
  facts: ['Typically 5–8 cocoons feed one thread', 'A crossing (croissure) twists the thread to squeeze out water', 'About 80 % of each filament can be reeled'],
  scale: '≈ 1 m reeling basin',
  duration: 11,
  palette: pal({ sky: ['#0b0e10', '#16212a', '#040607'], halo: '#3a6a8a', accent: '#f0d9a0', key: ['#fff1d8', 2.8], rim: ['#7fc7ff', 3], bloom: 0.6 }),
  shot: { target: [0, 1.0, -0.3], targetEnd: [0, 1.2, -0.4], dist: [7.6, 6.4], yaw: [-48, 8], pitch: [14, 8], fov: [32, 30] },
  build({ m }) {
    const root = new THREE.Group();
    // basin
    const basinGroup = new THREE.Group();
    const copper = m.std('#b06a3c', { metalness: 0.9, roughness: 0.32 });
    const trough = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.36, 1.3), copper);
    trough.position.y = -0.2;
    const waterMat = m.std('#6fa3b3', { roughness: 0.04, metalness: 0.2, clearcoat: 1, emissive: new THREE.Color('#0b2630'), emissiveIntensity: 0.4 });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.2, 60, 30), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.0;
    const waterBase = Float32Array.from(water.geometry.attributes.position.array as Float32Array);
    basinGroup.add(trough, water);
    root.add(basinGroup);
    // cocoons
    const C = 6;
    const cGeo = cocoonGeometry(0.42, 0.24);
    const cMat = cocoonMaterial(m, { roughness: 0.6 });
    const cocoons: THREE.Mesh[] = [];
    const cocoonGroup = new THREE.Group();
    for (let i = 0; i < C; i++) {
      const c = new THREE.Mesh(cGeo, cMat);
      cocoons.push(c);
      cocoonGroup.add(c);
    }
    root.add(cocoonGroup);
    // guide eye, croissure and the hexagonal reel
    const ceramic = m.std('#f2f2ee', { roughness: 0.2, clearcoat: 1 });
    const eye = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.016, 10, 28), ceramic);
    const GUIDE = V(0, 1.15, 0);
    eye.position.copy(GUIDE);
    eye.rotation.x = Math.PI / 2;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.2, 10), m.std('#5a3a24'));
    post.position.set(0.25, 0.55, -0.4);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.5, 8), m.std('#5a3a24'));
    arm.rotation.z = Math.PI / 2;
    arm.position.set(0.12, 1.15, -0.2);
    arm.rotation.y = 0.9;
    const guideGroup = new THREE.Group();
    guideGroup.add(eye, post, arm);
    root.add(guideGroup);
    const reel = new THREE.Group();
    const REEL_C = V(0, 2.25, -0.9);
    const wood = m.std('#7b5233', { roughness: 0.6 });
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.8, 12), m.std('#555', { metalness: 0.8, roughness: 0.3 }));
    axle.rotation.z = Math.PI / 2;
    reel.add(axle);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      for (const x of [-0.6, 0.6]) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.62, 0.04), wood);
        spoke.position.set(x, Math.cos(a) * 0.31, Math.sin(a) * 0.31);
        spoke.rotation.x = -a;
        reel.add(spoke);
      }
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 0.05), wood);
      bar.position.set(0, Math.cos(a) * 0.62, Math.sin(a) * 0.62);
      reel.add(bar);
    }
    const woundMat = m.silk('#ecd49e', { roughness: 0.45 });
    const wound = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.66, 0.5, 6, 1, true), woundMat);
    wound.rotation.z = Math.PI / 2;
    wound.rotation.x = Math.PI / 6;
    reel.add(wound);
    reel.position.copy(REEL_C);
    root.add(reel);
    // filaments (rebuilt each frame) and the thread
    const filMat = m.glow('#fff1cf', 0.6, { roughness: 0.3 });
    const filaments: THREE.Mesh[] = [];
    const filGroup = new THREE.Group();
    for (let i = 0; i < C; i++) {
      const f = new THREE.Mesh(new THREE.BufferGeometry(), filMat);
      filaments.push(f);
      filGroup.add(f);
    }
    const thread = new THREE.Mesh(new THREE.BufferGeometry(), m.silk('#f2dca8', { roughness: 0.35, emissive: new THREE.Color('#6a5020'), emissiveIntensity: 0.4 }));
    filGroup.add(thread);
    root.add(filGroup);
    const steamPts = new Float32Array(120 * 3);
    const steamGeo = new THREE.BufferGeometry();
    steamGeo.setAttribute('position', new THREE.BufferAttribute(steamPts, 3));
    const steam = new THREE.Points(steamGeo, new THREE.PointsMaterial({ color: '#dff4ff', size: 0.3, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending, map: softDot() }));
    root.add(steam);
    const pool = glowDisc('#7fc7ff', 2.2, 0.25, true);
    pool.position.y = -0.4;
    root.add(pool);
    const tmp = new THREE.Vector3();
    return {
      root,
      update(p, time) {
        const wp = water.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < wp.count; i++) {
          const x = waterBase[i * 3];
          const y = waterBase[i * 3 + 1];
          wp.setZ(i, 0.012 * Math.sin(x * 6 + time * 2) + 0.01 * Math.sin(y * 9 - time * 1.6));
        }
        wp.needsUpdate = true;
        water.geometry.computeVertexNormals();
        cocoons.forEach((c, i) => {
          const a = (i / C) * Math.PI * 2 + 0.3;
          const rad = 0.62 + 0.06 * Math.sin(i * 2.3);
          // cocoons dance and spin as their filament is drawn off
          c.position.set(Math.cos(a) * rad * 1.3, 0.05 + 0.03 * Math.sin(time * 5 + i * 1.7), Math.sin(a) * rad * 0.55);
          c.rotation.set(Math.PI / 2 + 0.3 * Math.sin(time * 3 + i), time * (2.2 + i * 0.3), 0.4 * Math.sin(time * 2 + i));
          tmp.copy(c.position).add(V(0, 0.1, 0));
          const mid = V().lerpVectors(tmp, GUIDE, 0.5).add(V(0.05 * Math.sin(time * 7 + i), 0.05, 0));
          const f = filaments[i];
          f.geometry.dispose();
          f.geometry = tube([tmp.clone(), mid, GUIDE.clone()], 0.0045, 20, 4);
        });
        // thread: up from the guide, twisting round itself in the croissure, onto the reel
        const pts: THREE.Vector3[] = [GUIDE.clone()];
        for (let i = 1; i <= 10; i++) {
          const t = i / 10;
          const a = t * Math.PI * 6 - time * 6;
          pts.push(V(Math.cos(a) * 0.05 * Math.sin(t * Math.PI), GUIDE.y + t * 0.55, -0.2 * t + Math.sin(a) * 0.05 * Math.sin(t * Math.PI)));
        }
        const traverse = Math.sin(time * 1.3) * 0.2;
        pts.push(V(traverse, REEL_C.y - 0.4, REEL_C.z + 0.45));
        pts.push(V(traverse, REEL_C.y + 0.02, REEL_C.z + 0.66));
        thread.geometry.dispose();
        thread.geometry = tube(pts, 0.011, 60, 6);
        reel.rotation.x = -time * 1.6;
        const grow = 0.85 + 0.15 * smooth(seg(p, 0, 1));
        wound.scale.set(1, grow, grow);
        for (let i = 0; i < 120; i++) {
          const r = rng(5000 + i);
          const life = (time * (0.07 + r() * 0.05) + r()) % 1;
          steamPts[i * 3] = (r() - 0.5) * 2.2 + Math.sin(time * 0.6 + i) * 0.1;
          steamPts[i * 3 + 1] = 0.05 + life * 1.6;
          steamPts[i * 3 + 2] = (r() - 0.5) * 1.1;
        }
        steamGeo.attributes.position.needsUpdate = true;
      },
    };
  },
};

/* ========================================== 10 COOKING ========================================== */
const cooking: StageDef = {
  id: 'cooking',
  short: 'Cook',
  kicker: 'Cooking & brushing',
  title: 'Softening the Cocoons',
  caption: 'Cocoons are steamed or boiled to soften the sericin. A rotating brush then catches the loose outer floss and finds each filament’s end.',
  facts: ['Earlier, “stifling” with steam or hot air ends the pupa’s life', 'Floss from the outer layer becomes spun silk', 'Cooked cocoons sink as water fills them'],
  scale: '≈ 60 cm basin',
  duration: 10,
  palette: pal({ sky: ['#0e0c0a', '#231a14', '#050403'], halo: '#a0602a', accent: '#ffc27a', key: ['#ffe8cc', 2.8], rim: ['#ffb07a', 2.4], bloom: 0.7 }),
  shot: { target: [0, 0, 0], targetEnd: [0.15, 0.2, 0], dist: [5.4, 4.2], yaw: [20, -30], pitch: [38, 24], fov: [32, 30] },
  build({ m }) {
    const root = new THREE.Group();
    const pot = new THREE.Mesh(
      smoothLathe([[0.01, -0.62], [1.0, -0.6], [1.22, -0.35], [1.3, 0.1], [1.34, 0.14]], 40, 72),
      m.std('#b87445', { metalness: 0.92, roughness: 0.28, side: THREE.DoubleSide }),
    );
    const water = new THREE.Mesh(new THREE.CircleGeometry(1.25, 72), m.std('#a77b4a', { roughness: 0.05, transparent: true, opacity: 0.7, clearcoat: 1, emissive: new THREE.Color('#4a2a10'), emissiveIntensity: 0.5 }));
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.0;
    const potGroup = new THREE.Group();
    potGroup.add(pot, water);
    root.add(potGroup);
    const heat = glowDisc('#ff6a20', 1.6, 0.55, true);
    heat.position.y = -0.64;
    root.add(heat);
    const N = 16;
    const cGeo = cocoonGeometry(0.42, 0.24);
    const cMat = cocoonMaterial(m);
    const cocoons = new THREE.InstancedMesh(cGeo, cMat, N);
    root.add(cocoons);
    const places = Array.from({ length: N }, (_, i) => {
      const r = rng(60 + i);
      const a = r() * Math.PI * 2;
      const d = 0.25 + Math.sqrt(r()) * 0.8;
      return { x: Math.cos(a) * d, z: Math.sin(a) * d, ry: r() * Math.PI, ph: r() * 6, sink: r() };
    });
    // brush: bristles radiating from a hub, dipping into the water
    const brush = new THREE.Group();
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.3, 20), m.std('#6b4a2c'));
    const BR = 90;
    const bristles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.006, 0.004, 0.55, 4), m.std('#c9a46a', { roughness: 0.8 }), BR);
    const d = new THREE.Object3D();
    for (let i = 0; i < BR; i++) {
      const r = rng(300 + i);
      const a = r() * Math.PI * 2;
      const y = (r() - 0.5) * 0.26;
      d.position.set(Math.cos(a) * 0.38, y, Math.sin(a) * 0.38);
      d.lookAt(V(Math.cos(a) * 2, y, Math.sin(a) * 2));
      d.rotateX(Math.PI / 2);
      d.updateMatrix();
      bristles.setMatrixAt(i, d.matrix);
    }
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.4, 10), m.std('#4a3020'));
    shaft.position.y = 0.8;
    brush.add(hub, bristles, shaft);
    brush.position.set(0, 0.32, 0);
    root.add(brush);
    // floss strands from the cocoons to the brush
    const flossMat = m.glow('#fff0d0', 0.5);
    const floss: THREE.Mesh[] = [];
    const flossGroup = new THREE.Group();
    for (let i = 0; i < 8; i++) {
      const f = new THREE.Mesh(new THREE.BufferGeometry(), flossMat);
      floss.push(f);
      flossGroup.add(f);
    }
    root.add(flossGroup);
    const BUB = 220;
    const bubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6), m.glass('#fff3e0', { opacity: 0.4 }), BUB);
    root.add(bubbles);
    const steamPts = new Float32Array(180 * 3);
    const steamGeo = new THREE.BufferGeometry();
    steamGeo.setAttribute('position', new THREE.BufferAttribute(steamPts, 3));
    const steam = new THREE.Points(steamGeo, new THREE.PointsMaterial({ color: '#fff0e0', size: 0.4, transparent: true, opacity: 0.11, depthWrite: false, blending: THREE.AdditiveBlending, map: softDot() }));
    root.add(steam);
    const dummy = new THREE.Object3D();
    return {
      root,
      update(p, time) {
        const boil = 0.4 + 0.6 * smooth(seg(p, 0, 0.4));
        places.forEach((c, i) => {
          const bob = Math.sin(time * 4 + c.ph) * 0.03 * boil;
          dummy.position.set(c.x + Math.sin(time * 0.7 + c.ph) * 0.04, 0.02 + bob - c.sink * 0.08 * smooth(seg(p, 0.5, 1)), c.z);
          dummy.rotation.set(Math.PI / 2 + Math.sin(time + c.ph) * 0.2, c.ry + time * 0.3, Math.sin(time * 1.3 + c.ph) * 0.15);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          cocoons.setMatrixAt(i, dummy.matrix);
        });
        cocoons.instanceMatrix.needsUpdate = true;
        const dip = smoother(seg(p, 0.25, 0.45)) * (1 - smoother(seg(p, 0.85, 1)));
        brush.position.y = lerp(0.9, 0.32, dip);
        brush.rotation.y = time * 2.4;
        floss.forEach((f, i) => {
          const c = places[i];
          const grab = smooth(seg(p, 0.4 + i * 0.03, 0.6 + i * 0.03)) * dip;
          f.visible = grab > 0.02;
          if (!f.visible) return;
          const a = V(c.x, 0.08, c.z);
          const ang = time * 2.4 + i;
          const b = V(Math.cos(ang) * 0.4, brush.position.y, Math.sin(ang) * 0.4);
          const end = V().lerpVectors(a, b, grab);
          const mid = V().lerpVectors(a, end, 0.5).add(V(0, 0.1, 0));
          f.geometry.dispose();
          f.geometry = tube([a, mid, end], 0.004, 16, 4);
        });
        for (let i = 0; i < BUB; i++) {
          const r = rng(800 + i);
          const life = (time * (0.6 + r() * 0.8) + r()) % 1;
          const a = r() * Math.PI * 2;
          const rad = Math.sqrt(r()) * 1.15;
          dummy.position.set(Math.cos(a) * rad, -0.55 + life * 0.58, Math.sin(a) * rad * 0.9);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar((0.01 + r() * 0.035) * (0.3 + life) * boil);
          dummy.updateMatrix();
          bubbles.setMatrixAt(i, dummy.matrix);
        }
        bubbles.instanceMatrix.needsUpdate = true;
        for (let i = 0; i < 180; i++) {
          const r = rng(6000 + i);
          const life = (time * (0.09 + r() * 0.06) + r()) % 1;
          const a = r() * Math.PI * 2;
          const rad = r() * 1.2;
          steamPts[i * 3] = Math.cos(a) * rad + Math.sin(time * 0.7 + i) * 0.15 * life;
          steamPts[i * 3 + 1] = 0.05 + life * 2.4;
          steamPts[i * 3 + 2] = Math.sin(a) * rad;
        }
        steamGeo.attributes.position.needsUpdate = true;
        (heat.material as THREE.MeshBasicMaterial).color.setRGB(1, 0.42 + 0.05 * Math.sin(time * 9), 0.13);
      },
    };
  },
};

export const DEGUM_STAGE = degum;
export const YARN_STAGES: StageDef[] = [throwing, reeling, cooking];
