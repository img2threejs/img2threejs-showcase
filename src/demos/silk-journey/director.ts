import * as THREE from 'three';
import type { Engine } from './engine';
import { elasticOut, lerp, makeFx, materialKit, seg, smooth, smoother, type StageFx } from './kit';
import type { Shot, StageDef, StageInstance } from './types';

/** Seconds two neighbouring stages overlap while one dissolves and the next assembles. */
export const TRANSITION = 2.4;
/** Title card before the first stage settles. */
export const INTRO = 3.2;
export const OUTRO = 4.5;

interface Live {
  def: StageDef;
  inst: StageInstance;
  fx: StageFx;
  start: number;
  end: number;
  pops: { obj: THREE.Object3D; base: THREE.Vector3; delay: number }[];
  fades: { mat: THREE.Material & { opacity: number }; base: number }[];
  attached: boolean;
}

interface Pose {
  target: THREE.Vector3;
  dist: number;
  yaw: number;
  pitch: number;
  fov: number;
  roll: number;
}

const DEG = Math.PI / 180;

function shotPose(shot: Shot, p: number, out: Pose): Pose {
  // never let the camera fully stop: half linear drift, half eased glide, over a range a bit wider
  // than the stage so it is still moving while the neighbour transitions overlap
  const u = Math.min(1.25, Math.max(-0.25, p));
  const k = 0.45 * u + 0.55 * smooth(Math.min(1, Math.max(0, u)));
  const [tx, ty, tz] = shot.target;
  const te = shot.targetEnd ?? shot.target;
  out.target.set(lerp(tx, te[0], k), lerp(ty, te[1], k), lerp(tz, te[2], k));
  out.dist = Math.exp(lerp(Math.log(shot.dist[0]), Math.log(shot.dist[1]), k));
  out.yaw = lerp(shot.yaw[0], shot.yaw[1], k);
  out.pitch = lerp(shot.pitch[0], shot.pitch[1], k);
  out.fov = shot.fov ? lerp(shot.fov[0], shot.fov[1], k) : 34;
  out.roll = shot.roll ? lerp(shot.roll[0], shot.roll[1], k) : 0;
  return out;
}

const newPose = (): Pose => ({ target: new THREE.Vector3(), dist: 5, yaw: 0, pitch: 10, fov: 34, roll: 0 });

export interface Director {
  stages: StageDef[];
  starts: number[];
  duration: number;
  /** Index of the stage that owns time t (the incoming one once a transition passes its midpoint). */
  indexAt(t: number): number;
  update(t: number, dt: number): void;
  prewarm(): void;
  /** Pointer parallax in [-1, 1], eased by the caller. */
  parallax: { x: number; y: number };
  setFilmOffset(v: number): void;
}

