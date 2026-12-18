import * as THREE from 'three';
import { elasticOut, glowDisc, kick, lerp, makeWave, rng, seg, smooth, smoother, tube, V } from '../kit';
import type { MaterialKit } from '../kit';
import type { StageDef } from '../types';
import { pal } from './textile';
import { cocoonTexture } from './yarn';

/* ------------------------------------------- pupa kit ------------------------------------------- */

/**
 * Bombyx pupa: a tapered, segmented capsule with wing pads folded over the front and the antennae and
 * legs pressed against the body. Head end at +Y, about 1 unit long.
 */
export function buildPupa(m: MaterialKit, wave?: ReturnType<typeof makeWave>) {
  const g = new THREE.Group();
  const ctrl: [number, number][] = [];
  const N = 60;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const y = -0.5 + t;
    let r = Math.sin(Math.pow(t, 0.85) * Math.PI) * 0.21 * (0.62 + 0.38 * t);
    // abdominal segment rings in the lower half
    if (t < 0.6) r *= 1 - 0.07 * Math.pow(Math.abs(Math.sin(t * Math.PI * 9)), 6);
    ctrl.push([Math.max(0.002, r), y]);
  }
  const body = new THREE.Mesh(
    new THREE.LatheGeometry(ctrl.map(([r, y]) => new THREE.Vector2(r, y)), 48),
    m.std('#b9772f', { roughness: 0.32, clearcoat: 0.9, clearcoatRoughness: 0.25, sheen: 0.3 }, wave),
  );
  g.add(body);
  // wing pads: thin curved shells over the front of the thorax
  const padMat = m.std('#a9661f', { roughness: 0.3, clearcoat: 1 }, wave);
  for (const s of [-1, 1]) {
    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.218, 24, 16, s > 0 ? Math.PI / 2 - 0.95 : Math.PI / 2 + 0.05, 0.9, Math.PI * 0.2, Math.PI * 0.45), padMat);
    pad.scale.set(1.04, 1.45, 1.06);
    pad.position.y = 0.06;
    g.add(pad);
  }
  // antennae and leg sheaths as raised ridges down the ventral side
  const ridge = m.std('#8f5418', { roughness: 0.35, clearcoat: 1 }, wave);
  for (const s of [-1, 1]) {
    g.add(new THREE.Mesh(tube([V(0.05 * s, 0.42, 0.12), V(0.11 * s, 0.25, 0.19), V(0.09 * s, 0.02, 0.2), V(0.04 * s, -0.12, 0.17)], 0.014, 32, 6), ridge));
    g.add(new THREE.Mesh(tube([V(0.025 * s, 0.38, 0.16), V(0.04 * s, 0.15, 0.21), V(0.03 * s, -0.04, 0.2)], 0.01, 24, 6), ridge));
  }
  // spiracles: dark dots along the sides
  const spGeo = new THREE.SphereGeometry(0.012, 8, 6);
  const spMat = m.std('#2a1606', { roughness: 0.4 });
  for (let i = 0; i < 7; i++) {
    const y = -0.32 + i * 0.075;
    const r = 0.2 * Math.sin(Math.pow((y + 0.5), 0.85) * Math.PI) * (0.62 + 0.38 * (y + 0.5));
    for (const s of [-1, 1]) {
      const sp = new THREE.Mesh(spGeo, spMat);
      sp.position.set(s * r * 0.98, y, -0.02);
      g.add(sp);
    }
  }
  return g;
}

/** Points on a figure-8 loop laid on an ellipsoid around `c`, like the worm's spinning stroke. */
function figure8(c: THREE.Vector3, rx: number, ry: number, rz: number, yaw: number, tilt: number, n = 40) {
  const pts: THREE.Vector3[] = [];
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, yaw, 0));
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * Math.PI * 2;
    const u = 0.42 * Math.sin(t);
    const v = 0.26 * Math.sin(2 * t);
    const d = V(Math.sin(u), Math.sin(v), Math.cos(u) * Math.cos(v)).normalize();
    pts.push(V(d.x * rx, d.y * ry, d.z * rz).applyQuaternion(q).add(c));
  }
  return pts;
}

