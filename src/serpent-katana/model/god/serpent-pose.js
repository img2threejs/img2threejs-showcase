// The spine drive. The body is one texture: NS rows sampled along the path every frame. The vertex
// shaders read the rows with texelFetch and place the skin, the scales, the plates and the spines.
import * as THREE from 'three';
import { V, clamp, lerp, ss, TAU } from '../lib/math.js';
import { U, SPINE_N } from '../mats.js';
import { U0, NS, DU } from './mats-spine.js';
import { radius, hoodAt } from './serpent-form.js';
import { FANG_TIP } from '../spirit/head.js';

export function createSpineDrive({ head, headPivot, uni, data, tex }) {
  // Scratch vectors, shared by every sample of the frame.
  const P = V(), T = V(), B = V(), Sd = V(), hp = V(), hT = V(), hB = V(), hf = V(), Q = V();
  const q = new THREE.Quaternion(), qPath = new THREE.Quaternion(), qLook = new THREE.Quaternion(), m4 = new THREE.Matrix4(), UP = V(0, 1, 0);
  const PP = new Float32Array(NS * 3);
  const TT = new Float32Array(NS * 3);
  let st = null;

  // An orthonormal frame from a forward and an up direction.
  const basis = (fwd, up, out) => {
    const x = fwd.clone().normalize();
    const y = up.clone().addScaledVector(x, -up.dot(x)).normalize();
    const z = V().crossVectors(x, y);
    return out.setFromRotationMatrix(m4.makeBasis(x, y, z));
  };

  // A point u cm behind the head, with its tangent and back. The head's own look and the coil bend it.
  function spine(u, pos, tan, back) {
    st.path.at(st.head - u, pos, tan, back);  // where the head has been
    if (st.lookK > 0 && u < 18) {
      const w = 1 - ss(0, 18, u);
      pos.addScaledVector(Q.copy(hp).addScaledVector(hf, -u).sub(pos), w * w);
      tan?.lerp(hf, w * w).normalize();
    }
    if (tan) {
      const lat = Sd.crossVectors(tan, back).normalize();  // sideways
      if (st.coil > 0) {
        const L = st.coilLen, win = ss(0, L * .22, u) * (1 - ss(L * .8, L * 1.15, u));
        pos.addScaledVector(lat, st.coil * win * Math.sin(u / L * TAU * 1.12));
      }
      const wave = (st.wave ?? 0) * Math.sin(u / 27 * TAU - (st.wavePhase ?? 0))
        * ss(5, 24, u) * (1 - ss(110, 170, u));
      const sway = Math.sin(st.time * 2.1 - u * .11)
        * (st.sway ?? .3) * ss(3, 30, u);
      const lash = (st.lash ?? 0) * Math.sin(st.time * 9 - u * .12)
        * ss(132, 185, u);
      pos.addScaledVector(lat, wave + sway + lash);  // all sideways
    }
    return pos;
  }

  // How much of the body has come out of the steel at distance u behind the head.
  const vis = u => {
    const d = st.head - u;
    return ss(st.in0, st.in0 + 9, d) * (st.out1 === undefined ? 1 : 1 - ss(st.out1 - 5, st.out1, d));
  };

  // The head: at the end of the path, swaying, turned towards what it watches, pitched on top.
  function headPose(s, pos, quat) {
    s.path.at(s.head, pos, hT, hB);
    const sway = Math.sin(s.time * 2.1) * (s.sway ?? .3) * .4;
    pos.add(Sd.crossVectors(hT, hB).normalize().multiplyScalar(sway));
    basis(hT, hB, qPath);
    if (s.look && s.lookK > 0) {
      basis(s.look, UP, qLook);
      quat.copy(qPath).slerp(qLook, s.lookK);
    } else quat.copy(qPath);
    if (s.pitch)
      quat.multiply(qLook.setFromAxisAngle(V(0, 0, 1), s.pitch));
    return pos;
  }

  // CPU twin of the texture lookup, for the camera and for the steel that mirrors the body.
  const at = u => {
    const x = clamp((u - U0) / DU, 0, NS - 1.001), i = Math.floor(x) * 4, f = x - Math.floor(x);
    const g = (row, c) => lerp(data[row * NS * 4 + i + c], data[row * NS * 4 + i + 4 + c], f);
    return {
      u, P: V(g(0, 0), g(0, 1), g(0, 2)),
      T: V(g(1, 0), g(1, 1), g(1, 2)).normalize(),
      B: V(g(2, 0), g(2, 1), g(2, 2)).normalize(),
      vis: g(0, 3), r: g(1, 3), hood: g(2, 3),
      kx: g(3, 0), ky: g(3, 1), kz: g(3, 2), kw: g(3, 3),
    };
  };

  function update(state) {
    st = {
      in0: -1e9, lookK: 0, coil: 0, coilLen: 34, ...state,
    };
    const t = st.time;
    const breath = Math.sin(t * 1.7), rage = st.rage ?? .5;
    uni.uRage.value = (st.mark ?? 1)
      * (.55 + .2 * breath + 1.1 * rage) * (st.intensity ?? 1);
    uni.uThroat.value = (st.throat ?? 0) * (.85 + .25 * Math.sin(t * 9));
    uni.uEye.value = (st.eyeGlow ?? 1) * (.94 + .06 * Math.sin(t * 5.3));
    uni.uSlit.value = st.slit ?? .5;
    uni.uFang.value = st.fang ?? 0;
    uni.uGape.value = st.gape ?? 0;
    headPose(st, hp, q);
    hf.set(1, 0, 0).applyQuaternion(q);
    headPivot.position.copy(hp);
    headPivot.quaternion.copy(q);
    const hv = vis(0);
    headPivot.visible = hv > .02;
    headPivot.scale.setScalar(.35 + .65 * Math.sqrt(hv));
    uni.uForm.value = Math.min(1, hv * 1.06);
    head.pose({
      gape: st.gape ?? 0, fang: st.fang ?? 0,
      tongueOut: st.tongue ?? 0, time: t,
    });

    const flare = st.flare ?? .3;
    const rattle = st.rattle ?? flare * .6;
    const W4 = NS * 4;
    for (let i = 0; i < NS; i++) {
      const u = U0 + i * DU;
      spine(u, P, T, B);
      const v = vis(u), k = i * 4;
      PP[i * 3] = P.x; PP[i * 3 + 1] = P.y; PP[i * 3 + 2] = P.z;
      B.addScaledVector(T, -B.dot(T)).normalize();
      let r = radius(u) * Math.sqrt(v);
      const swell = 1 + .022 * breath * ss(12, 34, u) * (1 - ss(80, 110, u));
      const throat = (st.throat ?? 0) * .1 * Math.exp(-(((u - 5) / 3.4) ** 2));
      const pulse = (st.swell ?? 0) * .05 * Math.sin(u * .33 - t * 6);
      r *= swell + throat + pulse;
      data[k] = P.x; data[k + 1] = P.y;
      data[k + 2] = P.z; data[k + 3] = v;
      data[W4 + k + 3] = Math.max(r, .004);
      data[2 * W4 + k] = B.x; data[2 * W4 + k + 1] = B.y;
      data[2 * W4 + k + 2] = B.z;
      data[2 * W4 + k + 3] = hoodAt(u, flare) * v;
      data[3 * W4 + k + 2] = .035 * Math.sin(u * .52 - t * 4.3)
        + .06 * (st.coil / 4.4) * ss(2, 10, u) * (1 - ss(34, 50, u));
      data[3 * W4 + k + 3] = rattle * (1 - .4 * ss(60, 130, u));
    }
    // Tangent and curvature from the finished curve, so the skin and the scales
    // follow every wave of it.
    for (let i = 0; i < NS; i++) {
      const a = Math.max(0, i - 2) * 3, b = Math.min(NS - 1, i + 2) * 3;
      let x = PP[a] - PP[b], y = PP[a + 1] - PP[b + 1], z = PP[a + 2] - PP[b + 2];
      const l = Math.hypot(x, y, z) || 1;
      TT[i * 3] = x / l; TT[i * 3 + 1] = y / l; TT[i * 3 + 2] = z / l;
      data.set([x / l, y / l, z / l], W4 + i * 4);
    }
    for (let i = 0; i < NS; i++) {
      const a = Math.max(0, i - 4) * 3;
      const b = Math.min(NS - 1, i + 4) * 3;
      const k = i * 4;
      const c = 1 / (Math.min(NS - 1, i + 4) - Math.max(0, i - 4)) / DU;
      T.set(TT[i * 3], TT[i * 3 + 1], TT[i * 3 + 2]);
      B.set(data[2 * W4 + k], data[2 * W4 + k + 1], data[2 * W4 + k + 2]);
      B.addScaledVector(T, -B.dot(T)).normalize();
      Sd.crossVectors(T, B);
      data[2 * W4 + k] = B.x; data[2 * W4 + k + 1] = B.y;
      data[2 * W4 + k + 2] = B.z;
      // A forward tangent turning towards a side means that side is the inside of the bend.
      P.set(TT[a] - TT[b], TT[a + 1] - TT[b + 1], TT[a + 2] - TT[b + 2]).multiplyScalar(c);
      data[3 * W4 + k] = P.dot(Sd);
      data[3 * W4 + k + 1] = P.dot(B);
    }
    tex.needsUpdate = true;
  }

  return {
    update, at, vis: u => vis(u),
    // Body samples in view space, so the steel mirrors the serpent's light.
    light(matrixWorld, viewMatrix, strength) {  // view-space samples
      for (let i = 0; i < SPINE_N; i++) {
        const u = i === 0 ? -6 : (i - 1) / (SPINE_N - 2) * 132;
        if (u < 0) P.copy(hp).addScaledVector(hf, -u);
        else spine(u, P, T, B);
        P.applyMatrix4(matrixWorld).applyMatrix4(viewMatrix);
        const w = strength * vis(Math.max(0, u)) * (1 - ss(70, 135, Math.max(0, u)));
        U.uSpine.value[i].set(P.x, P.y, P.z, w);
      }
    },
    // World positions of the eyes and fang tips, for the lamps and the arcs.
    eyeWorld: i => {
      const e = head.eyes[i];
      const out = V(0, 0, 1).applyQuaternion(e.getWorldQuaternion(new THREE.Quaternion()));
      return e.getWorldPosition(V()).addScaledVector(out, .9);
    },
    fangWorld: i => head.fangs[i].localToWorld(FANG_TIP.clone()),  // tip
    spine: (u, p) => spine(u, p, T, B),
    headInfo: () => ({ pos: hp.clone(), quat: q.clone(), fwd: hf.clone() }),
    get state() { return st; },
  };
}