export async function createDirector(engine: Engine, defs: StageDef[], onBuilt?: (i: number) => void): Promise<Director> {
  const starts: number[] = [];
  let acc = INTRO;
  for (const d of defs) {
    starts.push(acc);
    acc += d.duration;
  }
  const duration = acc + OUTRO;

  const lives: Live[] = [];
  for (let i = 0; i < defs.length; i++) {
    const def = defs[i];
    const fx = makeFx(def.palette.accent);
    const m = materialKit(fx);
    const inst = def.build({ fx, m, scene: engine.scene });
    const pops = (inst.root.userData.noPop ? [] : inst.root.children).map((obj, j) => ({
      obj,
      base: obj.scale.clone(),
      delay: j * 0.09,
    }));
    const fades: Live['fades'] = [];
    inst.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.material) return;
      for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (!mat.userData.fx && mat.transparent && !mat.userData.ownOpacity) {
          fades.push({ mat: mat as THREE.Material & { opacity: number }, base: (mat as THREE.Material & { opacity: number }).opacity });
        }
      }
    });
    onBuilt?.(i);
    lives.push({ def, inst, fx, start: starts[i], end: starts[i] + def.duration, pops, fades, attached: false });
    await new Promise((r) => setTimeout(r, 0));
  }
  const parallax = { x: 0, y: 0 };
  let filmOffset = -4.2;

  const poseA = newPose();
  const poseB = newPose();
  const pose = newPose();
  const cam = engine.camera;
  const tmp = new THREE.Vector3();

  function attach(l: Live, on: boolean) {
    if (on === l.attached) return;
    l.attached = on;
    if (on) engine.scene.add(l.inst.root);
    else engine.scene.remove(l.inst.root);
  }

  function stageP(l: Live, t: number) {
    return (t - l.start) / l.def.duration;
  }

  function indexAt(t: number) {
    for (let i = defs.length - 1; i >= 0; i--) if (t >= starts[i] - 0.0001) return i;
    return 0;
  }

  return {
    stages: defs,
    starts,
    duration,
    indexAt,
    parallax,
    setFilmOffset(v) {
      filmOffset = v;
    },
    prewarm() {
      for (const l of lives) {
        attach(l, true);
        engine.renderer.compile(engine.scene, cam);
        attach(l, false);
      }
    },
    update(t, dt) {
      const half = TRANSITION / 2;
      let cur = indexAt(t);
      // the outgoing stage stays alive for the first half of the overlap after its end
      let prev = -1;
      let next = -1;
      if (cur > 0 && t < starts[cur] + half) prev = cur - 1;
      if (cur < defs.length - 1 && t > lives[cur].end - half) next = cur + 1;

      for (let i = 0; i < lives.length; i++) attach(lives[i], i === cur || i === prev || i === next);

      // --- per-stage visibility: dissolve out / assemble in -----------------------------------
      for (const i of [prev, cur, next]) {
        if (i < 0) continue;
        const l = lives[i];
        const inT = i === 0 ? INTRO * 0.25 : l.start - half; // assembling begins
        const outT = i === defs.length - 1 ? l.end + OUTRO * 0.55 : l.end - half * 0.35; // dissolving begins
        const assemble = i === 0 ? smoother(seg(t, inT, inT + 2.2)) : smoother(seg(t, inT + half * 0.45, l.start + half * 0.9));
        const gone = smoother(seg(t, outT, outT + (i === defs.length - 1 ? 2.4 : half * 1.25)));
        const dissolve = Math.max(1 - assemble, gone);
        l.fx.uDissolve.value = dissolve;
        for (const f of l.fades) f.mat.opacity = f.base * (1 - dissolve);
        // bouncy assembly: each top-level assembly springs in with a stagger
        const popStart = i === 0 ? INTRO * 0.3 : l.start - half * 0.55;
        for (const pp of l.pops) {
          const k = elasticOut(seg(t, popStart + pp.delay, popStart + pp.delay + 1.25));
          const s = Math.max(0.0001, 0.35 + 0.65 * k);
          pp.obj.scale.copy(pp.base).multiplyScalar(s);
        }
        // the outgoing subject swells slightly as it burns away
        const exitScale = 1 + 0.12 * smooth(gone);
        l.inst.root.scale.setScalar(exitScale);
        l.inst.update(stageP(l, t), t, dt);
      }

      // --- camera -----------------------------------------------------------------------------
      const lc = lives[cur];
      let blend = 0;
      let whoosh = 0;
      let flash = 0;
      let paletteFrom = lc.def.palette;
      let paletteTo = lc.def.palette;
      let paletteT = 0;
      if (prev >= 0 || next >= 0) {
        const a = prev >= 0 ? lives[prev] : lc;
        const b = prev >= 0 ? lc : lives[next];
        const boundary = b.start;
        const u = seg(t, boundary - half, boundary + half);
        blend = smoother(u);
        shotPose(a.def.shot, stageP(a, t), poseA);
        shotPose(b.def.shot, stageP(b, t), poseB);
        pose.target.lerpVectors(poseA.target, poseB.target, blend);
        pose.dist = Math.exp(lerp(Math.log(poseA.dist), Math.log(poseB.dist), blend));
        let dy = poseB.yaw - poseA.yaw;
        while (dy > 180) dy -= 360;
        while (dy < -180) dy += 360;
        pose.yaw = poseA.yaw + dy * blend;
        pose.pitch = lerp(poseA.pitch, poseB.pitch, blend);
        pose.fov = lerp(poseA.fov, poseB.fov, blend);
        pose.roll = lerp(poseA.roll, poseB.roll, blend);
        const arc = Math.sin(u * Math.PI);
        // dive through the subject: dolly in, punch the lens, bank a little
        pose.dist *= 1 - 0.38 * arc;
        pose.fov += 9 * arc;
        pose.roll += 5 * arc * (b.start % 2 > 1 ? 1 : -1);
        pose.pitch += 6 * arc;
        whoosh = arc;
        flash = 0.16 * Math.exp(-Math.pow((t - boundary) / 0.16, 2));
        paletteFrom = a.def.palette;
        paletteTo = b.def.palette;
        paletteT = blend;
      } else {
        shotPose(lc.def.shot, stageP(lc, t), pose);
      }
      if (t < INTRO) {
        // open on a slow push-in from far away
        const k = smoother(seg(t, 0, INTRO + lc.def.duration * 0.15));
        pose.dist *= lerp(2.6, 1, k);
        pose.pitch += lerp(14, 0, k);
      }
      if (t > lives[lives.length - 1].end) {
        const k = smoother(seg(t, lives[lives.length - 1].end, duration));
        pose.dist *= lerp(1, 2.4, k);
        pose.pitch += 10 * k;
      }
      const yaw = (pose.yaw + parallax.x * 7) * DEG;
      const pitch = (pose.pitch + parallax.y * 4) * DEG;
      tmp.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(pose.dist);
      cam.position.copy(pose.target).add(tmp);
      cam.up.set(0, 1, 0);
      cam.lookAt(pose.target);
      cam.rotateZ(pose.roll * DEG);
      cam.fov = pose.fov;
      // compose the subject right of centre, leaving the left third for the captions
      cam.filmOffset = filmOffset;
      cam.near = Math.max(0.005, pose.dist * 0.01);
      cam.far = 400;
      cam.updateProjectionMatrix();

      engine.applyPalette(paletteFrom, paletteTo, paletteT);
      engine.grade.uniforms.uFlash.value = flash;
      engine.tick(t, dt, whoosh, cam);
      void blend;
    },
  };
}