/** Half (or other fraction) of a cocoon shell as a lathe, for cutaways. */
function shellPart(len: number, width: number, phiStart: number, phiLength: number) {
  const pts: THREE.Vector2[] = [];
  const N = 32;
  for (let i = 0; i <= N; i++) {
    const y = -1 + (2 * i) / N;
    const env = Math.sqrt(Math.max(0, 1 - y * y));
    const waist = 1 - 0.13 * Math.exp(-Math.pow(y / 0.28, 2));
    pts.push(new THREE.Vector2(Math.max(0.001, env * waist * width * 0.5), (y * len) / 2));
  }
  return new THREE.LatheGeometry(pts, 48, phiStart, phiLength);
}

/* =========================================== COCOON ============================================= */
const cocoon: StageDef = {
  id: 'cocoon',
  short: 'Cocoon',
  kicker: 'The cocoon',
  title: 'A Kilometre of Thread',
  caption: 'Open the shell and it is all one unbroken filament, laid in tens of thousands of figure-of-eight loops around the pupa.',
  facts: ['600 to 1,500 m of filament in one cocoon', 'About 75 % fibroin, 25 % sericin gum', 'Loose outer floss anchors it to twigs'],
  scale: '≈ 3 cm cocoon',
  duration: 11,
  palette: pal({ sky: ['#0d0b07', '#211b10', '#050403'], halo: '#9a7a3a', accent: '#f6dda0', key: ['#fff3dc', 3], rim: ['#ffd9a8', 2.4], bloom: 0.65 }),
  shot: { target: [0, 0, 0], targetEnd: [0.1, 0.05, 0], dist: [5.2, 4.0], yaw: [-60, 25], pitch: [12, 18], fov: [32, 30], roll: [-6, 2] },
  build({ m }) {
    const root = new THREE.Group();
    const L = 2.4;
    const W = 1.25;
    const tex = cocoonTexture().clone();
    tex.repeat.set(2, 3);
    tex.needsUpdate = true;
    // three nested shells, each cut in half; the front halves swing open like petals
    const layers: { back: THREE.Mesh; front: THREE.Group }[] = [];
    for (let k = 0; k < 3; k++) {
      const s = 1 - k * 0.09;
      const tint = ['#f6efdd', '#f1e6c9', '#ead9b1'][k];
      const mat = m.silk(tint, { map: tex, roughness: 0.75, sheen: 0.8, sheenRoughness: 0.6 });
      const back = new THREE.Mesh(shellPart(L * s, W * s, Math.PI * 0.5, Math.PI), mat);
      const frontMesh = new THREE.Mesh(shellPart(L * s, W * s, -Math.PI * 0.5, Math.PI), mat);
      const hinge = new THREE.Group();
      hinge.position.x = (W * s) / 2;
      frontMesh.position.x = -(W * s) / 2;
      hinge.add(frontMesh);
      root.add(back, hinge);
      layers.push({ back, front: hinge });
    }
    // the figure-8 filament on the outer surface, growing loop by loop
    const filMat = m.glow('#fff5dc', 0.9, { roughness: 0.3 });
    const loops: THREE.Mesh[] = [];
    const lr = rng(14);
    for (let i = 0; i < 26; i++) {
      const pts = figure8(V(0, (lr() - 0.5) * L * 0.55, 0), W * 0.52, L * 0.52, W * 0.52, lr() * Math.PI * 2, (lr() - 0.5) * 0.9, 48);
      const mesh = new THREE.Mesh(tube(pts, 0.006, 120, 4, true), filMat);
      loops.push(mesh);
      root.add(mesh);
    }
    // floss: loose, fluffy strands around the outside
    const flossMat = m.silk('#fbf4e4', { roughness: 0.9, transparent: true, opacity: 0.55 });
    const fr = rng(99);
    const floss = new THREE.Group();
    for (let i = 0; i < 40; i++) {
      const a = fr() * Math.PI * 2;
      const y = (fr() - 0.5) * L * 0.9;
      const r0 = W * 0.52;
      const pts = [0, 1, 2, 3].map((j) => V(Math.cos(a + j * 0.25) * (r0 + j * 0.12 + fr() * 0.05), y + (fr() - 0.5) * 0.3, Math.sin(a + j * 0.25) * (r0 + j * 0.12)));
      floss.add(new THREE.Mesh(tube(pts, 0.004, 24, 3), flossMat));
    }
    root.add(floss);
    // the pupa inside
    const pupa = buildPupa(m);
    pupa.scale.setScalar(1.75);
    root.add(pupa);
    const inner = glowDisc('#ffd28a', 0.9, 0.35, true);
    inner.rotation.x = 0;
    inner.position.z = -0.25;
    root.add(inner);
    const pool = glowDisc('#f6dda0', 2.2, 0.22, true);
    pool.position.y = -1.4;
    root.add(pool);
    return {
      root,
      update(p, time) {
        layers.forEach((l, k) => {
          const o = elasticOut(seg(p, 0.12 + k * 0.1, 0.5 + k * 0.1));
          l.front.rotation.y = -o * (1.9 - k * 0.35);
        });
        loops.forEach((mesh, i) => {
          const s = smooth(seg(p, i / loops.length * 0.4, i / loops.length * 0.4 + 0.08));
          mesh.visible = s > 0.01;
          mesh.scale.setScalar(1 + 0.15 * (1 - s) + 0.02 * kick(s));
        });
        pupa.rotation.y = Math.sin(time * 0.6) * 0.2;
        pupa.rotation.z = Math.sin(time * 2.1) * 0.03 * smooth(seg(p, 0.4, 0.7));
        floss.rotation.y = time * 0.05;
      },
    };
  },
};

