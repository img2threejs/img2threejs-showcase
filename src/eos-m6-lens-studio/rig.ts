import { disposeBoundsTree } from 'three-mesh-bvh';
import * as T from 'three';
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
  ease,
  between,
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
  tilt: 0,
  focus: 0.38,
  focal: 15,
  split: 0,
  scan: 1,
  detail: 0,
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
function pivot(mesh: T.Object3D, p: Point, angle: number, axis: 'x' | 'y') {
  mesh.rotation[axis] = angle;
  origin.set(...p);
  mesh.position.add(origin).sub(origin.applyQuaternion(mesh.quaternion));
}
/** The metal, glass and leather shader is expensive inside nested lens tubes.
 * Resolve visibility first, sharing the original buffers and clipping uniforms.
 * The depth pass follows its parent through every pivot and is never picked. */
function installDepthPass(mesh: Component['mesh']) {
  const finish = mesh.material;
  const depth = new T.ShaderMaterial({
    vertexShader: finish.vertexShader,
    fragmentShader: finish.fragmentShader,
    defines: { EOS_DEPTH_ONLY: 1 },
    uniforms: finish.uniforms,
    side: finish.side,
    colorWrite: false,
  });
  const mask = new T.Mesh(mesh.geometry, depth);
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
  private wires = new Map<Component, T.Mesh>();
  lens: Lens = 'macro';
  pose = neutralPose();
  distance = 0;
  constructor(
    readonly components: Component[],
    readonly lighting: Pick<StudioLight, 'context' | 'trace' | 'dispose'>,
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
    // The wire and depth passes share these vertex buffers.
    for (const { mesh } of this.components) {
      mesh.clear();
      if (mesh.geometry.boundsTree) disposeBoundsTree.call(mesh.geometry);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.wires.clear();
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
      if (body) {
        switch (j) {
          case 'finder': {
            const amount = 1 - p.finder;
            mesh.position.z = -27 * ease(between(amount, 0, 0.6));
            mesh.position.y = 18 * ease(between(amount, 0.46, 1)) + 31 * s;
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
            mesh.position.y = 7 * s;
            break;
          case 'screen':
            pivot(mesh, hinge, p.tilt * DEG, 'x');
            mesh.position.z -= s * 43 + 0.85 * ease(between(p.tilt, 0, 17));
            break;
          case 'buttons':
            mesh.position.z -= s * 16;
            break;
          case 'deck':
            mesh.position.y = 5.2 * s;
            break;
        }
        mesh.position.z += extension;
      } else {
        mesh.position.z = transform.space + extension;
        mesh.rotation.z = transform.angle;
        if (j === 'ring') mesh.rotation.z += 2.88 * (p.focus - 0.38);
        if (j === 'zoom') mesh.rotation.z -= (1.08 * (p.focal - 15)) / 30;
        if (j === 'hood') {
          mesh.rotation.z -= (1 - p.hood) * 0.44;
          mesh.position.z += 32 * smooth(between(1 - p.hood, 0.2, 1));
          visibility *= smooth(between(p.hood, 0, 0.48));
        }
        if (j === 'crown' || j === 'front' || j === 'glass' || j === 'core' || j === 'hood')
          mesh.position.z += transform.extension;
        if (j === 'core') mesh.position.z += (p.focus - 0.38) * 1.66;
      }
      mesh.visible = visibility > 0.004 || (!body && j !== 'hood');
      mesh.material.uniforms.uFade.value = clamp(visibility);
      if (mesh.visible && visibility > 0.15) this.active.push(mesh);
    }
    this.scene.updateMatrixWorld(true);
  }
  trace(active: boolean, whole: boolean) {
    for (const c of this.components) {
      const on = active && c.mesh.visible && (whole || c.assembly === 'camera');
      let lines = this.wires.get(c);
      if (on && !lines) {
        lines = new T.Mesh(c.mesh.geometry, this.lighting.trace);
        lines.name = 'Trace • ' + c.mesh.name;
        lines.renderOrder = 3;
        c.mesh.add(lines);
        this.wires.set(c, lines);
      }
      if (lines) lines.visible = on;
    }
  }
  traceFor(part: Component) {
    return this.wires.get(part);
  }
  point(j: Joint, p: Point) {
    return new T.Vector3(...p).applyMatrix4(this.piece(j).mesh.matrixWorld);
  }
  anchor(part: Part, marker = false): T.Vector3 {
    const o = optics[this.lens];
    const P = this.point.bind(this);
    switch (part) {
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
  pick(camera: T.Camera, ndc: T.Vector2) {
    this.cast.setFromCamera(ndc, camera);
    const hit = this.cast.intersectObjects(this.active, false)[0];
    if (!hit) return null;
    return hit.object.userData.part as Part;
  }
}
