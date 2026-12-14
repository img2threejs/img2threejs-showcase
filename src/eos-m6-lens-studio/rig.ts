import { disposeBoundsTree } from 'three-mesh-bvh';
import * as T from 'three';
import { doorPivot } from './sole';
import { micHinge, hdmiHinge } from './mechanisms';
import { shoeInset } from './accessory-shoe';
import { flashPivot, flashX, lowerLink, unfoldFlash } from './flash-profile';
import type { Component } from './archive';
import type { StudioLight } from './light';
import {
  type Lens,
  type Part,
  type Joint,
  type Assembly,
  type Point,
  optics,
  clamp,
  smooth,
  mix,
  ease,
  between,
  keys,
  modePivot,
  evPivot,
  hinge,
  DEG,
} from './parts';

export const neutralPose = () => ({
  yaw: -56,
  pitch: 19,
  roll: 0,
  zoom: 1,
  panX: 0,
  panY: 0,
  mount: 0,
  handoff: 0,
  withdraw: 0,
  finder: 1,
  hood: 0,
  mode: 0,
  ev: 0,
  press: 0,
  dioptre: 0,
  door: 0,
  latch: 0,
  cell: 0,
  card: 0,
  audio: 0,
  remote: 0,
  flash: 0,
  power: 1,
  wheel: 0,
  keypad: -1,
  stroke: 0,
  af: 1,
  limiter: 0,
  lock: 0,
  iris: 0,
  release: 0,
  readout: -1,
  playback: 0,
  curtain: 0,
  tilt: 0,
  focus: 0.38,
  focal: 15,
  split: 0,
  opacity: 1,
  detail: 0,
  service: 0,
  access: 0,
  ef: 0,
  gate: 0,
});
export type Pose = ReturnType<typeof neutralPose>;
export const axis = (l: Lens, s: Pose) => {
  const slide = ease(between(s.mount, 0, 0.74));
  const turn = ease(between(s.mount, 0.63, 1));
  const space = optics[l].gap * (1 - slide) + s.withdraw;
  return {
    space,
    turn,
    angle: (1 - turn) * 0.682,
    extension: l === 'kit' ? -15.23 * clamp((s.focal - 15) / 30) : 0,
  };
};
export const allJointOffsets: Partial<Record<Joint, number>> = {
  sensor: 40,
  socket: 72,
  adapter: 107,
  lensKey: 107,
  release: 72,
  releaseRing: 72,
  afSwitch: 137,
  limiter: 137,
  tail: 137,
  ring: 174,
  window: 206,
  barrel: 206,
  front: 272,
  glass: 311,
  core: 249,
  hood: 339,
};
function explode(assembly: Assembly, j: Joint) {
  if (assembly === 'macro' || assembly === 'camera') return allJointOffsets[j] ?? 0;
  const native: Partial<Record<Joint, number>> = {
    barrel: 105,
    zoom: 128,
    zoomLock: 128,
    ring: 151,
    crown: 172,
    core: 197,
    front: 221,
    glass: 249,
    hood: 272,
  };
  return native[j] ?? 0;
}
const origin = new T.Vector3();
function pivot(mesh: T.Object3D, p: Point, angle: number, axis: 'x' | 'y' | 'z') {
  mesh.rotation[axis] = angle;
  origin.set(...p);
  mesh.position.add(origin).sub(origin.applyQuaternion(mesh.quaternion));
}
/** The metal, glass and leather shader is expensive inside nested lens tubes.
 * Resolve visibility first, sharing the original buffers and clipping uniforms.
 * The depth pass follows its parent through every pivot and is never picked. */
export function installDepthPass(mesh: Component['mesh']) {
  const finish = mesh.material;
  const depth = new T.ShaderMaterial({
    vertexShader: finish.vertexShader,
    fragmentShader: finish.fragmentShader,
    defines: { ...finish.defines, EOS_DEPTH_ONLY: 1 },
    uniforms: finish.uniforms,
    side: finish.side,
    colorWrite: false,
  });
  const mask = new T.Mesh(mesh.geometry, depth);
  mask.frustumCulled = mesh.frustumCulled;
  mask.name = 'Depth · ' + mesh.name;
  mask.renderOrder = -1;
  finish.depthFunc = T.EqualDepth;
  finish.depthWrite = false;
  mesh.add(mask);
  return depth;
}