/* ============================================ BAVE ============================================== */
const bave: StageDef = {
  id: 'bave',
  short: 'Filament',
  kicker: 'Inside one filament',
  title: 'Two Brins, One Bave',
  caption: 'One filament (the bave) is a pair of fibroin strands (brins) glued in a sericin sheath. Their triangular sections bend light like prisms, which is why silk shimmers.',
  facts: ['Whole filament: about 15–20 µm wide', 'Each brin is a bundle of nanofibrils', 'Triangular cross-sections scatter light into lustre'],
  scale: '≈ 20 µm · × 50,000',
  duration: 11,
  palette: pal({ sky: ['#06090f', '#0f1a29', '#020306'], halo: '#2a5a9a', accent: '#9fd2ff', key: ['#eef6ff', 2.0], rim: ['#7ab8ff', 2.6], bloom: 0.55 }),
  shot: { target: [0.4, 0, 0], targetEnd: [1.2, 0, 0], dist: [9.5, 7.2], yaw: [-70, -30], pitch: [14, 8], fov: [30, 34], roll: [4, -6] },
  build({ m }) {
    const root = new THREE.Group();
    const LEN = 5;
    const triShape = (r: number) => {
      const sh = new THREE.Shape();
      const n = 3;
      for (let i = 0; i <= n * 8; i++) {
        const a = (i / (n * 8)) * Math.PI * 2;
        // rounded triangle by modulating the radius
        const rr = r * (1 + 0.22 * Math.cos(3 * a)) / 1.22;
        const x = Math.cos(a) * rr;
        const y = Math.sin(a) * rr;
        if (i === 0) sh.moveTo(x, y);
        else sh.lineTo(x, y);
      }
      return sh;
    };
    const brinMat = m.silk('#cfd9e6', { roughness: 0.2, clearcoat: 0.6, iridescence: 0.9, iridescenceIOR: 1.45, sheen: 0.4 });
    const brins: THREE.Mesh[] = [];
    for (const s of [-1, 1]) {
      const geo = new THREE.ExtrudeGeometry(triShape(0.33), { depth: LEN, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 4 });
      geo.translate(0, 0, -LEN / 2);
      const b = new THREE.Mesh(geo, brinMat);
      b.rotation.y = Math.PI / 2;
      b.rotation.x = s > 0 ? 0.3 : Math.PI + 0.1;
      b.position.set(0, s * 0.24, 0);
      brins.push(b);
      root.add(b);
    }
    // sericin sheath: two halves that peel back and fall away
    const sheathWave = makeWave('#e0b25e', [1, 0, 0]);
    const sheathMat = m.std('#f0cf86', { roughness: 0.55, transparent: true, opacity: 0.5, side: THREE.DoubleSide, clearcoat: 0.4 }, sheathWave);
    sheathMat.depthWrite = false;
    const halves: THREE.Group[] = [];
    for (const s of [-1, 1]) {
      const hinge = new THREE.Group();
      const half = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, LEN * 0.92, 48, 12, true, s > 0 ? 0 : Math.PI, Math.PI), sheathMat);
      half.rotation.z = Math.PI / 2;
      hinge.add(half);
      halves.push(hinge);
      root.add(hinge);
    }
    // nanofibrils spraying out of the brins' frayed ends
    const FIB = 140;
    const fibGeo = new THREE.CylinderGeometry(0.012, 0.012, 1, 4);
    fibGeo.rotateZ(Math.PI / 2);
    fibGeo.translate(0.5, 0, 0);
    const fibrils = new THREE.InstancedMesh(fibGeo, m.glow('#cfe8ff', 1.4), FIB);
    root.add(fibrils);
    const fibData = Array.from({ length: FIB }, (_, i) => {
      const r = rng(400 + i);
      const side = i % 2 ? 1 : -1;
      const a = r() * Math.PI * 2;
      const rad = Math.sqrt(r()) * 0.22;
      return { y: side * 0.24 + Math.sin(a) * rad, z: Math.cos(a) * rad, len: 0.7 + r() * 1.1, spread: 0.6 + r() * 0.8, a };
    });
    // light rays splitting into colours as they pass the prism-like brins
    const rays = new THREE.Group();
    const rayCols = ['#ff5a5a', '#ffb347', '#fff26a', '#6aff8f', '#5ab0ff', '#a070ff'];
    const rayMeshes = rayCols.map((c, i) => {
      const mat = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.05), mat);
      mesh.position.set(-0.2, 1.8, 0);
      mesh.rotation.z = -0.55 - i * 0.07;
      mesh.geometry.translate(1.6, 0, 0);
      rays.add(mesh);
      return mesh;
    });
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.09), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    beam.geometry.translate(-1.5, 0, 0);
    beam.position.set(-0.2, 1.8, 0);
    beam.rotation.z = 0.55;
    rays.add(beam);
    rays.position.set(-1.2, -1.2, 0.8);
    root.add(rays);
    const dummy = new THREE.Object3D();
    return {
      root,
      update(p, time) {
        const peel = elasticOut(seg(p, 0.12, 0.5));
        halves.forEach((h, i) => {
          const s = i ? 1 : -1;
          h.position.set(0, s * peel * 0.9, s * peel * 0.6);
          h.rotation.x = s * peel * 0.7;
        });
        sheathWave.uWaveFront.value = lerp(-3, 3, smooth(seg(p, 0.05, 0.55)));
        sheathWave.uWaveMix.value = 1;
        const split = elasticOut(seg(p, 0.4, 0.75));
        brins.forEach((b, i) => {
          const s = i ? 1 : -1;
          b.position.y = s * (0.24 + 0.35 * split);
          b.rotation.z = Math.sin(time * 0.4 + i) * 0.02;
        });
        const fray = smoother(seg(p, 0.5, 0.9));
        fibData.forEach((f, i) => {
          const s = i % 2 ? 1 : -1;
          const fan = fray * f.spread;
          dummy.position.set(LEN / 2 - 0.05, f.y + s * 0.35 * split, f.z);
          dummy.rotation.set(0, -Math.sin(f.a) * fan * 0.5, Math.cos(f.a) * fan * 0.5 + Math.sin(time * 1.5 + i) * 0.03);
          dummy.scale.set(f.len * fray + 0.001, 1, 1);
          dummy.updateMatrix();
          fibrils.setMatrixAt(i, dummy.matrix);
        });
        fibrils.instanceMatrix.needsUpdate = true;
        const glint = smooth(seg(p, 0.6, 0.8));
        rayMeshes.forEach((r, i) => ((r.material as THREE.MeshBasicMaterial).opacity = glint * (0.5 + 0.2 * Math.sin(time * 3 + i))));
        (beam.material as THREE.MeshBasicMaterial).opacity = glint * 0.6;
        root.rotation.x = Math.sin(time * 0.3) * 0.08;
      },
    };
  },
};

/* ========================================== FIBROIN ============================================= */
const fibroin: StageDef = {
  id: 'fibroin',
  short: 'Protein',
  kicker: 'Molecular structure',
  title: 'The β-Sheet',
  caption: 'Fibroin chains repeat Gly-Ala-Gly-Ala-Gly-Ser. They lie side by side, zig-zag, and lock together with hydrogen bonds into stacked β-sheets.',
  facts: ['Glycine ≈ 43 %, alanine ≈ 30 %, serine ≈ 12 %', 'Small side chains let sheets pack tightly', 'Weight for weight, tougher than steel wire'],
  scale: '≈ 2 nm · × 50 million',
  duration: 11,
  palette: pal({ sky: ['#05070c', '#0d1424', '#020305'], halo: '#3a4aa0', accent: '#7fe0ff', key: ['#eef4ff', 2.6], rim: ['#9a7aff', 3], bloom: 0.8 }),
  shot: { target: [0, 0, 0], targetEnd: [0, 0.1, 0], dist: [7.2, 5.2], yaw: [40, -20], pitch: [32, 18], fov: [30, 32], roll: [6, 0] },
  build({ m }) {
    const root = new THREE.Group();
    const STRANDS = 4;
    const RES = 12; // residues per strand
    const STEP = 0.48; // axial rise per residue
    const GAP = 0.95; // strand spacing
    type Atom = { el: 'C' | 'N' | 'O' | 'H' | 'M'; pos: THREE.Vector3; strand: number };
    const atoms: Atom[] = [];
    const bonds: [number, number][] = [];
    const hbonds: [number, number][] = [];
    const seq = ['G', 'A', 'G', 'A', 'G', 'S'];
    const oIndex: number[][] = [];
    const hIndex: number[][] = [];
    for (let s = 0; s < STRANDS; s++) {
      const dir = s % 2 ? -1 : 1; // antiparallel
      const z = (s - (STRANDS - 1) / 2) * GAP;
      let prevC = -1;
      oIndex.push([]);
      hIndex.push([]);
      for (let r = 0; r < RES; r++) {
        const x = dir * (r - (RES - 1) / 2) * STEP;
        const pleat = r % 2 ? 0.16 : -0.16;
        const n = atoms.push({ el: 'N', pos: V(x - dir * 0.16, pleat, z), strand: s }) - 1;
        const ca = atoms.push({ el: 'C', pos: V(x, -pleat * 0.6, z), strand: s }) - 1;
        const c = atoms.push({ el: 'C', pos: V(x + dir * 0.16, pleat, z), strand: s }) - 1;
        // carbonyl O and amide H point sideways, alternating, toward the neighbouring strands
        const side = r % 2 ? 1 : -1;
        const o = atoms.push({ el: 'O', pos: V(x + dir * 0.16, pleat, z + side * 0.3), strand: s }) - 1;
        const h = atoms.push({ el: 'H', pos: V(x - dir * 0.16, pleat, z + side * 0.26), strand: s }) - 1;
        bonds.push([n, ca], [ca, c], [c, o], [n, h]);
        if (prevC >= 0) bonds.push([prevC, n]);
        prevC = c;
        // side chain: H for Gly, CH3 for Ala, CH2OH for Ser, pointing up/down alternately
        const res = seq[(r + s * 3) % seq.length];
        const up = r % 2 ? 1 : -1;
        if (res === 'G') {
          const hh = atoms.push({ el: 'H', pos: V(x, -pleat * 0.6 + up * 0.28, z), strand: s }) - 1;
          bonds.push([ca, hh]);
        } else {
          const cb = atoms.push({ el: 'M', pos: V(x, -pleat * 0.6 + up * 0.42, z), strand: s }) - 1;
          bonds.push([ca, cb]);
          if (res === 'S') {
            const og = atoms.push({ el: 'O', pos: V(x + 0.15, -pleat * 0.6 + up * 0.7, z), strand: s }) - 1;
            bonds.push([cb, og]);
          }
        }
        oIndex[s].push(o);
        hIndex[s].push(h);
      }
    }
    // hydrogen bonds between neighbouring strands: an O of one to the nearest H of the next
    for (let s = 0; s < STRANDS - 1; s++) {
      for (const o of oIndex[s]) {
        if (atoms[o].pos.z < (s - (STRANDS - 1) / 2) * GAP) continue;
        let best = -1;
        let bd = 1e9;
        for (const h of hIndex[s + 1]) {
          const d = atoms[o].pos.distanceTo(atoms[h].pos);
          if (d < bd) {
            bd = d;
            best = h;
          }
        }
        if (best >= 0 && bd < 0.75) hbonds.push([o, best]);
      }
    }
    const EL = {
      C: { r: 0.13, c: '#5b6470' },
      N: { r: 0.13, c: '#3c6dff' },
      O: { r: 0.13, c: '#ff3b3b' },
      H: { r: 0.075, c: '#f2f4f8' },
      M: { r: 0.15, c: '#7a8088' },
    } as const;
    const sphere = new THREE.SphereGeometry(1, 20, 14);
    const meshes: Record<string, THREE.InstancedMesh> = {};
    const lists: Record<string, number[]> = {};
    for (const el of Object.keys(EL) as (keyof typeof EL)[]) {
      lists[el] = atoms.map((a, i) => (a.el === el ? i : -1)).filter((i) => i >= 0);
      meshes[el] = new THREE.InstancedMesh(sphere, m.std(EL[el].c, { roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.15 }), lists[el].length);
      root.add(meshes[el]);
    }
    const bondGeo = new THREE.CylinderGeometry(0.035, 0.035, 1, 8);
    bondGeo.translate(0, 0.5, 0);
    const bondMesh = new THREE.InstancedMesh(bondGeo, m.std('#c9ced6', { roughness: 0.35 }), bonds.length);
    root.add(bondMesh);
    const hGeo = new THREE.CylinderGeometry(0.018, 0.018, 1, 6);
    hGeo.translate(0, 0.5, 0);
    const hMesh = new THREE.InstancedMesh(hGeo, m.glow('#7fe0ff', 3), hbonds.length);
    root.add(hMesh);
    // translucent ribbon arrows showing the strand directions
    const ribbonMat = new THREE.MeshBasicMaterial({ color: '#7fe0ff', transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    const ribbons: THREE.Mesh[] = [];
    for (let s = 0; s < STRANDS; s++) {
      const rb = new THREE.Mesh(new THREE.PlaneGeometry(RES * STEP, 0.5), ribbonMat);
      rb.rotation.x = -Math.PI / 2;
      rb.position.z = (s - (STRANDS - 1) / 2) * GAP;
      ribbons.push(rb);
      root.add(rb);
    }
    const dummy = new THREE.Object3D();
    const live = atoms.map((a) => a.pos.clone());
    const up = V(0, 1, 0);
    const dir = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const placeBond = (mesh: THREE.InstancedMesh, i: number, a: THREE.Vector3, b: THREE.Vector3, vis: number) => {
      dir.subVectors(b, a);
      const len = dir.length();
      q.setFromUnitVectors(up, dir.normalize());
      dummy.position.copy(a);
      dummy.quaternion.copy(q);
      dummy.scale.set(vis, len * vis + 1e-4, vis);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    };
    root.rotation.x = 0.25;
    return {
      root,
      update(p, time) {
        // strands drift in from far apart and snap into the sheet with a springy settle
        for (let i = 0; i < atoms.length; i++) {
          const a = atoms[i];
          const k = elasticOut(seg(p, 0.08 + a.strand * 0.07, 0.5 + a.strand * 0.07));
          const off = (a.strand - (STRANDS - 1) / 2) * 1.6 * (1 - k);
          const wob = 0.03 * Math.sin(time * 2.4 + i * 0.7);
          live[i].set(a.pos.x + (a.strand % 2 ? 1 : -1) * (1 - k) * 2, a.pos.y + wob + Math.sin(a.pos.x + time) * 0.05 * (1 - k), a.pos.z + off);
        }
        for (const el of Object.keys(lists)) {
          const list = lists[el];
          const r = EL[el as keyof typeof EL].r;
          for (let j = 0; j < list.length; j++) {
            dummy.position.copy(live[list[j]]);
            dummy.quaternion.identity();
            dummy.scale.setScalar(r);
            dummy.updateMatrix();
            meshes[el].setMatrixAt(j, dummy.matrix);
          }
          meshes[el].instanceMatrix.needsUpdate = true;
        }
        bonds.forEach(([a, b], i) => placeBond(bondMesh, i, live[a], live[b], 1));
        bondMesh.instanceMatrix.needsUpdate = true;
        hbonds.forEach(([a, b], i) => {
          const s = atoms[a].strand;
          const lit = smooth(seg(p, 0.5 + s * 0.08, 0.62 + s * 0.08));
          const pulse = 1 + 0.25 * Math.sin(time * 5 + i);
          placeBond(hMesh, i, live[a], live[b], lit * pulse);
        });
        hMesh.instanceMatrix.needsUpdate = true;
        ribbons.forEach((rb, s) => {
          const k = elasticOut(seg(p, 0.08 + s * 0.07, 0.5 + s * 0.07));
          rb.position.z = (s - (STRANDS - 1) / 2) * (GAP + 1.6 * (1 - k));
        });
        ribbonMat.opacity = 0.08 + 0.1 * smooth(seg(p, 0.6, 0.8));
        root.rotation.y = Math.sin(time * 0.25) * 0.25;
      },
    };
  },
};

/* ============================================ PUPA ============================================== */
const pupa: StageDef = {
  id: 'pupa',
  short: 'Pupa',
  kicker: 'Metamorphosis',
  title: 'The Sleeper Inside',
  caption: 'Sealed in its cocoon, the caterpillar sheds its skin and becomes a pupa. Over about two weeks its body is rebuilt into a moth.',
  facts: ['Pupal stage lasts about 10–14 days', 'Fresh pupae are pale and darken with age', 'Breathes through spiracles along its sides'],
  scale: '≈ 2 cm pupa',
  duration: 10,
  palette: pal({ sky: ['#0f0905', '#24150a', '#050302'], halo: '#a0581e', accent: '#ffb35a', key: ['#ffe7c8', 3], rim: ['#ffa060', 2.6], bloom: 0.6 }),
  shot: { target: [0, 0.05, 0], targetEnd: [0, 0, 0], dist: [4.6, 3.6], yaw: [120, 30], pitch: [8, 18], fov: [32, 30], roll: [-8, 4] },
  build({ m }) {
    const root = new THREE.Group();
    // reverse time: the pupa fades from mature brown back to fresh cream
    const wave = makeWave('#f2dcb0', [0, -1, 0]);
    wave.uWaveMix.value = 1;
    const body = buildPupa(m, wave);
    body.scale.setScalar(2.6);
    const holder = new THREE.Group();
    holder.add(body);
    holder.rotation.z = 0.5;
    root.add(holder);
    // the shed larval skin, crumpled at the tail
    const skin = new THREE.Mesh(
      new THREE.TorusKnotGeometry(0.12, 0.06, 64, 8, 2, 5),
      m.std('#6b5a3c', { roughness: 0.85 }),
    );
    skin.position.set(0.75, -1.05, 0);
    skin.scale.set(1.4, 0.7, 1);
    root.add(skin);
    // a faint shell of cocoon filaments around
    const cage = new THREE.Group();
    const cmat = new THREE.MeshBasicMaterial({ color: '#f4e2b8', transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false });
    const cr = rng(8);
    for (let i = 0; i < 18; i++) {
      cage.add(new THREE.Mesh(tube(figure8(V(0, 0, 0), 1.2, 1.9, 1.2, cr() * 6.28, (cr() - 0.5) * 1.2, 48), 0.004, 120, 3, true), cmat));
    }
    cage.rotation.z = 0.5;
    root.add(cage);
    const heart = glowDisc('#ffb35a', 0.6, 0.0, true);
    heart.rotation.x = 0;
    heart.position.z = 0.6;
    root.add(heart);
    const pool = glowDisc('#ffb35a', 2, 0.2, true);
    pool.position.y = -1.4;
    root.add(pool);
    return {
      root,
      update(p, time) {
        wave.uWaveFront.value = lerp(-1.6, 1.6, smoother(seg(p, 0.15, 0.85)));
        // pupae wriggle their abdomen when disturbed
        const w = kick(seg(p, 0.3, 0.6)) + kick(seg(p, 0.65, 0.9)) * 0.6;
        body.rotation.z = w * 0.35 + Math.sin(time * 0.9) * 0.03;
        body.rotation.y = Math.sin(time * 0.5) * 0.3;
        holder.position.y = Math.sin(time * 1.1) * 0.03;
        cage.rotation.y = -time * 0.05;
        const beat = Math.pow(Math.max(0, Math.sin(time * 4)), 8);
        (heart.material as THREE.MeshBasicMaterial).opacity = 0.12 * beat * smooth(seg(p, 0.1, 0.3));
        skin.visible = p > 0.05;
        skin.scale.setScalar(elasticOut(seg(p, 0.05, 0.4)));
        skin.scale.x *= 1.4;
        skin.scale.y *= 0.7;
      },
    };
  },
};

export const COCOON_STAGES: StageDef[] = [cocoon, bave, fibroin, pupa];
export { figure8 };