/** Positions are evaluated from scratch. A cancelled motion cannot accumulate a
 * second tilt, a second adapter, or a fractional angular error on the lens. */
export class Rig {
  readonly scene = new T.Scene();
  readonly cast = new T.Raycaster();
  readonly active: T.Mesh[] = [];
  private readonly depths: T.ShaderMaterial[] = [];
  lens: Lens = 'macro';
  pose = neutralPose();
  distance = 0;
  constructor(
    readonly components: Component[],
    readonly lighting: Pick<StudioLight, 'context' | 'dispose'>,
  ) {
    this.cast.firstHitOnly = true;
    for (const { mesh } of components) {
      this.depths.push(installDepthPass(mesh));
      this.scene.add(mesh);
    }
  }
  dispose() {
    for (const depth of this.depths) depth.dispose();
    this.depths.length = 0;
    // The finish and depth passes share the same vertex buffers.
    for (const { mesh } of this.components) {
      mesh.clear();
      if (mesh.geometry.boundsTree) disposeBoundsTree.call(mesh.geometry);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.active.length = 0;
    this.scene.clear();
    this.lighting.dispose();
  }
  piece(j: Joint) {
    return this.components.find(
      (c) => c.joint === j && (c.assembly === 'camera' || c.assembly === this.lens),
    )!;
  }
  arrange(lens: Lens, p: Pose) {
    this.pose = p;
    this.lens = lens;
    const transform = axis(lens, p);
    this.distance = transform.space;
    this.active.length = 0;
    this.lighting.context.value.set(p.finder, this.distance, p.hood, p.focus);
    for (const c of this.components) {
      const { mesh, joint: j, assembly: a } = c;
      const body = a === 'camera',
        s = p.split;
      mesh.visible = body || a === lens;
      if (!mesh.visible) continue;
      mesh.position.set(0, 0, 0);
      mesh.rotation.set(0, 0, 0);
      let visibility = body ? 1 : 1 - p.handoff;
      const extension = explode(a, j) * s;
      const push = keys[p.keypad] === j ? p.stroke : 0;
      if (body) {
        switch (j) {
          case 'door':
          case 'latch': {
            // Unlock first. On the return journey re-seat the pack and card
            // before either hinge or catch is allowed to move.
            const open = Math.max(p.door, p.cell > 0 || p.card > 0 ? 1 : 0);
            const lifted = ease(between(open, 0.31, 1));
            const travel = Math.max(p.latch, ease(between(open, 0, 0.22)));
            pivot(mesh, [...doorPivot], lifted * 103 * DEG, 'z');
            mesh.translateX(
              -0.86 * ease(between(open, 0.18, 0.31)) * (1 - lifted) - (j === 'latch' ? travel * 2.64 : 0),
            );
            mesh.position.y -= s * 18;
            break;
          }
          case 'sole':
          case 'bay':
            mesh.position.y -= s * 9;
            break;
          case 'cell':
            mesh.position.y -= 49.6 * ease(between(p.cell, 0.1, 1)) + s * 23;
            break;
          case 'card':
            mesh.position.y -= 36.46 * p.card + s * 31;
            break;
          case 'catch':
            mesh.position.set(1.86 * ease(between(p.cell, 0, 0.105)), -s * 9, 0);
            break;
          case 'audioCap':
            pivot(mesh, micHinge, 109 * DEG * p.audio, 'y');
            mesh.position.x += s * 16;
            break;
          case 'remoteCap':
            pivot(mesh, hdmiHinge, -113 * DEG * p.remote, 'y');
            mesh.position.x -= s * 16;
            break;
          case 'wifi':
            mesh.position.x += 0.74 * push;
            break;
          case 'flashKey':
            mesh.position.z = 1.82 * Math.max(push, Math.sin(Math.PI * ease(between(p.flash, 0, 0.42))));
            break;
          case 'flashLeg':
          case 'flashArm':
          case 'flashHead': {
            const q = unfoldFlash(p.flash);
            if (j === 'flashLeg') pivot(mesh, flashPivot, -q.lower, 'x');
            if (j === 'flashArm') {
              const [x, y, z] = flashPivot;
              pivot(mesh, [x, y, z + lowerLink], q.upper, 'x');
              mesh.position.y += q.elbowY;
              mesh.position.z += q.elbowZ;
            }
            if (j === 'flashHead') mesh.position.set(0, q.rise, q.reach);
            mesh.position.y += s * (j === 'flashHead' ? 22 : 10);
            break;
          }
          case 'flashBase':
            mesh.position.y += s * 5.2;
            break;
          case 'power':
            mesh.position.set(4.89 * p.power, 7 * s, 0);
            break;
          case 'function':
            mesh.position.y = 8 * s - 0.73 * push;
            break;
          case 'release':
            mesh.position.z = -1.46 * Math.max(push, p.release);
            break;
          case 'curtain':
            mesh.position.set(0, -21.11 * p.curtain, -s * 9);
            break;
          case 'board':
            mesh.position.set(0, 0, -s * 33);
            break;
          case 'dioptre':
          case 'eject':
          case 'finder': {
            const amount = 1 - p.finder;
            if (j === 'dioptre') pivot(mesh, [-0.205, 54.059, 0], p.dioptre * DEG, 'z');
            if (j === 'eject')
              mesh.position.x = -0.79 * Math.max(push, Math.sin(Math.PI * ease(between(amount, 0, 0.65))));
            mesh.position.z = -27 * ease(between(amount, 0, 0.6));
            mesh.position.y = 18 * ease(between(amount, 0.46, 1)) + 31 * s - shoeInset;
            visibility *= 1 - smooth(between(amount, 0.61, 1));
            break;
          }
          case 'mode':
            pivot(mesh, modePivot, p.mode * DEG, 'y');
            mesh.position.y = 13 * s;
            break;
          case 'ev':
            pivot(mesh, evPivot, p.ev * DEG, 'y');
            mesh.position.y = 11 * s;
            break;
          case 'shutter':
            mesh.position.set(-0.024 * p.press, 13 * s - 0.96 * p.press, -0.45 * p.press);
            break;
          case 'shutterRing':
            mesh.position.y = 8 * s;
            break;
          case 'grip':
            mesh.position.set(-20 * s, 0, 23 * s);
            break;
          case 'shoe':
            mesh.position.y = 7 * s - shoeInset;
            break;
          case 'screen':
            pivot(mesh, hinge, p.tilt * DEG, 'x');
            mesh.position.z -= s * 43 + 0.85 * ease(between(p.tilt, 0, 17));
            break;
          case 'wheel':
            pivot(mesh, [-43.09, -10.21, 0], -p.wheel * DEG, 'z');
            mesh.position.z += 0.43 * push - 16 * s;
            break;
          case 'menu':
          case 'info':
          case 'play':
          case 'set':
          case 'record':
          case 'ae':
          case 'af':
          case 'buttons':
            mesh.position.z += (0.48 + (j === 'ae' || j === 'af' ? 0.21 : 0)) * push - s * 16;
            break;
          case 'deck':
            mesh.position.y = 5.2 * s;
            break;
        }
        if (j === 'rearPlate' || j === 'screen' || c.part === 'controls') {
          mesh.position.x -= 114 * p.access;
          mesh.position.z -= 51 * p.access;
        }
        if (j === 'board') {
          mesh.position.x += 37 * p.access;
          mesh.position.z -= 59 * p.access;
        }
        mesh.position.z += extension;
      } else {
        mesh.position.z = transform.space + extension;
        mesh.rotation.z = transform.angle;
        if (a === 'macro' && j !== 'adapter' && j !== 'lensKey') {
          mesh.position.z += 77 * ease(between(p.ef, 0.29, 1));
          mesh.rotation.z += 0.914 * ease(between(p.ef, 0, 0.36));
        }
        visibility *= 1 - smooth(between(p.service, 0.05, 0.55));
        if (j === 'ring') mesh.rotation.z += 2.88 * (p.focus - 0.38);
        if (j === 'zoom' || j === 'zoomLock') mesh.rotation.z -= (1.08 * (p.focal - 15)) / 30 - 0.42 * p.lock;
        if (j === 'zoomLock') mesh.position.z -= 2.12 * Math.sin(Math.PI * p.lock);
        if (j === 'lensKey') mesh.position.z -= 1.85 * push;
        if (j === 'limiter') mesh.position.z -= 2.02 * p.limiter;
        if (j === 'afSwitch') mesh.position.z -= 2.02 * (1 - p.af);
        if (j === 'hood') {
          mesh.rotation.z -= (1 - p.hood) * 0.44;
          mesh.position.z += 32 * smooth(between(1 - p.hood, 0.2, 1));
          visibility *= smooth(between(p.hood, 0, 0.48));
        }
        if (j === 'crown' || j === 'front' || j === 'glass' || j === 'core' || j === 'hood')
          mesh.position.z += mix(transform.extension, -optics[lens].extension, p.lock);
        if (j === 'core') mesh.position.z += (p.focus - 0.38) * 1.66;
      }
      mesh.visible = visibility > 0.004 || (!body && j !== 'hood' && p.service < 1);
      mesh.material.uniforms.uFade.value = clamp(visibility);
      if (mesh.visible && visibility > 0.14) this.active.push(mesh);
    }
    this.scene.updateMatrixWorld(true);
  }
  point(j: Joint, p: Point) {
    return new T.Vector3(...p).applyMatrix4(this.piece(j).mesh.matrixWorld);
  }
  anchor(part: Part, marker = false): T.Vector3 {
    const o = optics[this.lens];
    const P = this.point.bind(this);
    switch (part) {
      case 'base':
        return P('sole', [5, -31.62, -16.85]);
      case 'battery':
        return P('bay', [-37, -31.6 - 16 * Math.max(this.pose.cell, this.pose.card), -15]);
      case 'microphone':
        return P('audio', [48.3, -0.46, -16]);
      case 'terminals':
        return P('remote', [-62, 4, -17]);
      case 'power':
        return P('power', [-28.22, 35.9, -26.74]);
      case 'flash':
        return P('flashHead', [flashX, 32.03, -12.3]);
      case 'release':
        return P('release', [36.98, -0.16, -0.45]);
      case 'electronics':
        return P('board', [12, -0.4, -24]);
      case 'switches':
        return P('afSwitch', [36.1, 16.84, 84.8]);
      case 'finder':
        return P('finder', marker ? [-13.15, 58, -19.8] : [-0.4, 54, -22]);
      case 'dial':
        return P('mode', [-24.85, 37.51, -16.94]);
      case 'exposure':
        return P('ev', [-46.39, 40.49, -21.05]);
      case 'shutter':
        return P('shutter', [-39.65, 36.96, 0.62]);
      case 'grip':
        return P('grip', [-48, 3, 8.4]);
      case 'lcd':
        return P('screen', [7.48, -1.81, -33.03]);
      case 'body':
        return P('deck', [3, 12, -12]);
      case 'controls':
        return P('buttons', [-43, -3, -31]);
      case 'mount':
        return P('socket', [0, 0, 0]);
      case 'sensor':
        return P('sensor', [0, 0, -5.39]);
      case 'adapter':
        return P('adapter', [0, 3.4, 14.2]);
      case 'shoe':
        return P('shoe', [-0.74, 36.5, -16.44]);
      case 'barrel':
        return this.lens === 'macro'
          ? P('tail', [0, 0, 74])
          : P('barrel', [0, 0, this.lens === 'kit' ? 18 : 9]);
      case 'focus': {
        const r = o.ringRadius;
        return marker
          ? this.piece('ring')
              .mesh.position.clone()
              .add(new T.Vector3(-r * 0.899, r * 0.458, o.ring))
          : P('ring', [0, 0, o.ring]);
      }
      case 'scale':
        return P('window', [-1, 37.91, 169.2]);
      case 'zoom':
        return P('zoom', [0, 0, 27]);
      case 'front':
        return P('glass', [0, 0, o.front]);
      case 'hood':
        return P('hood', [0, 0, o.end + o.hoodDepth * 0.58]);
    }
  }
  visibleAt(camera: T.Camera, ndc: T.Vector2, point: T.Vector3, part: Part) {
    this.cast.setFromCamera(ndc, camera);
    const hit = this.cast.intersectObjects(this.active, false)[0];
    return !!hit && hit.object.userData.part === part && point.distanceTo(hit.point) < 3.7;
  }
  hit(camera: T.Camera, ndc: T.Vector2) {
    this.cast.setFromCamera(ndc, camera);
    const hit = this.cast.intersectObjects(this.active, false)[0];
    if (!hit) return null;
    return hit.object.userData as { part: Part; joint: Joint; assembly: Assembly };
  }
  pick(camera: T.Camera, ndc: T.Vector2) {
    return this.hit(camera, ndc)?.part ?? null;
  }
}
